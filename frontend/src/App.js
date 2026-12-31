
import React, { useState, useEffect, useRef, useCallback } from "react";
import "./App.css";
import API from "./api/axios";
import { auth, googleProvider } from "./firebase";
import SessionTimeout from "./components/SessionTimeout";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  sendPasswordResetEmail,
  updateProfile,
  onAuthStateChanged,
  signOut
} from "firebase/auth";

const rolePaths = {
  patient: "/patient",
  dermatologist: "/dermatologist",
  admin: "/admin"
};

const conditionNames = {
  akiec: "Actinic keratoses / intraepithelial carcinoma",
  bcc: "Basal cell carcinoma",
  bkl: "Benign keratosis-like lesions",
  df: "Dermatofibroma",
  mel: "Melanoma",
  nv: "Melanocytic nevi",
  vasc: "Vascular lesions"
};

function normalizeRole(role) {
  if (role === "user") return "patient";
  if (["patient", "dermatologist", "admin"].includes(role)) return role;
  return "patient";
}

function formatDate(value) {
  if (!value) return "Date unavailable";
  return new Date(value).toLocaleString();
}

function App() {
  const [page, setPage] = useState("login");
  const [user, setUser] = useState(null);
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "patient"
  });
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [section, setSection] = useState("Overview");
  const [image, setImage] = useState(null);
  const [preview, setPreview] = useState("");
  const [scanStep, setScanStep] = useState("upload");
  const [uploadResult, setUploadResult] = useState(null);
  const [uploadLoading, setUploadLoading] = useState(false);

  // Scan history
  const [scanHistory, setScanHistory] = useState([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");

  // Dashboard
  const [dashboardStats, setDashboardStats] = useState({
    total_scans: 0,
    completed_scans: 0,
    pending_scans: 0,
    failed_scans: 0,
    recent_scans: []
  });
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState("");

  // Appointment and dermatologist data
  const [dermatologists, setDermatologists] = useState([]);
  const [doctorsLoading, setDoctorsLoading] = useState(false);
  const [doctorsError, setDoctorsError] = useState("");

  const [appointments, setAppointments] = useState([]);
  const [appointmentsLoading, setAppointmentsLoading] = useState(false);
  const [appointmentsError, setAppointmentsError] = useState("");
  const [appointmentMessage, setAppointmentMessage] = useState("");

  const [appointmentForm, setAppointmentForm] = useState({
    dermatologist_id: "",
    appointment_date: "",
    reason: ""
  });
  const [bookingLoading, setBookingLoading] = useState(false);
  const [appointmentActionId, setAppointmentActionId] = useState("");

  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  const authActionRef = useRef(false);

  const navigate = useCallback((path) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, "", path);
    }
    setCurrentPath(path);
  }, []);

  const loadUserProfile = useCallback(async (firebaseUser) => {
    const token = await firebaseUser.getIdToken();
    const res = await API.get("/auth/me");
    const backendUser = res.data.user;
    const role = normalizeRole(backendUser.role);

    localStorage.setItem("token", token);
    localStorage.setItem("name", backendUser.name || firebaseUser.email);
    localStorage.setItem("role", role);

    const loggedInUser = {
      id: backendUser.id,
      name: backendUser.name || firebaseUser.displayName || firebaseUser.email,
      email: backendUser.email || firebaseUser.email,
      role
    };

    setUser(loggedInUser);
    navigate(rolePaths[role]);
    return loggedInUser;
  }, [navigate]);

  useEffect(() => {
    function handlePopState() {
      setCurrentPath(window.location.pathname);
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (authActionRef.current) {
        setAuthReady(true);
        return;
      }

      if (firebaseUser) {
        try {
          await loadUserProfile(firebaseUser);
        } catch (err) {
          console.log(
            "Unable to load user profile:",
            err.response?.data || err.message
          );
          setUser(null);
          navigate("/login");
        }
      } else {
        localStorage.removeItem("token");
        localStorage.removeItem("name");
        localStorage.removeItem("role");
        setUser(null);
        navigate("/login");
      }

      setAuthReady(true);
    });

    return () => unsubscribe();
  }, [loadUserProfile, navigate]);

  useEffect(() => {
    if (!authReady) return;

    if (!user) {
      if (
        currentPath !== "/login" &&
        currentPath !== "/register" &&
        currentPath !== "/forgot"
      ) {
        navigate("/login");
      }
      return;
    }

    const correctPath = rolePaths[user.role];

    if (currentPath !== correctPath) {
      navigate(correctPath);
    }
  }, [authReady, user, currentPath, navigate]);

  function handleChange(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  function getFirebaseError(err) {
    const errors = {
      "auth/email-already-in-use": "This email is already registered. Please login.",
      "auth/invalid-email": "Please enter a valid email address.",
      "auth/weak-password": "Password must contain at least 6 characters.",
      "auth/invalid-credential": "Invalid email or password.",
      "auth/user-not-found": "No account found with this email.",
      "auth/wrong-password": "Incorrect password.",
      "auth/popup-closed-by-user": "Google sign-in was cancelled.",
      "auth/popup-blocked": "Please allow popups for Google sign-in.",
      "auth/too-many-requests": "Too many attempts. Please try again later.",
      "auth/network-request-failed": "Network error. Check your internet connection."
    };

    if (err.code && errors[err.code]) return errors[err.code];

    const detail = err.response?.data?.detail;

    if (Array.isArray(detail)) {
      return detail.map(item =>
        typeof item === "string" ? item : item.msg || "Invalid input"
      ).join(", ");
    }

    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object") return detail.msg || "Backend validation error.";

    return err.message || "Something went wrong. Please try again.";
  }

  async function register(e) {
    e.preventDefault();
    setError("");
    setMessage("");

    if (form.name.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }

    if (form.password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }

    if (form.password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    authActionRef.current = true;

    try {
      const result = await createUserWithEmailAndPassword(
        auth,
        form.email,
        form.password
      );

      await updateProfile(result.user, {
        displayName: form.name.trim()
      });

      await API.post("/auth/register", {
        name: form.name.trim(),
        role: form.role
      });

      await loadUserProfile(result.user);

      setSection("Overview");
      setForm({ name: "", email: "", password: "", role: "patient" });
      setConfirmPassword("");
    } catch (err) {
      setError(getFirebaseError(err));
    } finally {
      authActionRef.current = false;
      setLoading(false);
    }
  }

  async function login(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    authActionRef.current = true;

    try {
      const result = await signInWithEmailAndPassword(
        auth,
        form.email,
        form.password
      );

      try {
        await loadUserProfile(result.user);
      } catch (profileError) {
        if (profileError.response?.status === 404) {
          await API.post("/auth/sync");
          await loadUserProfile(result.user);
        } else {
          throw profileError;
        }
      }

      setSection("Overview");
      setForm({ name: "", email: "", password: "", role: "patient" });
    } catch (err) {
      setError(getFirebaseError(err));
    } finally {
      authActionRef.current = false;
      setLoading(false);
    }
  }

  async function googleLogin() {
    setError("");
    setMessage("");
    setLoading(true);
    authActionRef.current = true;

    try {
      const result = await signInWithPopup(auth, googleProvider);
      await API.post("/auth/sync");
      await loadUserProfile(result.user);
      setSection("Overview");
    } catch (err) {
      setError(getFirebaseError(err));
    } finally {
      authActionRef.current = false;
      setLoading(false);
    }
  }

  async function resetPassword(e) {
    e.preventDefault();
    setError("");
    setMessage("");

    if (!form.email.trim()) {
      setError("Please enter your registered email address.");
      return;
    }

    setLoading(true);

    try {
      await sendPasswordResetEmail(auth, form.email);
      setMessage("Password reset link sent! Please check your email inbox.");
    } catch (err) {
      setError(getFirebaseError(err));
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    try {
      authActionRef.current = true;
      await signOut(auth);

      localStorage.removeItem("token");
      localStorage.removeItem("name");
      localStorage.removeItem("role");

      setUser(null);
      setPage("login");
      setSection("Overview");
      setForm({ name: "", email: "", password: "", role: "patient" });
      setError("");
      setMessage("");
      navigate("/login");
    } catch (err) {
      setError(getFirebaseError(err));
    } finally {
      authActionRef.current = false;
    }
  }

  function handleImage(e) {
    const file = e.target.files[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setError("Please select a valid image.");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError("Image size should be less than 5 MB.");
      return;
    }

    if (preview) URL.revokeObjectURL(preview);

    setImage(file);
    setPreview(URL.createObjectURL(file));
    setUploadResult(null);
    setScanStep("review");
    setError("");
  }

  async function uploadSkinImage() {
    if (!image) {
      setError("Please select an image first.");
      return;
    }

    setUploadLoading(true);
    setError("");

    try {
      const data = new FormData();
      data.append("file", image);

      const res = await API.post("/scan/upload", data);
      setUploadResult(res.data);
      setScanStep("result");
      loadDashboardStats();
    } catch (err) {
      setError(getFirebaseError(err));
    } finally {
      setUploadLoading(false);
    }
  }

  // Load scan history
  const loadScanHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");

    try {
      const response = await API.get("/scan/history", {
        params: { limit: 50, skip: 0 }
      });

      const scans = response.data.scans || [];

      const scansWithImages = await Promise.all(
        scans.map(async (scan) => {
          try {
            const imageResponse = await API.get(scan.image_url, {
              responseType: "blob"
            });

            return {
              ...scan,
              imagePreview: URL.createObjectURL(imageResponse.data)
            };
          } catch (imageError) {
            console.error("Unable to load scan image:", imageError);
            return { ...scan, imagePreview: "" };
          }
        })
      );

      setScanHistory((previousScans) => {
        previousScans.forEach((scan) => {
          if (scan.imagePreview) URL.revokeObjectURL(scan.imagePreview);
        });
        return scansWithImages;
      });

      setHistoryTotal(response.data.total || scans.length);
    } catch (err) {
      console.error("Unable to load scan history:", err);
      setHistoryError(getFirebaseError(err));
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  // Load dashboard statistics
  const loadDashboardStats = useCallback(async () => {
    setDashboardLoading(true);
    setDashboardError("");

    try {
      const response = await API.get("/scan/dashboard/stats");
      setDashboardStats(response.data);
    } catch (err) {
      console.error("Unable to load dashboard statistics:", err);
      setDashboardError(getFirebaseError(err));
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  // Load registered dermatologists
  const loadDermatologists = useCallback(async () => {
    setDoctorsLoading(true);
    setDoctorsError("");

    try {
      const response = await API.get("/appointments/dermatologists");
      setDermatologists(response.data.dermatologists || []);
    } catch (err) {
      console.error("Unable to load dermatologists:", err);
      setDoctorsError(getFirebaseError(err));
    } finally {
      setDoctorsLoading(false);
    }
  }, []);

  // Load appointments for the current role
  const loadAppointments = useCallback(async () => {
    setAppointmentsLoading(true);
    setAppointmentsError("");

    try {
      const endpoint =
        user?.role === "dermatologist"
          ? "/appointments/requests"
          : "/appointments/my";

      const response = await API.get(endpoint);
      setAppointments(response.data.appointments || []);
    } catch (err) {
      console.error("Unable to load appointments:", err);
      setAppointmentsError(getFirebaseError(err));
    } finally {
      setAppointmentsLoading(false);
    }
  }, [user]);

  // Book appointment
  async function bookAppointment(e) {
    e.preventDefault();
    setAppointmentMessage("");
    setAppointmentsError("");

    if (!appointmentForm.dermatologist_id) {
      setAppointmentsError("Please select a dermatologist.");
      return;
    }

    if (!appointmentForm.appointment_date) {
      setAppointmentsError("Please select an appointment date and time.");
      return;
    }

    if (appointmentForm.reason.trim().length < 3) {
      setAppointmentsError("Please enter a reason for your appointment.");
      return;
    }

    setBookingLoading(true);

    try {
      await API.post("/appointments/book", {
        dermatologist_id: appointmentForm.dermatologist_id,
        appointment_date: new Date(
          appointmentForm.appointment_date
        ).toISOString(),
        reason: appointmentForm.reason.trim()
      });

      setAppointmentMessage("Appointment request submitted successfully.");
      setAppointmentForm({
        dermatologist_id: "",
        appointment_date: "",
        reason: ""
      });

      await loadAppointments();
    } catch (err) {
      setAppointmentsError(getFirebaseError(err));
    } finally {
      setBookingLoading(false);
    }
  }

  // Cancel patient appointment
  async function cancelAppointment(appointmentId) {
    if (!window.confirm("Are you sure you want to cancel this appointment?")) {
      return;
    }

    setAppointmentActionId(appointmentId);
    setAppointmentsError("");
    setAppointmentMessage("");

    try {
      await API.patch(`/appointments/${appointmentId}/cancel`);
      setAppointmentMessage("Appointment cancelled successfully.");
      await loadAppointments();
    } catch (err) {
      setAppointmentsError(getFirebaseError(err));
    } finally {
      setAppointmentActionId("");
    }
  }

  // Dermatologist accepts or rejects an appointment
  async function updateAppointmentStatus(appointmentId, status) {
    setAppointmentActionId(appointmentId);
    setAppointmentsError("");
    setAppointmentMessage("");

    try {
      await API.patch(
        `/appointments/${appointmentId}/status`,
        null,
        { params: { status } }
      );

      setAppointmentMessage(`Appointment ${status} successfully.`);
      await loadAppointments();
    } catch (err) {
      setAppointmentsError(getFirebaseError(err));
    } finally {
      setAppointmentActionId("");
    }
  }

  // Fetch page data when its section is opened
  useEffect(() => {
    if (!user) return;

    if (user.role === "patient" && section === "Scan history") {
      loadScanHistory();
    }

    if (user.role === "patient" && section === "Overview") {
      loadDashboardStats();
    }

    if (user.role === "patient" && section === "Dermatologists") {
      loadDermatologists();
    }

    if (section === "Appointments") {
      setAppointmentMessage("");
      loadAppointments();

      if (user.role === "patient") {
        loadDermatologists();
      }
    }
  }, [
    user,
    section,
    loadScanHistory,
    loadDashboardStats,
    loadDermatologists,
    loadAppointments
  ]);

  // Release history image URLs
  useEffect(() => {
    return () => {
      scanHistory.forEach((scan) => {
        if (scan.imagePreview) URL.revokeObjectURL(scan.imagePreview);
      });
    };
  }, [scanHistory]);

  function newScan() {
    if (preview) URL.revokeObjectURL(preview);
    setImage(null);
    setPreview("");
    setUploadResult(null);
    setError("");
    setScanStep("upload");
  }

  if (!authReady) {
    return <div className="auth-loading">Loading...</div>;
  }

  if (!user) {
    return (
      <div className="auth-page">
        <div className="auth-left">
          <div className="brand">
            <span className="brand-icon">✚</span>
            Skin Disease Detection System
          </div>
        </div>

        <div className="auth-right">
          <div className="auth-card">
            <div className="mobile-brand">
              <span className="brand-icon">✚</span>
              Skin Disease Detection System
            </div>

            {page !== "forgot" && (
              <>
                <h2>{page === "login" ? "Welcome back" : "Create your account"}</h2>

                <div className="auth-tabs">
                  <button
                    type="button"
                    className={page === "login" ? "active" : ""}
                    onClick={() => {
                      setPage("login");
                      navigate("/login");
                      setError("");
                      setMessage("");
                    }}
                  >
                    Login
                  </button>

                  <button
                    type="button"
                    className={page === "register" ? "active" : ""}
                    onClick={() => {
                      setPage("register");
                      navigate("/register");
                      setError("");
                      setMessage("");
                    }}
                  >
                    Register
                  </button>
                </div>
              </>
            )}

            {page === "forgot" && <h2>Forgot password?</h2>}

            <form onSubmit={
              page === "login" ? login :
              page === "register" ? register : resetPassword
            }>
              {page === "register" && (
                <>
                  <label>Full name</label>
                  <input
                    name="name"
                    placeholder="Enter your full name"
                    value={form.name}
                    onChange={handleChange}
                    required
                  />

                  <label>Account type</label>
                  <select name="role" value={form.role} onChange={handleChange}>
                    <option value="patient">Patient</option>
                    <option value="dermatologist">Dermatologist</option>
                  </select>
                </>
              )}

              <label>Email address</label>
              <input
                type="email"
                name="email"
                placeholder="you@example.com"
                value={form.email}
                onChange={handleChange}
                required
              />

              {page !== "forgot" && (
                <>
                  <label>Password</label>
                  <div className="password-field">
                    <input
                      type={showPassword ? "text" : "password"}
                      name="password"
                      placeholder="Enter your password"
                      value={form.password}
                      onChange={handleChange}
                      required
                    />

                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </>
              )}

              {page === "register" && (
                <>
                  <label>Confirm password</label>
                  <div className="password-field">
                    <input
                      type={showPassword ? "text" : "password"}
                      placeholder="Confirm your password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                    />

                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                    >
                      {showPassword ? "Hide" : "Show"}
                    </button>
                  </div>
                </>
              )}

              {error && <p className="error">{error}</p>}
              {message && <p className="success-message">{message}</p>}

              <button className="primary-btn full-btn" type="submit" disabled={loading}>
                {loading
                  ? "Please wait..."
                  : page === "login"
                  ? "Sign in →"
                  : page === "register"
                  ? "Create account →"
                  : "Send reset link →"}
              </button>
            </form>

            {page === "login" && (
              <>
                <p
                  className="forgot-password"
                  onClick={() => {
                    setPage("forgot");
                    navigate("/forgot");
                    setError("");
                    setMessage("");
                  }}
                >
                  Forgot password?
                </p>

                <div className="auth-divider"><span>OR</span></div>

                <button
                  type="button"
                  className="google-btn"
                  onClick={googleLogin}
                  disabled={loading}
                >
                  <span className="google-icon">G</span>
                  Continue with Google
                </button>
              </>
            )}

            {page === "register" && (
              <>
                <div className="auth-divider"><span>OR</span></div>
                <button
                  type="button"
                  className="google-btn"
                  onClick={googleLogin}
                  disabled={loading}
                >
                  <span className="google-icon">G</span>
                  Sign up with Google
                </button>
              </>
            )}

            {page === "forgot" && (
              <p
                className="forgot-password back-login"
                onClick={() => {
                  setPage("login");
                  navigate("/login");
                  setError("");
                  setMessage("");
                }}
              >
                ← Back to login
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  const menus = {
    patient: [
      "Overview", "Skin scan", "Scan history",
      "Dermatologists", "Appointments", "My profile", "Notifications"
    ],
    dermatologist: [
      "Overview", "Consultations", "Appointments", "My profile"
    ],
    admin: [
      "Overview", "Users", "Dermatologists"
    ]
  };

  const role = normalizeRole(user.role);
  const menu = menus[role];

  function showContent() {
    // Skin scan
    if (section === "Skin scan" && role === "patient") {
      const prediction = uploadResult?.prediction;

      const predictionLabel =
        uploadResult?.prediction_label ||
        conditionNames[prediction] ||
        prediction ||
        "Prediction unavailable";

      const hasPrediction =
        uploadResult?.status === "completed" &&
        prediction &&
        typeof uploadResult?.confidence === "number";

      return (
        <div className="content-card scan-card">
          <span className="eyebrow">SKIN ANALYSIS</span>

          <h2>
            {scanStep === "upload"
              ? "Upload your skin image"
              : scanStep === "review"
              ? "Review your image"
              : "AI analysis result"}
          </h2>

          {scanStep === "upload" && (
            <label className="upload-area">
              <div className="upload-icon">↑</div>
              <h3>Drag and drop your image here</h3>
              <p>or click to browse files</p>
              <span>PNG, JPG or JPEG (Maximum 5 MB)</span>
              <input
                type="file"
                accept="image/jpeg,image/png"
                onChange={handleImage}
              />
            </label>
          )}

          {scanStep === "review" && (
            <div className="review-area">
              <img src={preview} alt="Selected skin" />

              <div>
                <h3>Image selected</h3>
                <p className="muted">{image?.name}</p>

                {error && <p className="error">{error}</p>}

                <button className="secondary-btn" onClick={newScan}>
                  Choose another image
                </button>

                <button
                  className="primary-btn"
                  onClick={uploadSkinImage}
                  disabled={uploadLoading}
                >
                  {uploadLoading ? "Analyzing image..." : "Analyze skin image →"}
                </button>
              </div>
            </div>
          )}

          {scanStep === "result" && uploadResult && (
            <div className="result-area">
              <div className="result-demo">
                {hasPrediction ? "ANALYSIS COMPLETED" : "IMAGE UPLOADED"}
              </div>

              {preview && <img src={preview} alt="Uploaded skin" />}

              <h2>
                {hasPrediction
                  ? "AI analysis completed"
                  : "Image uploaded successfully"}
              </h2>

              <div className="profile-row">
                <span>File name</span>
                <strong>{uploadResult.filename}</strong>
              </div>

              <div className="profile-row">
                <span>Upload status</span>
                <strong>Successful</strong>
              </div>

              <div className="profile-row">
                <span>Analysis status</span>
                <strong>{hasPrediction ? "Completed" : "Unavailable"}</strong>
              </div>

              {hasPrediction ? (
                <div className="prediction-card">
                  <span className="eyebrow">PREDICTED CONDITION</span>
                  <h2>{predictionLabel}</h2>

                  <div className="profile-row">
                    <span>Model class</span>
                    <strong>{prediction.toUpperCase()}</strong>
                  </div>

                  <div className="confidence-section">
                    <div className="confidence-heading">
                      <span>Model confidence score</span>
                      <strong>{uploadResult.confidence.toFixed(2)}%</strong>
                    </div>

                    <div className="confidence-track">
                      <div
                        className="confidence-fill"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(0, uploadResult.confidence)
                          )}%`
                        }}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="notice">
                  {uploadResult.message ||
                    "The image was uploaded, but AI prediction could not be generated."}
                </div>
              )}

              <div className="notice">
                {uploadResult.disclaimer ||
                  "This is an AI research prediction, not a medical diagnosis. Please consult a qualified dermatologist."}
              </div>

              <button className="primary-btn" onClick={newScan}>
                Start new scan
              </button>
            </div>
          )}
        </div>
      );
    }

    // Scan history
    if (section === "Scan history" && role === "patient") {
      return (
        <div className="content-card scan-history-card">
          <div className="card-heading">
            <div>
              <h2>Scan history</h2>
              <p className="muted">Your previous skin image analyses</p>
            </div>

            <button
              className="secondary-btn"
              onClick={loadScanHistory}
              disabled={historyLoading}
            >
              {historyLoading ? "Refreshing..." : "↻ Refresh"}
            </button>
          </div>

          {historyLoading && scanHistory.length === 0 && (
            <div className="empty-state">
              <h3>Loading scan history...</h3>
            </div>
          )}

          {historyError && (
            <div className="notice">
              <p>{historyError}</p>
              <button className="secondary-btn" onClick={loadScanHistory}>
                Try again
              </button>
            </div>
          )}

          {!historyLoading && !historyError && scanHistory.length === 0 && (
            <div className="empty-state">
              ◷
              <h3>No scans yet</h3>
              <button
                className="primary-btn"
                onClick={() => setSection("Skin scan")}
              >
                Start a scan
              </button>
            </div>
          )}

          {scanHistory.length > 0 && (
            <>
              <p className="muted">
                Showing {scanHistory.length} of {historyTotal} scans
              </p>

              <div className="scan-history-list">
                {scanHistory.map((scan) => (
                  <div className="scan-history-item" key={scan.scan_id}>
                    <div className="scan-history-image">
                      {scan.imagePreview ? (
                        <img src={scan.imagePreview} alt="Uploaded skin scan" />
                      ) : (
                        <span>Image unavailable</span>
                      )}
                    </div>

                    <div className="scan-history-details">
                      <div className="scan-history-title-row">
                        <h3>
                          {scan.prediction_label ||
                            (scan.status === "prediction_failed"
                              ? "Prediction unavailable"
                              : "Analysis pending")}
                        </h3>

                        <span
                          className={`scan-status ${
                            scan.status === "completed"
                              ? "completed"
                              : scan.status === "prediction_failed"
                              ? "failed"
                              : "pending"
                          }`}
                        >
                          {scan.status === "completed"
                            ? "Completed"
                            : scan.status === "prediction_failed"
                            ? "Failed"
                            : "Pending"}
                        </span>
                      </div>

                      {scan.prediction && (
                        <p className="muted">
                          Model class: {scan.prediction.toUpperCase()}
                        </p>
                      )}

                      {typeof scan.confidence === "number" && (
                        <p className="scan-confidence">
                          Model confidence:{" "}
                          <strong>{scan.confidence.toFixed(2)}%</strong>
                        </p>
                      )}

                      <p className="muted">{formatDate(scan.uploaded_at)}</p>
                      <p className="muted scan-filename">{scan.filename}</p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="notice">
            AI results are research predictions, not medical diagnoses.
            Please consult a qualified dermatologist for medical advice.
          </div>
        </div>
      );
    }

    // Dermatologist directory
    if (section === "Dermatologists" && role === "patient") {
      return (
        <div className="content-card">
          <div className="card-heading">
            <div>
              <h2>Dermatologists</h2>
              <p className="muted">Registered dermatologists</p>
            </div>

            <button
              className="secondary-btn"
              onClick={loadDermatologists}
              disabled={doctorsLoading}
            >
              {doctorsLoading ? "Loading..." : "↻ Refresh"}
            </button>
          </div>

          {doctorsLoading && (
            <div className="empty-state">
              <h3>Loading dermatologists...</h3>
            </div>
          )}

          {doctorsError && (
            <div className="notice">
              {doctorsError}
              <button className="secondary-btn" onClick={loadDermatologists}>
                Try again
              </button>
            </div>
          )}

          {!doctorsLoading && !doctorsError && dermatologists.length === 0 && (
            <div className="empty-state">
              ♙
              <h3>No registered dermatologists available</h3>
            </div>
          )}

          <div className="scan-history-list">
            {dermatologists.map((doctor) => (
              <div className="content-card" key={doctor.id}>
                <div className="profile-avatar">
                  {(doctor.name || "D").charAt(0).toUpperCase()}
                </div>

                <h3>{doctor.name}</h3>
                <p className="muted">{doctor.email}</p>

                <div className="profile-row">
                  <span>Specialization</span>
                  <strong>{doctor.specialization || "Not provided"}</strong>
                </div>

                <div className="profile-row">
                  <span>Qualification</span>
                  <strong>{doctor.qualification || "Not provided"}</strong>
                </div>

                <button
                  className="primary-btn"
                  onClick={() => {
                    setAppointmentForm({
                      dermatologist_id: doctor.id,
                      appointment_date: "",
                      reason: ""
                    });
                    setAppointmentMessage("");
                    setAppointmentsError("");
                    setSection("Appointments");
                  }}
                >
                  Book appointment →
                </button>
              </div>
            ))}
          </div>
        </div>
      );
    }

    // Appointments
    if (section === "Appointments") {
      return (
        <div className="content-card">
          <div className="card-heading">
            <div>
              <h2>Appointments</h2>
              <p className="muted">
                {role === "patient"
                  ? "Book and manage your dermatologist appointments"
                  : "Manage patient appointment requests"}
              </p>
            </div>

            <button
              className="secondary-btn"
              onClick={loadAppointments}
              disabled={appointmentsLoading}
            >
              {appointmentsLoading ? "Loading..." : "↻ Refresh"}
            </button>
          </div>

          {appointmentMessage && (
            <div className="success-message">{appointmentMessage}</div>
          )}

          {appointmentsError && (
            <div className="notice">{appointmentsError}</div>
          )}

          {role === "patient" && (
            <div className="appointment-form-section">
              <h3>Book an appointment</h3>

              {doctorsLoading && (
                <p className="muted">Loading registered dermatologists...</p>
              )}

              {!doctorsLoading && dermatologists.length === 0 && (
                <p className="muted">
                  No registered dermatologists are currently available.
                </p>
              )}

              <form onSubmit={bookAppointment}>
                <label>Select dermatologist</label>
                <select
                  value={appointmentForm.dermatologist_id}
                  onChange={(e) =>
                    setAppointmentForm({
                      ...appointmentForm,
                      dermatologist_id: e.target.value
                    })
                  }
                  required
                >
                  <option value="">Choose a dermatologist</option>
                  {dermatologists.map((doctor) => (
                    <option key={doctor.id} value={doctor.id}>
                      {doctor.name}
                    </option>
                  ))}
                </select>

                <label>Appointment date and time</label>
                <input
                  type="datetime-local"
                  value={appointmentForm.appointment_date}
                  min={new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
                    .toISOString()
                    .slice(0, 16)}
                  onChange={(e) =>
                    setAppointmentForm({
                      ...appointmentForm,
                      appointment_date: e.target.value
                    })
                  }
                  required
                />

                <label>Reason for appointment</label>
                <textarea
                  rows="3"
                  placeholder="Briefly describe your concern"
                  value={appointmentForm.reason}
                  onChange={(e) =>
                    setAppointmentForm({
                      ...appointmentForm,
                      reason: e.target.value
                    })
                  }
                  required
                />

                <button
                  className="primary-btn"
                  type="submit"
                  disabled={bookingLoading || dermatologists.length === 0}
                >
                  {bookingLoading ? "Submitting..." : "Request appointment →"}
                </button>
              </form>
            </div>
          )}

          <div className="appointment-list-section">
            <h3>
              {role === "patient"
                ? "My appointments"
                : "Appointment requests"}
            </h3>

            {appointmentsLoading && appointments.length === 0 && (
              <div className="empty-state">
                <h3>Loading appointments...</h3>
              </div>
            )}

            {!appointmentsLoading && appointments.length === 0 && (
              <div className="empty-state">
                ▦
                <h3>
                  {role === "patient"
                    ? "No appointments yet"
                    : "No appointment requests yet"}
                </h3>
              </div>
            )}

            {appointments.map((appointment) => (
              <div className="content-card" key={appointment.id}>
                <div className="scan-history-title-row">
                  <h3>
                    {role === "patient"
                      ? appointment.dermatologist_name
                      : appointment.patient_name}
                  </h3>

                  <span className={`scan-status ${
                    appointment.status === "confirmed"
                      ? "completed"
                      : appointment.status === "rejected" ||
                        appointment.status === "cancelled"
                      ? "failed"
                      : "pending"
                  }`}>
                    {appointment.status}
                  </span>
                </div>

                {role === "dermatologist" && (
                  <p className="muted">{appointment.patient_email}</p>
                )}

                <div className="profile-row">
                  <span>Appointment date</span>
                  <strong>{formatDate(appointment.appointment_date)}</strong>
                </div>

                <div className="profile-row">
                  <span>Reason</span>
                  <strong>{appointment.reason}</strong>
                </div>

                <div className="profile-row">
                  <span>Requested on</span>
                  <strong>{formatDate(appointment.created_at)}</strong>
                </div>

                {appointment.status === "pending" && (
                  <div className="appointment-actions">
                    {role === "patient" && (
                      <button
                        className="secondary-btn"
                        onClick={() => cancelAppointment(appointment.id)}
                        disabled={appointmentActionId === appointment.id}
                      >
                        {appointmentActionId === appointment.id
                          ? "Please wait..."
                          : "Cancel appointment"}
                      </button>
                    )}

                    {role === "dermatologist" && (
                      <>
                        <button
                          className="primary-btn"
                          onClick={() =>
                            updateAppointmentStatus(
                              appointment.id,
                              "confirmed"
                            )
                          }
                          disabled={appointmentActionId === appointment.id}
                        >
                          Accept
                        </button>

                        <button
                          className="secondary-btn"
                          onClick={() =>
                            updateAppointmentStatus(
                              appointment.id,
                              "rejected"
                            )
                          }
                          disabled={appointmentActionId === appointment.id}
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      );
    }

    // Profile
    if (section === "My profile") {
      return (
        <div className="content-card">
          <h2>My profile</h2>

          <div className="profile-avatar">
            {(user.name || "U").charAt(0).toUpperCase()}
          </div>

          <h3>{user.name || "User"}</h3>
          <p className="muted">{user.email}</p>

          <div className="profile-row">
            <span>Account name</span>
            <strong>{user.name || "Not provided"}</strong>
          </div>

          <div className="profile-row">
            <span>Account type</span>
            <strong>{role}</strong>
          </div>
        </div>
      );
    }

    // Notifications
    if (section === "Notifications") {
      return (
        <div className="content-card">
          <h2>Notifications</h2>
          <div className="empty-state">
            ♧
            <h3>You're all caught up</h3>
          </div>
        </div>
      );
    }

    // Admin pages
    if (section === "Users" || (section === "Dermatologists" && role === "admin")) {
      return (
        <div className="content-card">
          <h2>{section}</h2>
          <div className="empty-state">
            ♙
            <h3>No records to display</h3>
          </div>
        </div>
      );
    }

    // Dashboard
    return (
      <>
        <div className="welcome-row">
          <div>
            <h2>Good day, {user.name || "there"} 👋</h2>
          </div>

          {role === "patient" && (
            <button
              className="primary-btn"
              onClick={() => {
                setSection("Skin scan");
                setScanStep("upload");
              }}
            >
              ＋ New skin scan
            </button>
          )}
        </div>

        {role === "patient" ? (
          <>
            <div className="stats-grid">
              <div className="stat-card">
                <span className="stat-icon green">◉</span>
                <p>Total scans</p>
                <h2>{dashboardLoading ? "..." : dashboardStats.total_scans}</h2>
              </div>

              <div className="stat-card">
                <span className="stat-icon blue">▦</span>
                <p>Completed scans</p>
                <h2>{dashboardLoading ? "..." : dashboardStats.completed_scans}</h2>
              </div>

              <div className="stat-card">
                <span className="stat-icon purple">◷</span>
                <p>Pending scans</p>
                <h2>{dashboardLoading ? "..." : dashboardStats.pending_scans}</h2>
              </div>

              <div className="stat-card">
                <span className="stat-icon green">!</span>
                <p>Failed scans</p>
                <h2>{dashboardLoading ? "..." : dashboardStats.failed_scans}</h2>
              </div>
            </div>

            {dashboardError && (
              <div className="notice">
                <p>{dashboardError}</p>
                <button className="secondary-btn" onClick={loadDashboardStats}>
                  Try again
                </button>
              </div>
            )}

            <div className="dashboard-grid">
              <div className="content-card">
                <div className="card-heading">
                  <h3>Get started</h3>
                </div>

                <div className="action-item">
                  <span className="action-icon">＋</span>
                  <div>
                    <strong>Complete a skin scan</strong>
                  </div>
                  <button onClick={() => setSection("Skin scan")}>→</button>
                </div>

                <div className="action-item">
                  <span className="action-icon">♙</span>
                  <div>
                    <strong>Find a dermatologist</strong>
                  </div>
                  <button onClick={() => setSection("Dermatologists")}>→</button>
                </div>
              </div>

              <div className="content-card">
                <div className="card-heading">
                  <h3>Recent scans</h3>
                  <button
                    className="secondary-btn"
                    onClick={loadDashboardStats}
                    disabled={dashboardLoading}
                  >
                    {dashboardLoading ? "Refreshing..." : "↻ Refresh"}
                  </button>
                </div>

                {dashboardLoading && dashboardStats.recent_scans.length === 0 && (
                  <div className="empty-state">
                    <h3>Loading recent scans...</h3>
                  </div>
                )}

                {!dashboardLoading &&
                  !dashboardError &&
                  dashboardStats.recent_scans.length === 0 && (
                    <div className="empty-state">
                      <h3>No scans yet</h3>
                      <button
                        className="primary-btn"
                        onClick={() => setSection("Skin scan")}
                      >
                        Start a scan
                      </button>
                    </div>
                  )}

                {dashboardStats.recent_scans.length > 0 && (
                  <div className="scan-history-list">
                    {dashboardStats.recent_scans.map((scan) => (
                      <div className="scan-history-item" key={scan.scan_id}>
                        <div className="scan-history-details">
                          <div className="scan-history-title-row">
                            <h3>
                              {scan.prediction_label ||
                                (scan.status === "prediction_failed"
                                  ? "Prediction unavailable"
                                  : "Analysis pending")}
                            </h3>

                            <span className={`scan-status ${
                              scan.status === "completed"
                                ? "completed"
                                : scan.status === "prediction_failed"
                                ? "failed"
                                : "pending"
                            }`}>
                              {scan.status === "completed"
                                ? "Completed"
                                : scan.status === "prediction_failed"
                                ? "Failed"
                                : "Pending"}
                            </span>
                          </div>

                          {scan.prediction && (
                            <p className="muted">
                              Model class: {scan.prediction.toUpperCase()}
                            </p>
                          )}

                          {typeof scan.confidence === "number" && (
                            <p className="muted">
                              Model confidence: {scan.confidence.toFixed(2)}%
                            </p>
                          )}

                          <p className="muted">{formatDate(scan.uploaded_at)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {dashboardStats.recent_scans.length > 0 && (
                  <button
                    className="primary-btn"
                    onClick={() => setSection("Scan history")}
                  >
                    View all scans →
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="content-card">
            <h2>
              {role === "admin"
                ? "Administration overview"
                : "Dermatologist overview"}
            </h2>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <SessionTimeout enabled={!!user} />

      <div className="app-layout">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-icon">✚</span>
            Skin Disease Detection System
          </div>

          <div className="workspace-label">{role.toUpperCase()} WORKSPACE</div>

          <nav>
            {menu.map(item => (
              <button
                key={item}
                className={section === item ? "nav-active" : ""}
                onClick={() => setSection(item)}
              >
                <span>
                  {({
                    "Overview": "⌂",
                    "Skin scan": "＋",
                    "Scan history": "◷",
                    "Dermatologists": "♙",
                    "Appointments": "▦",
                    "My profile": "○",
                    "Notifications": "♧",
                    "Consultations": "▧",
                    "Users": "♙"
                  })[item] || "•"}
                </span>
                {item}
              </button>
            ))}
          </nav>

          <div className="sidebar-bottom">
            <div className="user-mini">
              <div className="avatar">
                {(user.name || "U").charAt(0).toUpperCase()}
              </div>

              <div>
                <strong>{user.name || "User"}</strong>
                <small>{role}</small>
              </div>
            </div>

            <button className="logout-btn" onClick={logout}>
              ↪ Sign out
            </button>
          </div>
        </aside>

        <main className="main-area">
          <header className="topbar">
            <div>
              <span className="muted">Workspace</span>
              <strong> / {section}</strong>
            </div>

            <div className="topbar-right">
              <span className="status-dot"></span>
              <span>System online</span>
              <div className="avatar small-avatar">
                {(user.name || "U").charAt(0).toUpperCase()}
              </div>
            </div>
          </header>

          <div className="page-content">{showContent()}</div>
        </main>
      </div>
    </>
  );
}

export default App;
