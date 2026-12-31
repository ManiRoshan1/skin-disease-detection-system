from fastapi import APIRouter, UploadFile, File, HTTPException, Depends
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool
from services.auth_service import get_current_user
from database.connection import db, predictions_collection
from gridfs import GridFSBucket
from bson import ObjectId
from PIL import Image, UnidentifiedImageError
from datetime import datetime, timezone
from pathlib import Path
from functools import lru_cache
import json
import logging
import io
import uuid

router = APIRouter()
logger = logging.getLogger(__name__)

# MongoDB GridFS configuration
gridfs_bucket = GridFSBucket(db, bucket_name="skin_images")

# ML model paths
MODEL_DIR = Path(__file__).resolve().parents[1] / "ml_models"
MODEL_PATH = MODEL_DIR / "skin_disease_model.keras"
CLASS_NAMES_PATH = MODEL_DIR / "class_names.json"

MAX_FILE_SIZE = 5 * 1024 * 1024
ALLOWED_CONTENT_TYPES = ["image/jpeg", "image/png", "image/jpg"]

# Human-readable class descriptions
CLASS_LABELS = {
    "akiec": "Actinic keratoses / intraepithelial carcinoma",
    "bcc": "Basal cell carcinoma",
    "bkl": "Benign keratosis-like lesions",
    "df": "Dermatofibroma",
    "mel": "Melanoma",
    "nv": "Melanocytic nevi",
    "vasc": "Vascular lesions"
}

DISCLAIMER = (
    "This is an AI research prediction, not a medical diagnosis. "
    "Please consult a qualified dermatologist."
)


# Load model only when the first prediction is requested
@lru_cache(maxsize=1)
def load_skin_model():
    import tensorflow as tf

    if not MODEL_PATH.exists():
        raise FileNotFoundError(f"Model file not found: {MODEL_PATH}")

    if not CLASS_NAMES_PATH.exists():
        raise FileNotFoundError(f"Class names file not found: {CLASS_NAMES_PATH}")

    with open(CLASS_NAMES_PATH, "r", encoding="utf-8") as file:
        class_names = json.load(file)

    if not isinstance(class_names, list) or not class_names:
        raise ValueError("Invalid class names configuration")

    model = tf.keras.models.load_model(str(MODEL_PATH), compile=False)

    if model.output_shape[-1] != len(class_names):
        raise ValueError("Model output and class names do not match")

    if any(name not in CLASS_LABELS for name in class_names):
        raise ValueError("Unknown class found in class names configuration")

    return model, class_names, tf


# Preprocess image and generate prediction
def predict_skin_condition(image_data):
    import numpy as np

    model, class_names, tf = load_skin_model()

    image = Image.open(io.BytesIO(image_data)).convert("RGB")
    image = image.resize((224, 224), Image.Resampling.BILINEAR)

    image_array = np.asarray(image, dtype=np.float32)
    image_array = np.expand_dims(image_array, axis=0)
    image_array = tf.keras.applications.mobilenet_v2.preprocess_input(
        image_array
    )

    predictions = model.predict(image_array, verbose=0)[0]

    predicted_index = int(np.argmax(predictions))
    predicted_class = class_names[predicted_index]
    confidence = float(predictions[predicted_index]) * 100

    return {
        "prediction": predicted_class,
        "prediction_label": CLASS_LABELS[predicted_class],
        "confidence": round(confidence, 2)
    }


# Upload image, store it and generate prediction
@router.post("/upload")
async def upload_skin_image(
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user)
):
    if file.content_type not in ALLOWED_CONTENT_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Only JPG and PNG images are allowed"
        )

    image_data = await file.read()

    if not image_data:
        raise HTTPException(status_code=400, detail="Please select an image")

    if len(image_data) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=400,
            detail="Image size must be less than 5 MB"
        )

    # Validate actual image content
    try:
        image = Image.open(io.BytesIO(image_data))
        image_format = image.format

        if image_format not in ["JPEG", "PNG"]:
            raise ValueError("Unsupported image format")

        image.verify()

        image = Image.open(io.BytesIO(image_data))
        image.load()
        width, height = image.size

    except (UnidentifiedImageError, OSError, ValueError):
        raise HTTPException(
            status_code=400,
            detail="Invalid or corrupted image file"
        )

    uploaded_at = datetime.now(timezone.utc)
    extension = ".jpg" if image_format == "JPEG" else ".png"
    filename = f"{uuid.uuid4()}{extension}"

    prediction_result = None
    status = "prediction_failed"
    prediction_error = None

    try:
        prediction_result = await run_in_threadpool(
            predict_skin_condition,
            image_data
        )
        status = "completed"

    except Exception as error:
        logger.exception("Skin disease model prediction failed")
        prediction_error = str(error)

    file_id = None

    try:
        # Save original image in MongoDB GridFS
        file_id = gridfs_bucket.upload_from_stream(
            filename,
            image_data,
            metadata={
                "patient_id": current_user["id"],
                "content_type": file.content_type,
                "uploaded_at": uploaded_at,
                "width": width,
                "height": height
            }
        )

        # Save scan and prediction information
        scan_record = {
            "patient_id": current_user["id"],
            "image_file_id": file_id,
            "filename": filename,
            "image_format": image_format,
            "image_size": len(image_data),
            "uploaded_at": uploaded_at,
            "status": status,
            "prediction": (
                prediction_result["prediction"] if prediction_result else None
            ),
            "prediction_label": (
                prediction_result["prediction_label"] if prediction_result else None
            ),
            "confidence": (
                prediction_result["confidence"] if prediction_result else None
            )
        }

        result = predictions_collection.insert_one(scan_record)

        response_data = {
            "message": (
                "Image uploaded and prediction generated successfully"
                if status == "completed"
                else "Image uploaded, but prediction could not be generated"
            ),
            "scan_id": str(result.inserted_id),
            "file_id": str(file_id),
            "filename": filename,
            "status": status,
            "uploaded_at": uploaded_at.isoformat(),
            "prediction": (
                prediction_result["prediction"] if prediction_result else None
            ),
            "prediction_label": (
                prediction_result["prediction_label"] if prediction_result else None
            ),
            "confidence": (
                prediction_result["confidence"] if prediction_result else None
            ),
            "disclaimer": DISCLAIMER
        }

        if prediction_error:
            response_data["message"] = (
                "Image uploaded, but the prediction service is unavailable"
            )

        return response_data

    except Exception:
        if file_id is not None:
            try:
                gridfs_bucket.delete(file_id)
            except Exception:
                logger.exception("Unable to remove incomplete GridFS upload")

        logger.exception("Unable to save scan record")

        raise HTTPException(
            status_code=500,
            detail="Unable to save scan. Please try again."
        )


# Get authenticated patient's dashboard statistics
@router.get("/dashboard/stats")
def get_dashboard_stats(
    current_user: dict = Depends(get_current_user)
):
    query = {"patient_id": current_user["id"]}

    total_scans = predictions_collection.count_documents(query)

    completed_scans = predictions_collection.count_documents({
        **query,
        "status": "completed"
    })

    failed_scans = predictions_collection.count_documents({
        **query,
        "status": "prediction_failed"
    })

    pending_scans = predictions_collection.count_documents({
        **query,
        "status": {"$in": ["pending", "pending_prediction"]}
    })

    recent_records = predictions_collection.find(
        query,
        {
            "filename": 1,
            "status": 1,
            "prediction": 1,
            "prediction_label": 1,
            "confidence": 1,
            "uploaded_at": 1
        }
    ).sort("uploaded_at", -1).limit(5)

    recent_scans = []

    for scan in recent_records:
        uploaded_at = scan.get("uploaded_at")

        recent_scans.append({
            "scan_id": str(scan["_id"]),
            "filename": scan.get("filename"),
            "status": scan.get("status", "unknown"),
            "prediction": scan.get("prediction"),
            "prediction_label": scan.get("prediction_label"),
            "confidence": scan.get("confidence"),
            "uploaded_at": uploaded_at.isoformat() if uploaded_at else None
        })

    return {
        "total_scans": total_scans,
        "completed_scans": completed_scans,
        "pending_scans": pending_scans,
        "failed_scans": failed_scans,
        "recent_scans": recent_scans
    }


# Get authenticated patient's scan history
@router.get("/history")
def get_scan_history(
    limit: int = 50,
    skip: int = 0,
    current_user: dict = Depends(get_current_user)
):
    if limit < 1 or limit > 100 or skip < 0:
        raise HTTPException(
            status_code=400,
            detail="Invalid pagination values"
        )

    query = {"patient_id": current_user["id"]}

    total = predictions_collection.count_documents(query)

    scans = predictions_collection.find(query).sort(
        "uploaded_at", -1
    ).skip(skip).limit(limit)

    scan_history = []

    for scan in scans:
        scan_id = str(scan["_id"])
        uploaded_at = scan.get("uploaded_at")

        scan_history.append({
            "scan_id": scan_id,
            "filename": scan.get("filename"),
            "status": scan.get("status", "unknown"),
            "prediction": scan.get("prediction"),
            "prediction_label": scan.get("prediction_label"),
            "confidence": scan.get("confidence"),
            "uploaded_at": (
                uploaded_at.isoformat() if uploaded_at else None
            ),
            "image_url": f"/scan/image/{scan_id}"
        })

    return {
        "total": total,
        "limit": limit,
        "skip": skip,
        "scans": scan_history
    }


# Get scan result and status
@router.get("/result/{scan_id}")
def get_scan_result(
    scan_id: str,
    current_user: dict = Depends(get_current_user)
):
    if not ObjectId.is_valid(scan_id):
        raise HTTPException(status_code=400, detail="Invalid scan ID")

    scan = predictions_collection.find_one({
        "_id": ObjectId(scan_id),
        "patient_id": current_user["id"]
    })

    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")

    return {
        "scan_id": str(scan["_id"]),
        "filename": scan.get("filename"),
        "status": scan.get("status"),
        "prediction": scan.get("prediction"),
        "prediction_label": scan.get("prediction_label"),
        "confidence": scan.get("confidence"),
        "uploaded_at": scan["uploaded_at"].isoformat(),
        "image_file_id": str(scan["image_file_id"]),
        "disclaimer": DISCLAIMER
    }


# Retrieve original uploaded image
@router.get("/image/{scan_id}")
def get_scan_image(
    scan_id: str,
    current_user: dict = Depends(get_current_user)
):
    if not ObjectId.is_valid(scan_id):
        raise HTTPException(status_code=400, detail="Invalid scan ID")

    scan = predictions_collection.find_one({
        "_id": ObjectId(scan_id),
        "patient_id": current_user["id"]
    })

    if not scan:
        raise HTTPException(status_code=404, detail="Scan not found")

    try:
        image_stream = gridfs_bucket.open_download_stream(
            scan["image_file_id"]
        )

        image_data = image_stream.read()
        image_stream.close()

        media_type = (
            "image/jpeg"
            if scan.get("image_format") == "JPEG"
            else "image/png"
        )

        return Response(
            content=image_data,
            media_type=media_type
        )

    except Exception:
        logger.exception("Unable to retrieve stored scan image")
        raise HTTPException(
            status_code=404,
            detail="Stored image could not be retrieved"
        )