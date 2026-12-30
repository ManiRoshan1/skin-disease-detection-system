import axios from "axios";
import { auth } from "../firebase";

const API = axios.create({
  baseURL: "http://127.0.0.1:8000"
});

// Automatically attach Firebase ID token
API.interceptors.request.use(async (config) => {
  const currentUser = auth.currentUser;

  if (currentUser) {
    const token = await currentUser.getIdToken();
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

// Handle authentication errors
API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      console.log("Authentication failed. Please sign in again.");
    }

    return Promise.reject(error);
  }
);

export default API;