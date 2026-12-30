from fastapi import APIRouter, HTTPException, Depends
from models.user import UserRegister
from database.connection import users_collection
from services.auth_service import get_firebase_identity
router = APIRouter()

# Register a new patient or dermatologist
@router.post("/register")
def register(
    user: UserRegister,
    identity: dict = Depends(get_firebase_identity)
):
    firebase_uid = identity["firebase_uid"]
    email = identity["email"]

    if not email:
        raise HTTPException(
            status_code=400,
            detail="Email not available in Firebase account"
        )

    existing_user = users_collection.find_one({
        "firebase_uid": firebase_uid
    })

    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="User profile already exists"
        )

    existing_email = users_collection.find_one({
        "email": email
    })

    if existing_email:
        raise HTTPException(
            status_code=400,
            detail="Email already registered"
        )

    users_collection.insert_one({
        "firebase_uid": firebase_uid,
        "name": user.name,
        "email": email,
        "role": user.role
    })
    return {
        "message": "Registration successful",
        "name": user.name,
        "email": email,
        "role": user.role
    }

# Synchronize Google or other Firebase accounts as patients
@router.post("/sync")
def sync_user(
    identity: dict = Depends(get_firebase_identity)
):
    firebase_uid = identity["firebase_uid"]
    email = identity["email"]

    if not email:
        raise HTTPException(
            status_code=400,
            detail="Email not available"
        )

    existing_user = users_collection.find_one({
        "firebase_uid": firebase_uid
    })

    if existing_user:
        return {
            "message": "User profile already exists",
            "role": existing_user.get("role", "patient")
        }

    existing_email = users_collection.find_one({
        "email": email
    })
    if existing_email:
        raise HTTPException(
            status_code=400,
            detail="Email already registered with another account"
        )

    users_collection.insert_one({
        "firebase_uid": firebase_uid,
        "name": email.split("@")[0],
        "email": email,
        "role": "patient"
    })
    return {
        "message": "Account synchronized successfully",
        "role": "patient"
    }