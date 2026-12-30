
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

function normalizeRole(role) {
  if (role === "user") return "patient";
  if (["patient", "dermatologist", "admin"].includes(role)) return role;
  return "patient";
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
    if (detail && typeof detail === "object") {
      return detail.msg || "Backend validation error.";
    }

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
    } catch (err) {
      setError(getFirebaseError(err));
    } finally {
      setUploadLoading(false);
    }
  }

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

            {page === "forgot" && (
              <>
                <h2>Forgot password?</h2>
              </>
            )}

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
      "Overview", "Skin scan", "Scan history", "Condition library",
      "Dermatologists", "Appointments", "My profile", "Notifications"
    ],
    dermatologist: [
      "Overview", "Consultations", "Appointments", "My profile"
    ],
    admin: [
      "Overview", "Users", "Dermatologists", "Disease categories"
    ]
  };

  const role = normalizeRole(user.role);
  const menu = menus[role];

  function showContent() {
    if (section === "Skin scan" && role === "patient") {
      return (
        <div className="content-card scan-card">
          <span className="eyebrow">SKIN ANALYSIS</span>
          <h2>
            {scanStep === "upload"
              ? "Upload your skin image"
              : scanStep === "review"
              ? "Review your image"
              : "Upload result"}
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
                  {uploadLoading ? "Uploading..." : "Continue to upload →"}
                </button>
              </div>
            </div>
          )}

          {scanStep === "result" && uploadResult && (
            <div className="result-area">
              <div className="result-demo">UPLOAD SUCCESSFUL</div>
              <img src={preview} alt="Uploaded skin" />
              <h2>Image uploaded successfully!</h2>
              <div className="profile-row">
                <span>File name</span>
                <strong>{uploadResult.filename}</strong>
              </div>
              <div className="profile-row">
                <span>Upload status</span>
                <strong>Successful</strong>
              </div>
              <div className="notice">
                AI prediction is not connected yet. This upload does not provide a medical diagnosis.
              </div>
              <button className="primary-btn" onClick={newScan}>
                Start new scan
              </button>
            </div>
          )}
        </div>
      );
    }

    if (section === "Scan history" && role === "patient") {
      return (
        <div className="content-card">
          <h2>Scan history</h2>
          <div className="empty-state">
            ◷
            <h3>No scans yet</h3>
            <button className="primary-btn" onClick={() => setSection("Skin scan")}>
              Start a scan
            </button>
          </div>
        </div>
      );
    }

    if (section === "Condition library" || section === "Disease categories") {
      return (
        <div className="content-card">
          <h2>Skin condition library</h2>
          <div className="info-grid">
            {["Acne", "Eczema", "Psoriasis", "Rosacea", "Melanoma", "Dermatitis"].map((item, i) => (
              <div className="info-card" key={item}>
                <div className="info-symbol">
                  {["◉", "✿", "◈", "◎", "◇", "✚"][i]}
                </div>
                <h3>{item}</h3>
                <span className="text-link">Learn more →</span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (
      (section === "Dermatologists" && role !== "admin") ||
      section === "Consultations"
    ) {
      return (
        <div className="content-card">
          <h2>{section}</h2>
          <div className="empty-state">
            ♙
            <h3>No professionals to display</h3>
          </div>
        </div>
      );
    }

    if (section === "Appointments") {
      return (
        <div className="content-card">
          <h2>Appointments</h2>
          <div className="empty-state">
            ▦
            <h3>No appointments yet</h3>
          </div>
        </div>
      );
    }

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
                <h2>0</h2>
              </div>
              <div className="stat-card">
                <span className="stat-icon blue">▦</span>
                <p>Appointments</p>
                <h2>0</h2>
              </div>
              <div className="stat-card">
                <span className="stat-icon purple">♡</span>
                <p>Saved conditions</p>
                <h2>0</h2>
              </div>
            </div>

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
                <div className="action-item">
                  <span className="action-icon">▤</span>
                  <div>
                    <strong>Explore skin conditions</strong>
                  </div>
                  <button onClick={() => setSection("Condition library")}>→</button>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="content-card">
            <h2>{role === "admin" ? "Administration overview" : "Dermatologist overview"}</h2>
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
                    "Condition library": "▤",
                    "Dermatologists": "♙",
                    "Appointments": "▦",
                    "My profile": "○",
                    "Notifications": "♧",
                    "Consultations": "▧",
                    "Users": "♙",
                    "Disease categories": "◇"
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
            <button className="logout-btn" onClick={logout}>↪ Sign out</button>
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
