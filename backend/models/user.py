from pydantic import BaseModel
from typing import Literal

#user registration like what type of user is patient or dermatologist
class UserRegister(BaseModel):
    name: str
    role: Literal["patient", "dermatologist"] = "patient"