from pathlib import Path
import os
from pymongo import MongoClient
from dotenv import load_dotenv

env_path = Path(__file__).resolve().parent.parent / ".env"
load_dotenv(env_path)

#mongodb connetion
MONGO_URI = os.getenv("MONGO_URI")

if not MONGO_URI:
    raise ValueError("MONGO_URI not found in backend/.env")

client = MongoClient(MONGO_URI, serverSelectionTimeoutMS=5000)
db = client["skin_disease_db"]
users_collection = db["users"]
predictions_collection = db["predictions"]
appointments_collection = db["appointments"]