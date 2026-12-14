import React, { useEffect, useRef, useState } from "react";
import { CloseIcon } from "./Icons";

function GoogleMark() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.44a5.5 5.5 0 01-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0012 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.29A7.2 7.2 0 014.91 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 000 12c0 1.94.46 3.77 1.29 5.39l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 001.29 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"
      />
    </svg>
  );
}

export default function AuthModal({
  isOpen,
  onClose,
  onLogin,
  onRegister,
  onGoogleLogin,
  googleConfig,
}) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [googleHint, setGoogleHint] = useState(false);
  const googleBtnRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    setError(null);
    setGoogleHint(false);
    const handleKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !googleConfig?.google_enabled || !googleConfig?.google_client_id) {
      return undefined;
    }

    let cancelled = false;
    const renderGoogleButton = () => {
      if (cancelled || !window.google?.accounts?.id || !googleBtnRef.current) return;
      googleBtnRef.current.innerHTML = "";
      window.google.accounts.id.initialize({
        client_id: googleConfig.google_client_id,
        callback: async (response) => {
          if (!response?.credential) return;
          setSubmitting(true);
          setError(null);
          try {
            await onGoogleLogin(response.credential);
            onClose();
          } catch (err) {
            setError(err.message || "Google sign-in failed.");
          } finally {
            setSubmitting(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: "outline",
        size: "large",
        width: 360,
        text: "continue_with",
        shape: "rectangular",
      });
    };

    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return () => {
        cancelled = true;
      };
    }

    const existingScript = document.getElementById("google-gsi-script");
    if (existingScript) {
      existingScript.addEventListener("load", renderGoogleButton);
      return () => {
        cancelled = true;
        existingScript.removeEventListener("load", renderGoogleButton);
      };
    }

    const script = document.createElement("script");
    script.id = "google-gsi-script";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = renderGoogleButton;
    document.body.appendChild(script);

    return () => {
      cancelled = true;
    };
  }, [isOpen, googleConfig, onGoogleLogin, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (mode === "register" && name.trim().length < 2) {
      setError("Name must be at least 2 characters.");
      return;
    }
    if (!email.includes("@")) {
      setError("Please enter a valid email address (for example, name@gmail.com).");
      return;
    }
    if (mode === "register" && password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }

    setSubmitting(true);
    try {
      if (mode === "register") {
        await onRegister({ name: name.trim(), email: email.trim(), password });
      } else {
        await onLogin({ email: email.trim(), password });
      }
      setName("");
      setEmail("");
      setPassword("");
      onClose();
    } catch (err) {
      setError(err.message || "Authentication failed. Please check your credentials.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div
        className="fixed inset-0 bg-[#1B211E]/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md rounded-xl bg-white border border-[#737E78] p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-4 border-b border-[#DCE1DC]">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-bold text-[#1B211E]">
              {mode === "login" ? "Sign in to krowten." : "Create your krowten. account"}
            </h2>
            <p className="text-xs text-[#4E5953] mt-0.5">
              Sign in with Google or email to save your coursework history.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#4E5953] hover:text-[#1B211E] hover:bg-[#F4F5F2]"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="mt-4">
          {googleConfig?.google_enabled ? (
            <div ref={googleBtnRef} className="flex justify-center min-h-[44px]" />
          ) : (
            <div>
              <button
                type="button"
                onClick={() => setGoogleHint((v) => !v)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-lg border border-[#737E78] bg-white hover:bg-[#F4F5F2] text-sm font-medium text-[#1B211E] flex items-center justify-center gap-2.5 transition-colors"
              >
                <GoogleMark />
                <span>Continue with Google</span>
              </button>
              {googleHint && (
                <div className="mt-2 p-3 rounded-lg bg-[#FEF7EC] border border-[#DCE1DC] text-xs text-[#9A5B13] leading-relaxed">
                  Google OAuth is ready in the backend (`POST /auth/google`), but{" "}
                  <code className="font-mono-tech">GOOGLE_CLIENT_ID</code> is not set in{" "}
                  <code className="font-mono-tech">.env</code> yet. Add your Google Cloud OAuth Web Client ID and restart FastAPI to enable 1-click Google Sign-In, or use email sign-in below.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="my-4 flex items-center gap-3 text-xs text-[#4E5953]">
          <div className="flex-1 h-px bg-[#DCE1DC]" />
          <span>or continue with email</span>
          <div className="flex-1 h-px bg-[#DCE1DC]" />
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F4F5F2] border border-[#DCE1DC]">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`min-h-[40px] rounded-md text-sm font-medium transition-colors ${
              mode === "login"
                ? "bg-white text-[#1B211E] shadow-sm"
                : "text-[#4E5953] hover:text-[#1B211E]"
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`min-h-[40px] rounded-md text-sm font-medium transition-colors ${
              mode === "register"
                ? "bg-white text-[#1B211E] shadow-sm"
                : "text-[#4E5953] hover:text-[#1B211E]"
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {mode === "register" && (
            <div>
              <label
                htmlFor="auth-name"
                className="block text-sm font-medium text-[#1B211E] mb-1"
              >
                Full name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your Name"
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-lg border border-[#737E78] bg-white text-[#1B211E]"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="block text-sm font-medium text-[#1B211E] mb-1"
            >
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@gmail.com"
              className="w-full min-h-[44px] px-3 py-2 text-sm rounded-lg border border-[#737E78] bg-white text-[#1B211E]"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-sm font-medium text-[#1B211E] mb-1"
            >
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "register" ? "At least 8 characters" : "Enter your password"}
              className="w-full min-h-[44px] px-3 py-2 text-sm rounded-lg border border-[#737E78] bg-white text-[#1B211E]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF3F2] border border-[#B42318]/40 text-xs text-[#B42318]"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#2D4F40] hover:bg-[#213D31] disabled:opacity-60 text-white text-sm font-medium transition-colors"
          >
            {submitting
              ? mode === "login"
                ? "Signing in..."
                : "Creating account..."
              : mode === "login"
              ? "Sign in with Email"
              : "Create account"}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium text-[#4E5953] hover:text-[#1B211E] hover:bg-[#F4F5F2]"
          >
            Continue as guest
          </button>
        </form>
      </div>
    </div>
  );
}
