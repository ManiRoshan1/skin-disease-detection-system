
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime, timezone
from bson import ObjectId
from database.connection import users_collection, appointments_collection
from services.auth_service import (
    get_current_user,
    require_patient,
    require_dermatologist
)

router = APIRouter()

class AppointmentCreate(BaseModel):
    dermatologist_id: str
    appointment_date: datetime
    reason: str = Field(min_length=3, max_length=500)

# List registered dermatologists
@router.get("/dermatologists")
def get_dermatologists(
    current_user: dict = Depends(require_patient)
):
    doctors = users_collection.find({
        "role": "dermatologist"
    })

    return {
        "dermatologists": [
            {
                "id": str(doctor["_id"]),
                "name": doctor.get("name", ""),
                "email": doctor.get("email", ""),
                "specialization": doctor.get("specialization", "Not provided"),
                "qualification": doctor.get("qualification", "Not provided")
            }
            for doctor in doctors
        ]
    }

# Book an appointment
@router.post("/book")
def book_appointment(
    appointment: AppointmentCreate,
    current_user: dict = Depends(require_patient)
):
    if not ObjectId.is_valid(appointment.dermatologist_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid dermatologist ID"
        )

    doctor = users_collection.find_one({
        "_id": ObjectId(appointment.dermatologist_id),
        "role": "dermatologist"
    })

    if not doctor:
        raise HTTPException(
            status_code=404,
            detail="Dermatologist not found"
        )

    appointment_date = appointment.appointment_date

    if appointment_date.tzinfo is None:
        appointment_date = appointment_date.replace(tzinfo=timezone.utc)

    if appointment_date <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=400,
            detail="Appointment date must be in the future"
        )

    appointment_data = {
        "patient_id": current_user["id"],
        "patient_name": current_user["name"],
        "patient_email": current_user["email"],
        "dermatologist_id": str(doctor["_id"]),
        "dermatologist_name": doctor.get("name", ""),
        "appointment_date": appointment_date,
        "reason": appointment.reason.strip(),
        "status": "pending",
        "created_at": datetime.now(timezone.utc)
    }

    result = appointments_collection.insert_one(appointment_data)

    return {
        "message": "Appointment booked successfully",
        "appointment_id": str(result.inserted_id),
        "status": "pending"
    }

# Patient views their appointments
@router.get("/my")
def get_my_appointments(
    current_user: dict = Depends(require_patient)
):
    appointments = appointments_collection.find({
        "patient_id": current_user["id"]
    }).sort("created_at", -1)

    return {
        "appointments": [
            {
                "id": str(item["_id"]),
                "dermatologist_name": item.get("dermatologist_name", ""),
                "appointment_date": item.get("appointment_date"),
                "reason": item.get("reason", ""),
                "status": item.get("status", "pending"),
                "created_at": item.get("created_at")
            }
            for item in appointments
        ]
    }

# Patient cancels their own appointment
@router.patch("/{appointment_id}/cancel")
def cancel_appointment(
    appointment_id: str,
    current_user: dict = Depends(require_patient)
):
    if not ObjectId.is_valid(appointment_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid appointment ID"
        )

    result = appointments_collection.update_one(
        {
            "_id": ObjectId(appointment_id),
            "patient_id": current_user["id"],
            "status": "pending"
        },
        {
            "$set": {
                "status": "cancelled",
                "updated_at": datetime.now(timezone.utc)
            }
        }
    )

    if result.modified_count == 0:
        raise HTTPException(
            status_code=404,
            detail="Pending appointment not found"
        )

    return {"message": "Appointment cancelled successfully"}

# Dermatologist views their appointment requests
@router.get("/requests")
def get_appointment_requests(
    current_user: dict = Depends(require_dermatologist)
):
    appointments = appointments_collection.find({
        "dermatologist_id": current_user["id"]
    }).sort("created_at", -1)

    return {
        "appointments": [
            {
                "id": str(item["_id"]),
                "patient_name": item.get("patient_name", ""),
                "patient_email": item.get("patient_email", ""),
                "appointment_date": item.get("appointment_date"),
                "reason": item.get("reason", ""),
                "status": item.get("status", "pending"),
                "created_at": item.get("created_at")
            }
            for item in appointments
        ]
    }

# Dermatologist accepts or rejects appointment requests
@router.patch("/{appointment_id}/status")
def update_appointment_status(
    appointment_id: str,
    status: str,
    current_user: dict = Depends(require_dermatologist)
):
    if not ObjectId.is_valid(appointment_id):
        raise HTTPException(
            status_code=400,
            detail="Invalid appointment ID"
        )

    if status not in ["confirmed", "rejected"]:
        raise HTTPException(
            status_code=400,
            detail="Status must be confirmed or rejected"
        )

    result = appointments_collection.update_one(
        {
            "_id": ObjectId(appointment_id),
            "dermatologist_id": current_user["id"],
            "status": "pending"
        },
        {
            "$set": {
                "status": status,
                "updated_at": datetime.now(timezone.utc)
            }
        }
    )

    if result.modified_count == 0:
        raise HTTPException(
            status_code=404,
            detail="Pending appointment not found"
        )

    return {
        "message": f"Appointment {status} successfully",
        "status": status
    }
