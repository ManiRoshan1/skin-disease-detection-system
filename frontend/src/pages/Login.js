import React, { useState } from "react";
import API from "../api/axios";

function Login() {
  // Store login form details
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  // Handle login form submission
  const handleLogin = async (e) => {
    e.preventDefault();
    try {
      // Send login details to backend
      const response = await API.post("/auth/login", { email, password });

      // Save authentication details
      localStorage.setItem("token", response.data.token);
      localStorage.setItem("name", response.data.name);
      localStorage.setItem("role", response.data.role);

      setMessage("Login successful!");
    } catch (error) {
      // Show login error
      setMessage(error.response?.data?.detail || "Login failed");
    }
  };

  return (
    <div className="auth-container">
      <form onSubmit={handleLogin}>
        <h2>Welcome Back</h2>
        <p>Login to your account</p>

        {/* Email input */}
        <input type="email" placeholder="Enter your email" value={email} onChange={(e) => setEmail(e.target.value)} required />

        {/* Password input */}
        <input type="password" placeholder="Enter your password" value={password} onChange={(e) => setPassword(e.target.value)} required />

        <button type="submit">Login</button>
        <p>{message}</p>
      </form>
    </div>
  );
}

export default Login;