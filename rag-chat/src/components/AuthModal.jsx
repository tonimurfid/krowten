import React, { useEffect, useState } from "react";
import { CloseIcon } from "./Icons";

export default function AuthModal({
  isOpen,
  onClose,
  onLogin,
  onRegister,
}) {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    setError(null);
    const handleKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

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
      <div className="relative z-10 w-full max-w-md rounded-xl bg-white border border-[#737E78] p-6">
        <div className="flex items-center justify-between pb-4 border-b border-[#DCE1DC]">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-bold text-[#1B211E]">
              {mode === "login" ? "Sign in to krowten." : "Create your krowten. account"}
            </h2>
            <p className="text-xs text-[#4E5953] mt-0.5">
              Save and isolate your coursework conversations with your email account.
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

        <div className="mt-4 grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#F4F5F2] border border-[#DCE1DC]">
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

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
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
              Email address (Gmail or academic email)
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
