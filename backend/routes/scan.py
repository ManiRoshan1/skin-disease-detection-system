from fastapi import APIRouter, UploadFile, File, HTTPException, Depends
from fastapi.responses import Response
from services.auth_service import get_current_user
from database.connection import db, predictions_collection
from gridfs import GridFSBucket
from bson import ObjectId
from PIL import Image, UnidentifiedImageError
from datetime import datetime, timezone
import io
import uuid
router = APIRouter()
# Store uploaded images in MongoDB GridFS
gridfs_bucket = GridFSBucket(db, bucket_name="skin_images")

MAX_FILE_SIZE = 5 * 1024 * 1024
ALLOWED_CONTENT_TYPES = [
    "image/jpeg",
    "image/png",
    "image/jpg"
]
# Upload and validate skin image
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
        raise HTTPException(
            status_code=400,
            detail="Please select an image"
        )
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

        # Reopen image to check dimensions and decode it
        image = Image.open(io.BytesIO(image_data))
        image.load()

        width, height = image.size

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Invalid or corrupted image file"
        )

    uploaded_at = datetime.now(timezone.utc)
    extension = ".jpg" if image_format == "JPEG" else ".png"
    filename = f"{uuid.uuid4()}{extension}"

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

        # Save scan information in predictions collection
        scan_record = {
            "patient_id": current_user["id"],
            "image_file_id": file_id,
            "filename": filename,
            "image_format": image_format,
            "image_size": len(image_data),
            "uploaded_at": uploaded_at,
            "status": "pending_prediction",
            "prediction": None,
            "confidence": None
        }

        result = predictions_collection.insert_one(scan_record)

        return {
            "message": "Image uploaded and saved successfully",
            "scan_id": str(result.inserted_id),
            "file_id": str(file_id),
            "filename": filename,
            "status": "pending_prediction",
            "uploaded_at": uploaded_at.isoformat()
        }

    except Exception:
        # Remove uploaded image if scan record creation fails
        if file_id is not None:
            try:
                gridfs_bucket.delete(file_id)
            except Exception:
                pass

        raise HTTPException(
            status_code=500,
            detail="Unable to save scan. Please try again."
        )
# Get scan result and status
@router.get("/result/{scan_id}")
def get_scan_result(
    scan_id: str,
    current_user: dict = Depends(get_current_user)
):
    if not ObjectId.is_valid(scan_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid scan ID"
        )

    scan = predictions_collection.find_one({
        "_id": ObjectId(scan_id),
        "patient_id": current_user["id"]
    })

    if not scan:
        raise HTTPException(
            status_code=404,
            detail="Scan not found"
        )

    return {
        "scan_id": str(scan["_id"]),
        "filename": scan.get("filename"),
        "status": scan.get("status"),
        "prediction": scan.get("prediction"),
        "confidence": scan.get("confidence"),
        "uploaded_at": scan["uploaded_at"].isoformat(),
        "image_file_id": str(scan["image_file_id"])
    }
# Retrieve the original uploaded image
@router.get("/image/{scan_id}")
def get_scan_image(
    scan_id: str,
    current_user: dict = Depends(get_current_user)
):
    if not ObjectId.is_valid(scan_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid scan ID"
        )

    scan = predictions_collection.find_one({
        "_id": ObjectId(scan_id),
        "patient_id": current_user["id"]
    })

    if not scan:
        raise HTTPException(
            status_code=404,
            detail="Scan not found"
        )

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
        raise HTTPException(
            status_code=404,
            detail="Stored image could not be retrieved"
        )