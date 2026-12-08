import React, { useEffect, useState } from "react";
import { CloseIcon } from "./Icons";

export default function SettingsModal({
  isOpen,
  onClose,
  apiBaseUrl,
  onSaveApiBaseUrl,
  connectionStatus,
  healthInfo,
  allowOfflineFallback,
  onToggleOfflineFallback,
  sessionId,
  onResetSession,
  onRetryConnection,
}) {
  const [draftUrl, setDraftUrl] = useState(apiBaseUrl);

  useEffect(() => {
    setDraftUrl(apiBaseUrl);
  }, [apiBaseUrl, isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    onSaveApiBaseUrl(draftUrl);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        className="fixed inset-0 bg-[#1B211E]/40"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg rounded-xl bg-white border border-[#737E78] p-6">
        <div className="flex items-center justify-between pb-4 border-b border-[#DCE1DC]">
          <h2 id="settings-modal-title" className="text-lg font-bold text-[#1B211E]">
            Workspace settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#4E5953] hover:text-[#1B211E] hover:bg-[#F4F5F2]"
          >
            <CloseIcon />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div>
            <label
              htmlFor="settings-api-url"
              className="block text-sm font-medium text-[#1B211E] mb-1.5"
            >
              FastAPI backend URL
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="settings-api-url"
                type="url"
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                placeholder="http://127.0.0.1:8000"
                className="flex-1 min-h-[44px] px-3 py-2 text-sm rounded-lg border border-[#737E78] bg-white text-[#1B211E] font-mono-tech"
              />
              <button
                type="submit"
                className="min-h-[44px] px-4 py-2 rounded-lg bg-[#2D4F40] hover:bg-[#213D31] text-white text-sm font-medium shrink-0"
              >
                Save and test
              </button>
            </div>
            <p className="mt-1.5 text-xs text-[#4E5953]">
              Status:{" "}
              <strong className="text-[#1B211E]">
                {connectionStatus === "connected"
                  ? healthInfo?.full_rag_ready
                    ? "Connected (Full ChromaDB RAG + SQLite)"
                    : "Connected (Backend API + SQLite)"
                  : "Backend unreachable"}
              </strong>
            </p>
          </div>

          <div className="p-3.5 rounded-lg bg-[#F7F8F5] border border-[#DCE1DC]">
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={allowOfflineFallback}
                onChange={(e) => onToggleOfflineFallback(e.target.checked)}
                className="mt-1 w-4 h-4 accent-[#2D4F40]"
              />
              <span className="text-sm text-[#1B211E]">
                Allow limited offline fallback when backend is unreachable
                <span className="block text-xs text-[#4E5953] mt-0.5">
                  Uses a 135-passage client-side subset (not the full 11,326-chunk ChromaDB) and does not persist chats to SQLite.
                </span>
              </span>
            </label>
          </div>

          <div className="pt-3 border-t border-[#DCE1DC] flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="text-[#4E5953] font-mono-tech">
              Session: <span className="text-[#1B211E]">{sessionId}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRetryConnection}
                className="min-h-[40px] px-3 py-1.5 rounded-lg border border-[#737E78] text-[#1B211E] hover:bg-[#F4F5F2] font-medium"
              >
                Retry backend
              </button>
              <button
                type="button"
                onClick={onResetSession}
                className="min-h-[40px] px-3 py-1.5 rounded-lg border border-[#B42318] text-[#B42318] hover:bg-[#FEF3F2] font-medium"
              >
                New session ID
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
