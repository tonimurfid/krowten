import React, { useState, useEffect, useRef, useCallback } from "react";
import "./App.css";
import MarkdownRenderer from "./MarkdownRenderer";
import Sidebar from "./components/Sidebar";
import SourcesDrawer from "./components/SourcesDrawer";
import SettingsModal from "./components/SettingsModal";
import AuthModal from "./components/AuthModal";
import {
  ArrowUpIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  MenuIcon,
  ThumbDownIcon,
  ThumbUpIcon,
} from "./components/Icons";
import {
  apiClient,
  getAuthToken,
  getDefaultApiBaseUrl,
  getOrCreateSessionId,
  resetSessionId,
  saveApiBaseUrl,
  saveAuthToken,
} from "./api/client";
import { runClientSideRag } from "./utils/localRagEngine";

const SUGGESTED_QUESTIONS = [
  {
    label: "TCP Three-Way Handshake",
    prompt: "How does TCP establish a connection using the three-way handshake?",
  },
  {
    label: "OSPF vs BGP Routing",
    prompt: "Compare OSPF intra-AS link-state routing and BGP inter-AS path-vector routing.",
  },
  {
    label: "IEEE 802.11 CSMA/CA",
    prompt: "Why does IEEE 802.11 Wi-Fi use CSMA/CA and RTS/CTS instead of CSMA/CD?",
  },
  {
    label: "OS Deadlock Conditions",
    prompt: "What are the four necessary conditions for operating system deadlock?",
  },
];

function formatModeBadge(mode) {
  if (!mode || mode === "full_rag") return null;
  if (mode === "full_corpus_fts") return "Full 11,326-chunk FTS index";
  if (mode === "meta_conversation") return "Conversation memory";
  if (mode === "no_relevant_context") return "Out of scope (0 sources)";
  if (mode === "client_offline") return "Limited offline corpus (135 passages)";
  return "Backend fallback corpus (135 passages)";
}

function summarizePrimaryBook(citations) {
  if (!citations || citations.length === 0) return "Textbook corpus";
  const first = citations[0];
  const shortBook = (first.book_title || "Textbook").split(":")[0];
  return first.authors ? `${shortBook} (${first.authors})` : shortBook;
}

export default function App() {
  const [apiBaseUrl, setApiBaseUrl] = useState(getDefaultApiBaseUrl);
  const [sessionId, setSessionId] = useState(getOrCreateSessionId);
  const [connectionStatus, setConnectionStatus] = useState("checking"); // "checking" | "connected" | "offline"
  const [healthInfo, setHealthInfo] = useState(null);
  const [allowOfflineFallback, setAllowOfflineFallback] = useState(true);

  const [conversations, setConversations] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [messages, setMessages] = useState([]);

  const [input, setInput] = useState("");
  const [isLoadingConversations, setIsLoadingConversations] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorState, setErrorState] = useState(null); // { message, retryQuery }

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [googleConfig, setGoogleConfig] = useState({ google_enabled: false, google_client_id: "" });
  const [inspectedMessageId, setInspectedMessageId] = useState(null);
  const [copiedMessageId, setCopiedMessageId] = useState(null);

  const messagesEndRef = useRef(null);
  const composerRef = useRef(null);

  const inspectedMessage =
    messages.find((m) => m.id === inspectedMessageId) || null;

  const loadWorkspace = useCallback(
    async (targetBaseUrl = apiBaseUrl) => {
      setConnectionStatus("checking");
      setIsLoadingConversations(true);
      setErrorState(null);

      try {
        const health = await apiClient.checkHealth(targetBaseUrl);
        setHealthInfo(health);
        setConnectionStatus("connected");

        try {
          const authCfg = await apiClient.getAuthConfig(targetBaseUrl);
          if (authCfg) setGoogleConfig(authCfg);
        } catch (_cfgErr) {
          setGoogleConfig({ google_enabled: false, google_client_id: "" });
        }

        if (getAuthToken()) {
          try {
            const me = await apiClient.getMe(targetBaseUrl);
            setCurrentUser(me);
          } catch (_authErr) {
            saveAuthToken(null);
            setCurrentUser(null);
          }
        } else {
          setCurrentUser(null);
        }

        const convList = await apiClient.listConversations(targetBaseUrl);
        setConversations(convList);

        if (convList.length > 0) {
          const firstId = convList[0].id;
          setActiveConversationId(firstId);
          const detail = await apiClient.getConversation(targetBaseUrl, firstId);
          setMessages(detail.messages || []);
        } else {
          setActiveConversationId(null);
          setMessages([]);
        }
      } catch (_err) {
        setHealthInfo(null);
        setConnectionStatus("offline");
      } finally {
        setIsLoadingConversations(false);
      }
    },
    [apiBaseUrl]
  );

  useEffect(() => {
    loadWorkspace(apiBaseUrl);
  }, [apiBaseUrl, loadWorkspace]);

  const handleSelectConversation = async (conversationId) => {
    setActiveConversationId(conversationId);
    setInspectedMessageId(null);
    setErrorState(null);

    if (connectionStatus !== "connected") {
      return;
    }

    try {
      const detail = await apiClient.getConversation(apiBaseUrl, conversationId);
      setMessages(detail.messages || []);
    } catch (err) {
      setErrorState({
        message: err.message || "Failed to load conversation messages.",
        retryQuery: null,
      });
    }
  };

  const handleNewChat = () => {
    setErrorState(null);
    setInspectedMessageId(null);

    // Reuse an existing empty draft instead of creating duplicate empty conversations
    if (activeConversationId === null && messages.length === 0) {
      if (composerRef.current) composerRef.current.focus();
      return;
    }

    setActiveConversationId(null);
    setMessages([]);
    if (composerRef.current) composerRef.current.focus();
  };

  const handleRenameConversation = async (conversationId, newTitle) => {
    if (connectionStatus !== "connected") {
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? { ...c, title: newTitle } : c))
      );
      return;
    }

    try {
      const updated = await apiClient.renameConversation(
        apiBaseUrl,
        conversationId,
        newTitle
      );
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? updated : c))
      );
    } catch (err) {
      setErrorState({
        message: err.message || "Could not rename conversation.",
        retryQuery: null,
      });
    }
  };

  const handleDeleteConversation = async (conversationId) => {
    if (connectionStatus === "connected") {
      try {
        await apiClient.deleteConversation(apiBaseUrl, conversationId);
      } catch (err) {
        setErrorState({
          message: err.message || "Could not delete conversation.",
          retryQuery: null,
        });
        return;
      }
    }

    const remaining = conversations.filter((c) => c.id !== conversationId);
    setConversations(remaining);

    if (activeConversationId === conversationId) {
      setInspectedMessageId(null);
      if (remaining.length > 0 && connectionStatus === "connected") {
        handleSelectConversation(remaining[0].id);
      } else if (remaining.length > 0) {
        setActiveConversationId(remaining[0].id);
        setMessages([]);
      } else {
        setActiveConversationId(null);
        setMessages([]);
      }
    }
  };

  const handleSendMessage = async (rawText) => {
    const queryText = (rawText || "").trim();
    if (!queryText || isSending) return;

    setInput("");
    setErrorState(null);
    setIsSending(true);

    const optimisticUserMsg = {
      id: `temp-user-${Date.now()}`,
      role: "user",
      content: queryText,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    if (connectionStatus === "connected") {
      const tempAssistantId = `temp-asst-${Date.now()}`;
      try {
        let targetConvId = activeConversationId;
        if (!targetConvId || targetConvId.startsWith("offline-")) {
          const created = await apiClient.createConversation(apiBaseUrl, "New conversation");
          targetConvId = created.id;
          setActiveConversationId(created.id);
          setConversations((prev) => [created, ...prev.filter((c) => !c.id.startsWith("offline-"))]);
        }

        if (typeof apiClient.sendMessageStream === "function") {
          setMessages((prev) => [
            ...prev,
            {
              id: tempAssistantId,
              role: "assistant",
              content: "",
              citations: [],
              retrieval_mode: null,
              isStreaming: true,
              created_at: new Date().toISOString(),
            },
          ]);

          const doneResult = await apiClient.sendMessageStream(
            apiBaseUrl,
            targetConvId,
            queryText,
            {
              onMeta: (metaEvt) => {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === tempAssistantId
                      ? {
                          ...m,
                          retrieval_mode: metaEvt.retrieval_mode,
                          citations: metaEvt.citations || [],
                        }
                      : m
                  )
                );
              },
              onToken: (delta) => {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === tempAssistantId
                      ? { ...m, content: (m.content || "") + delta }
                      : m
                  )
                );
                messagesEndRef.current?.scrollIntoView({ behavior: "auto" });
              },
            }
          );

          if (doneResult && doneResult.assistant_message) {
            setMessages((prev) => [
              ...prev.filter(
                (m) => m.id !== optimisticUserMsg.id && m.id !== tempAssistantId
              ),
              doneResult.user_message,
              doneResult.assistant_message,
            ]);
            setConversations((prev) => {
              const withoutCurrent = prev.filter(
                (c) => c.id !== doneResult.conversation.id
              );
              return [doneResult.conversation, ...withoutCurrent];
            });
          }
        } else {
          const result = await apiClient.sendMessage(apiBaseUrl, targetConvId, queryText);
          setMessages((prev) => [
            ...prev.filter((m) => m.id !== optimisticUserMsg.id),
            result.user_message,
            result.assistant_message,
          ]);
          setConversations((prev) => {
            const withoutCurrent = prev.filter((c) => c.id !== result.conversation.id);
            return [result.conversation, ...withoutCurrent];
          });
        }
      } catch (err) {
        setMessages((prev) =>
          prev.filter((m) => m.id !== optimisticUserMsg.id && m.id !== tempAssistantId)
        );
        setErrorState({
          message:
            err.message ||
            "Backend request failed. Check that FastAPI is running and retry.",
          retryQuery: queryText,
        });
      } finally {
        setIsSending(false);
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }, 50);
      }
      return;
    }

    // Explicit offline fallback mode (only when allowed by user)
    if (!allowOfflineFallback) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
      setIsSending(false);
      setErrorState({
        message:
          "Backend unavailable. Start FastAPI on port 8000 and click Retry, or enable the 135-passage offline fallback in Settings.",
        retryQuery: queryText,
      });
      return;
    }

    const localResult = runClientSideRag(queryText, 15, 5);
    const localAssistantMsg = {
      id: `offline-asst-${Date.now()}`,
      role: "assistant",
      content: localResult.response,
      retrieval_mode: "client_offline",
      citations: localResult.citations,
      telemetry: {
        ...localResult.telemetry,
        retrieval_mode: "client_offline",
        generation_mode: "deterministic_offline",
      },
      created_at: new Date().toISOString(),
    };

    const convTitle =
      queryText.length <= 48 ? queryText : `${queryText.slice(0, 45)}...`;
    if (!activeConversationId) {
      const localConvId = `offline-${Date.now()}`;
      setActiveConversationId(localConvId);
      setConversations((prev) => [
        { id: localConvId, title: convTitle, message_count: 2 },
        ...prev,
      ]);
    } else {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConversationId && c.title === "Offline session"
            ? { ...c, title: convTitle }
            : c
        )
      );
    }

    setMessages((prev) => [...prev, localAssistantMsg]);
    setIsSending(false);
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, 50);
  };

  const handleCopyMessage = async (msg) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedMessageId(msg.id);
      setTimeout(() => setCopiedMessageId(null), 1800);
    } catch (_err) {
      setCopiedMessageId(null);
    }
  };

  const handleFeedback = async (msg, rating) => {
    if (connectionStatus !== "connected" || msg.id.startsWith("offline-")) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id ? { ...m, feedback: { rating } } : m
        )
      );
      return;
    }

    try {
      const saved = await apiClient.submitFeedback(apiBaseUrl, msg.id, rating);
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, feedback: saved } : m))
      );
    } catch (err) {
      setErrorState({
        message: err.message || "Could not save feedback.",
        retryQuery: null,
      });
    }
  };

  const handleSaveApiBaseUrl = (nextUrl) => {
    const saved = saveApiBaseUrl(nextUrl);
    if (saved) {
      setApiBaseUrl(saved);
      loadWorkspace(saved);
    }
  };

  const handleResetSession = () => {
    const nextSession = resetSessionId();
    setSessionId(nextSession);
    setConversations([]);
    setActiveConversationId(null);
    setMessages([]);
    setInspectedMessageId(null);
    loadWorkspace(apiBaseUrl);
  };

  const handleLogin = async ({ email, password }) => {
    const res = await apiClient.login(apiBaseUrl, { email, password });
    saveAuthToken(res.access_token);
    setCurrentUser(res.user);
    setInspectedMessageId(null);
    await loadWorkspace(apiBaseUrl);
  };

  const handleRegister = async ({ name, email, password }) => {
    const res = await apiClient.register(apiBaseUrl, { name, email, password });
    saveAuthToken(res.access_token);
    setCurrentUser(res.user);
    setInspectedMessageId(null);
    await loadWorkspace(apiBaseUrl);
  };

  const handleGoogleLogin = async (credential) => {
    const res = await apiClient.googleLogin(apiBaseUrl, credential);
    saveAuthToken(res.access_token);
    setCurrentUser(res.user);
    setInspectedMessageId(null);
    await loadWorkspace(apiBaseUrl);
  };

  const handleSignOut = () => {
    saveAuthToken(null);
    setCurrentUser(null);
    setInspectedMessageId(null);
    loadWorkspace(apiBaseUrl);
  };

  const statusMeta =
    connectionStatus === "connected"
      ? {
          dot: "bg-[#2D6A4F]",
          textClass: "text-[#2D6A4F]",
          label: "Connected",
        }
      : connectionStatus === "checking"
      ? {
          dot: "bg-[#737E78]",
          textClass: "text-[#4E5953]",
          label: "Checking backend...",
        }
      : allowOfflineFallback
      ? {
          dot: "bg-[#9A5B13]",
          textClass: "text-[#9A5B13]",
          label: "Offline fallback (135 passages)",
        }
      : {
          dot: "bg-[#B42318]",
          textClass: "text-[#B42318]",
          label: "Disconnected",
        };

  return (
    <div id="workspace-top" className="h-screen w-full flex overflow-hidden bg-white text-[#1B211E]">
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={handleSelectConversation}
        onNewChat={handleNewChat}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        onOpenSettings={() => setIsSettingsOpen(true)}
        currentUser={currentUser}
        onOpenAuth={() => setIsAuthOpen(true)}
        onSignOut={handleSignOut}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        isCreating={false}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full">
        <header className="px-4 sm:px-6 py-3 border-b border-[#DCE1DC] bg-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open conversations menu"
              aria-expanded={isMobileSidebarOpen}
              className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-lg text-[#1B211E] hover:bg-[#F4F5F2]"
            >
              <MenuIcon />
            </button>
            <h1 className="text-base font-semibold text-[#1B211E] truncate">
              Academic workspace
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="min-h-[44px] px-2.5 py-1.5 rounded-lg hover:bg-[#F4F5F2] flex items-center gap-2 text-xs sm:text-sm font-medium transition-colors"
            >
              <span className={`w-2 h-2 rounded-full shrink-0 ${statusMeta.dot}`} aria-hidden="true" />
              <span className={statusMeta.textClass}>{statusMeta.label}</span>
            </button>
          </div>
        </header>

        <div className="flex-1 flex min-h-0 overflow-hidden">
          <main className="flex-1 flex flex-col min-w-0 h-full">
            {connectionStatus === "offline" && (
              <div
                role="status"
                className="px-4 sm:px-6 py-2.5 bg-[#FEF7EC] border-b border-[#DCE1DC] flex flex-wrap items-center justify-between gap-2 text-xs text-[#9A5B13]"
              >
                <span>
                  {allowOfflineFallback
                    ? "Backend unavailable. Answers currently use a limited 135-passage offline subset and are not saved to SQLite."
                    : "Backend unavailable. Start FastAPI on port 8000 or enable offline fallback in Settings."}
                </span>
                <button
                  type="button"
                  onClick={() => loadWorkspace(apiBaseUrl)}
                  className="min-h-[36px] px-3 py-1 rounded-md border border-[#9A5B13] font-medium hover:bg-white"
                >
                  Retry connection
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
              <div className="max-w-3xl mx-auto">
                {isLoadingConversations ? (
                  <div className="py-12 text-center text-sm text-[#4E5953]" role="status">
                    Loading workspace and conversation history...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-8 sm:py-14">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1B211E]">
                      Ask a question about computer networking
                    </h2>
                    <p className="mt-2.5 text-sm sm:text-base text-[#4E5953] max-w-2xl leading-relaxed">
                      Krowten searches across 8 computer networking, wireless, cybersecurity, operating systems, and architecture textbooks, reranks retrieved passages, and returns grounded answers with page citations.
                    </p>

                    <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {SUGGESTED_QUESTIONS.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => handleSendMessage(item.prompt)}
                          className="min-h-[68px] p-4 rounded-xl bg-[#F7F8F5] hover:bg-[#E8EEE7] border border-[#DCE1DC] text-left transition-colors"
                        >
                          <div className="text-sm font-semibold text-[#1B211E]">
                            {item.label}
                          </div>
                          <div className="text-xs text-[#4E5953] mt-1 leading-snug">
                            {item.prompt}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-8">
                    {messages.map((msg) => {
                      const isUser = msg.role === "user";
                      const citations = msg.citations || [];
                      const isInspected = inspectedMessageId === msg.id;

                      if (isUser) {
                        return (
                          <div key={msg.id} className="flex justify-end">
                            <div className="max-w-[85%] sm:max-w-[75%] rounded-2xl bg-[#E8EEE7] px-4 py-3 text-sm sm:text-[15px] text-[#1B211E] leading-relaxed">
                              {msg.content}
                            </div>
                          </div>
                        );
                      }

                      return (
                        <article key={msg.id} className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-[#2D4F40]">
                              Krowten
                            </span>
                            {formatModeBadge(msg.retrieval_mode) && (
                              <span className="text-xs font-mono-tech text-[#9A5B13]">
                                {formatModeBadge(msg.retrieval_mode)}
                              </span>
                            )}
                          </div>

                          <MarkdownRenderer content={msg.content} />

                          {citations.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setInspectedMessageId(isInspected ? null : msg.id)
                              }
                              aria-expanded={isInspected}
                              className={`w-full min-h-[56px] px-4 py-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                                isInspected
                                  ? "bg-[#E8EEE7] border-[#2D4F40]"
                                  : "bg-[#F7F8F5] hover:bg-[#E8EEE7]/60 border-[#DCE1DC]"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-[#1B211E]">
                                  Sources · {citations.length} retrieved passages
                                </div>
                                <div className="text-xs text-[#4E5953] truncate mt-0.5">
                                  {summarizePrimaryBook(citations)}
                                </div>
                              </div>
                              <ChevronRightIcon className="w-4 h-4 text-[#4E5953] shrink-0" />
                            </button>
                          )}

                          <div className="flex flex-wrap items-center gap-1 pt-1">
                            <button
                              type="button"
                              onClick={() => handleCopyMessage(msg)}
                              className="min-h-[40px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#4E5953] hover:text-[#1B211E] hover:bg-[#F4F5F2] flex items-center gap-1.5"
                            >
                              {copiedMessageId === msg.id ? (
                                <>
                                  <CheckIcon className="w-3.5 h-3.5 text-[#2D6A4F]" />
                                  <span className="text-[#2D6A4F]">Copied</span>
                                </>
                              ) : (
                                <>
                                  <CopyIcon />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleFeedback(msg, "up")}
                              aria-label="Mark answer helpful"
                              aria-pressed={msg.feedback?.rating === "up"}
                              className={`min-h-[40px] min-w-[40px] px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                                msg.feedback?.rating === "up"
                                  ? "bg-[#E8EEE7] text-[#2D4F40]"
                                  : "text-[#4E5953] hover:text-[#1B211E] hover:bg-[#F4F5F2]"
                              }`}
                            >
                              <ThumbUpIcon />
                              <span>Helpful</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleFeedback(msg, "down")}
                              aria-label="Mark answer unhelpful"
                              aria-pressed={msg.feedback?.rating === "down"}
                              className={`min-h-[40px] min-w-[40px] px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1 ${
                                msg.feedback?.rating === "down"
                                  ? "bg-[#FEF3F2] text-[#B42318]"
                                  : "text-[#4E5953] hover:text-[#1B211E] hover:bg-[#F4F5F2]"
                              }`}
                            >
                              <ThumbDownIcon />
                              <span>Not helpful</span>
                            </button>
                          </div>
                        </article>
                      );
                    })}

                    {isSending && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="p-4 rounded-xl bg-[#F7F8F5] border border-[#DCE1DC] text-sm text-[#4E5953]"
                      >
                        Retrieving textbook passages, running Stage-2 reranking, and generating a grounded answer...
                      </div>
                    )}

                    {errorState && (
                      <div
                        role="alert"
                        className="p-4 rounded-xl bg-[#FEF3F2] border border-[#B42318]/40 text-sm text-[#B42318] flex flex-wrap items-center justify-between gap-3"
                      >
                        <span>{errorState.message}</span>
                        {errorState.retryQuery && (
                          <button
                            type="button"
                            onClick={() => handleSendMessage(errorState.retryQuery)}
                            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#B42318] text-white text-xs font-medium hover:bg-[#911C13]"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    )}

                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>
            </div>

            <div className="px-4 sm:px-8 pt-3 pb-4 bg-white border-t border-[#DCE1DC] shrink-0">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendMessage(input);
                }}
                className="max-w-3xl mx-auto flex items-center gap-2 rounded-xl border border-[#7B8680] bg-white px-3 py-1.5 focus-within:border-[#2D4F40]"
              >
                <label htmlFor="chat-composer" className="sr-only">
                  Ask a follow-up question
                </label>
                <input
                  id="chat-composer"
                  ref={composerRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={isSending}
                  placeholder="Ask a follow-up question..."
                  className="flex-1 min-h-[44px] bg-transparent text-sm sm:text-[15px] text-[#1B211E] placeholder-[#4E5953] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isSending || !input.trim()}
                  aria-label="Send question"
                  className="min-h-[44px] min-w-[44px] rounded-lg bg-[#2D4F40] hover:bg-[#213D31] disabled:bg-[#DCE1DC] disabled:text-[#4E5953] text-white flex items-center justify-center transition-colors shrink-0"
                >
                  <ArrowUpIcon className="w-4 h-4" />
                </button>
              </form>

              <footer className="max-w-3xl mx-auto mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4E5953]">
                <span>Krowten Academic RAG · FastAPI, SQLite, ChromaDB, and Stage-2 Reranking</span>
                <a
                  href="https://github.com/tonimurfid/chatbot_matkul_network"
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:text-[#1B211E]"
                >
                  Repository
                </a>
              </footer>
            </div>
          </main>

          <SourcesDrawer
            isOpen={Boolean(inspectedMessage)}
            onClose={() => setInspectedMessageId(null)}
            message={inspectedMessage}
          />
        </div>
      </div>

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        apiBaseUrl={apiBaseUrl}
        onSaveApiBaseUrl={handleSaveApiBaseUrl}
        connectionStatus={connectionStatus}
        healthInfo={healthInfo}
        allowOfflineFallback={allowOfflineFallback}
        onToggleOfflineFallback={setAllowOfflineFallback}
        sessionId={sessionId}
        onResetSession={handleResetSession}
        onRetryConnection={() => loadWorkspace(apiBaseUrl)}
      />

      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onLogin={handleLogin}
        onRegister={handleRegister}
        onGoogleLogin={handleGoogleLogin}
        googleConfig={googleConfig}
      />
    </div>
  );
}
