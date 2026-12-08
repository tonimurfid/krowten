import React, { useState, useEffect, useRef } from "react";
import { CloseIcon, PencilIcon, PlusIcon, TrashIcon } from "./Icons";

export default function Sidebar({
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onRenameConversation,
  onDeleteConversation,
  onOpenSettings,
  currentUser,
  onOpenAuth,
  onSignOut,
  isMobileOpen,
  onCloseMobile,
  isCreating,
}) {
  const [editingId, setEditingId] = useState(null);
  const [editTitle, setEditTitle] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const editInputRef = useRef(null);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  useEffect(() => {
    if (!isMobileOpen) return undefined;
    const handleKey = (e) => {
      if (e.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isMobileOpen, onCloseMobile]);

  const startRename = (conv) => {
    setConfirmDeleteId(null);
    setEditingId(conv.id);
    setEditTitle(conv.title);
  };

  const commitRename = async (id) => {
    const trimmed = editTitle.trim();
    setEditingId(null);
    if (trimmed) {
      await onRenameConversation(id, trimmed);
    }
  };

  const content = (
    <div className="flex flex-col h-full bg-[#F4F5F2] border-r border-[#DCE1DC] w-64 shrink-0">
      <div className="px-5 pt-5 pb-4 flex items-center justify-between">
        <a
          href="#workspace-top"
          className="text-2xl font-bold tracking-tight text-[#1B211E] leading-none"
        >
          krowten.
        </a>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
          className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#4E5953] hover:text-[#1B211E] hover:bg-[#E8EEE7]"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="px-4 pb-4">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          disabled={isCreating}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-lg bg-[#2D4F40] hover:bg-[#213D31] disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 transition-colors"
        >
          <PlusIcon className="w-4 h-4" />
          <span>{isCreating ? "Creating..." : "New chat"}</span>
        </button>
      </div>

      <nav aria-label="Recent conversations" className="flex-1 overflow-y-auto px-3 pb-3">
        <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-[#4E5953]">
          Recent
        </div>

        {conversations.length === 0 ? (
          <p className="px-2 py-3 text-xs text-[#4E5953] leading-relaxed">
            No conversations yet. Start a new chat to ask a question.
          </p>
        ) : (
          <ul className="space-y-1">
            {conversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              const isEditing = editingId === conv.id;
              const isDeleting = confirmDeleteId === conv.id;

              return (
                <li key={conv.id}>
                  {isEditing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        commitRename(conv.id);
                      }}
                      className="px-2 py-1"
                    >
                      <label htmlFor={`rename-${conv.id}`} className="sr-only">
                        Rename conversation
                      </label>
                      <input
                        id={`rename-${conv.id}`}
                        ref={editInputRef}
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        onBlur={() => commitRename(conv.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        className="w-full min-h-[40px] px-2.5 py-1.5 text-sm bg-white border border-[#737E78] rounded-md text-[#1B211E]"
                      />
                    </form>
                  ) : isDeleting ? (
                    <div className="p-2 rounded-lg bg-[#FEF3F2] border border-[#B42318]/40 text-xs">
                      <p className="text-[#1B211E] font-medium mb-2">
                        Delete "{conv.title}"?
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onDeleteConversation(conv.id);
                          }}
                          className="min-h-[36px] px-3 py-1 rounded-md bg-[#B42318] text-white font-medium hover:bg-[#911C13]"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-3 py-1 rounded-md border border-[#737E78] bg-white text-[#1B211E] hover:bg-[#F4F5F2]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`group flex items-center rounded-lg transition-colors ${
                        isActive ? "bg-[#E8EEE7]" : "hover:bg-[#E8EEE7]/60"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectConversation(conv.id);
                          onCloseMobile();
                        }}
                        className={`flex-1 min-h-[44px] px-3 py-2 text-left text-sm truncate ${
                          isActive
                            ? "font-semibold text-[#1B211E]"
                            : "font-normal text-[#4E5953] hover:text-[#1B211E]"
                        }`}
                      >
                        {conv.title}
                      </button>

                      <div className="flex items-center pr-1 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => startRename(conv)}
                          aria-label={`Rename ${conv.title}`}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-[#4E5953] hover:text-[#1B211E] hover:bg-white/70"
                        >
                          <PencilIcon />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(conv.id)}
                          aria-label={`Delete ${conv.title}`}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-[#4E5953] hover:text-[#B42318] hover:bg-white/70"
                        >
                          <TrashIcon />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      <div className="p-3 border-t border-[#DCE1DC] space-y-1.5">
        {currentUser ? (
          <div className="px-3 py-2 rounded-lg bg-[#E8EEE7]/70 border border-[#DCE1DC]">
            <div className="text-xs font-semibold text-[#1B211E] truncate">
              {currentUser.name}
            </div>
            <div className="text-[11px] text-[#4E5953] truncate">
              {currentUser.email}
            </div>
            <button
              type="button"
              onClick={() => {
                onSignOut();
                onCloseMobile();
              }}
              className="mt-1.5 min-h-[36px] text-xs font-medium text-[#B42318] hover:underline"
            >
              Sign out
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              onOpenAuth();
              onCloseMobile();
            }}
            className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[#737E78] bg-white text-center text-sm font-medium text-[#1B211E] hover:bg-[#E8EEE7] transition-colors"
          >
            Sign in / Register
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          className="w-full min-h-[44px] px-3 py-2 rounded-lg text-left text-sm font-medium text-[#4E5953] hover:text-[#1B211E] hover:bg-[#E8EEE7] transition-colors"
        >
          Settings
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:flex h-full" aria-label="Workspace sidebar">
        {content}
      </aside>

      {isMobileOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Conversation navigation"
        >
          <div
            className="fixed inset-0 bg-[#1B211E]/35"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
