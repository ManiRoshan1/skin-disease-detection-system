
from fastapi import APIRouter, Depends
from services.auth_service import get_current_user

router = APIRouter()

# Get logged-in user details
@router.get("/me")
def get_profile(current_user: dict = Depends(get_current_user)):
    return {
        "message": "Authentication successful",
        "user": current_user
    }
