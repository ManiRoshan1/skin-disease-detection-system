
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from database.connection import client
from routes.auth import router as auth_router
from routes.user import router as user_router
from routes.scan import router as scan_router
from routes.appointments import router as appointments_router

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
)

# Register API routes
app.include_router(auth_router, prefix="/auth")
app.include_router(user_router, prefix="/auth")
app.include_router(scan_router, prefix="/scan")
app.include_router(appointments_router, prefix="/appointments")

@app.get("/")
def home():
    return {"message": "Skin Disease Detection Backend is Running"}

@app.get("/test-db")
def test_db():
    try:
        client.admin.command("ping")
        return {"message": "MongoDB Connected Successfully"}
    except Exception as e:
        return {"error": str(e)}
