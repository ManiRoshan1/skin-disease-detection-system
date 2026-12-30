
import { useEffect } from "react";
import { auth } from "../firebase";
import { signOut } from "firebase/auth";

// for 1min make to 60 * 1000

const INACTIVITY_LIMIT = 60 * 60 * 1000; // 1 hour 

function SessionTimeout({ enabled }) {
  useEffect(() => {
    if (!enabled) return;
    let timeout;
    // Automatically log out after one hour without activity
    function resetTimer() {
      clearTimeout(timeout);

      timeout = setTimeout(async () => {
        try {
          localStorage.removeItem("token");
          localStorage.removeItem("name");
          localStorage.removeItem("role");

          await signOut(auth);

          alert("Your session expired due to inactivity. Please log in again.");
        } catch (error) {
          console.error("Session logout error:", error);
        }
      }, INACTIVITY_LIMIT);
    }
    // User activity resets the inactivity timer
    const events = [
      "mousemove",
      "mousedown",
      "keydown",
      "scroll",
      "touchstart",
      "click"
    ];
    events.forEach(event => {
      window.addEventListener(event, resetTimer);
    });
    resetTimer();
    return () => {
      clearTimeout(timeout);

      events.forEach(event => {
        window.removeEventListener(event, resetTimer);
      });
    };
  }, [enabled]);
  return null;
}
export default SessionTimeout;