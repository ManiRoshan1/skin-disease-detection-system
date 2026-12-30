from fastapi import HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from database.connection import users_collection
from dotenv import load_dotenv
from pathlib import Path
import firebase_admin
from firebase_admin import credentials, auth
import os

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")

service_account_path = os.getenv(
    "FIREBASE_SERVICE_ACCOUNT_PATH",
    "firebase-service-account.json"
)
service_account_file = Path(service_account_path)
if not service_account_file.is_absolute():
    service_account_file = BASE_DIR / service_account_file
if not firebase_admin._apps:
    cred = credentials.Certificate(str(service_account_file))
    firebase_admin.initialize_app(cred)
security = HTTPBearer()
# Verify Firebase ID token
def get_firebase_identity(
    credentials_data: HTTPAuthorizationCredentials = Depends(security)
):
    try:
        decoded_token = auth.verify_id_token(credentials_data.credentials)
        return {
            "firebase_uid": decoded_token["uid"],
            "email": decoded_token.get("email", "")
        }
    except Exception:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired Firebase token"
        )
# Get authenticated MongoDB user
def get_current_user(identity: dict = Depends(get_firebase_identity)):
    user = users_collection.find_one({
        "firebase_uid": identity["firebase_uid"]
    })

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User profile not found. Please register first."
        )

    role = user.get("role", "patient")

    if role == "user":
        role = "patient"

    if role not in ["patient", "dermatologist", "admin"]:
        raise HTTPException(
            status_code=403,
            detail="Invalid account role"
        )

    return {
        "id": str(user["_id"]),
        "firebase_uid": identity["firebase_uid"],
        "name": user.get("name", ""),
        "email": user.get("email", identity["email"]),
        "role": role
    }
# Reusable role authorization
def require_role(required_role: str):
    def role_checker(current_user: dict = Depends(get_current_user)):
        if current_user["role"] != required_role:
            raise HTTPException(
                status_code=403,
                detail="You do not have permission to access this resource."
            )
        return current_user
    return role_checker
# Role-specific authorization dependencies
require_patient = require_role("patient")
require_dermatologist = require_role("dermatologist")
require_admin = require_role("admin")