import React, { useState } from "react";
import API from "../api/axios";

function Register() {
  // Store registration form details
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("patient");
  const [message, setMessage] = useState("");

  // Handle registration form submission
  const handleRegister = async (e) => {
    e.preventDefault();

    try {
      // Send registration details to backend
      const response = await API.post("/auth/register", { name, email, password, role });
      setMessage(response.data.message);
    } catch (error) {
      // Show registration error
      setMessage(error.response?.data?.detail || "Registration failed");
    }
  };

  return (
    <div className="auth-container">
      <form onSubmit={handleRegister}>
        <h2>Create Account</h2>
        <p>Register to use Skin Disease Detection System</p>

        {/* Name input */}
        <input type="text" placeholder="Enter your full name" value={name} onChange={(e) => setName(e.target.value)} required />

        {/* Email input */}
        <input type="email" placeholder="Enter your email" value={email} onChange={(e) => setEmail(e.target.value)} required />

        {/* Password input */}
        <input type="password" placeholder="Create password" value={password} onChange={(e) => setPassword(e.target.value)} required />

        {/* Select user role */}
        <select value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="patient">Patient</option>
          <option value="dermatologist">Dermatologist</option>
        </select>

        <button type="submit">Create Account</button>
        <p>{message}</p>
      </form>
    </div>
  );
}

export default Register;