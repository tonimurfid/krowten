const SESSION_STORAGE_KEY = "krowten_session_id";
const API_BASE_STORAGE_KEY = "krowten_api_base_url";
const AUTH_TOKEN_STORAGE_KEY = "krowten_auth_token";

export function getAuthToken() {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
}

export function saveAuthToken(token) {
  if (typeof window === "undefined") return;
  if (token) {
    window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  } else {
    window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  }
}

export function getDefaultApiBaseUrl() {
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(API_BASE_STORAGE_KEY);
    if (saved) return saved.replace(/\/+$/, "");
  }
  const envBase =
    process.env.REACT_APP_API_BASE_URL ||
    (process.env.REACT_APP_API_URL || "").replace(/\/chat\/?$/, "");
  const isLocalHost =
    typeof window !== "undefined" &&
    /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
  const fallbackBase = isLocalHost ? "http://127.0.0.1:8000" : "/api";
  return (envBase || fallbackBase).replace(/\/+$/, "");
}

export function saveApiBaseUrl(url) {
  const cleaned = (url || "").trim().replace(/\/+$/, "");
  if (typeof window !== "undefined" && cleaned) {
    window.localStorage.setItem(API_BASE_STORAGE_KEY, cleaned);
  }
  return cleaned;
}

export function getOrCreateSessionId() {
  if (typeof window === "undefined") return "default-local-session";
  let existing = window.localStorage.getItem(SESSION_STORAGE_KEY);
  if (!existing) {
    const rand = Math.random().toString(36).slice(2, 10);
    existing = `krowten-${Date.now().toString(36)}-${rand}`;
    window.localStorage.setItem(SESSION_STORAGE_KEY, existing);
  }
  return existing;
}

export function resetSessionId() {
  if (typeof window === "undefined") return "default-local-session";
  const rand = Math.random().toString(36).slice(2, 10);
  const next = `krowten-${Date.now().toString(36)}-${rand}`;
  window.localStorage.setItem(SESSION_STORAGE_KEY, next);
  return next;
}

async function requestJson(baseUrl, path, options = {}, timeoutMs = 25000) {
  const sessionId = getOrCreateSessionId();
  const token = getAuthToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  try {
    const resp = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        "X-Session-Id": sessionId,
        ...authHeaders,
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (resp.status === 204) {
      return null;
    }

    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      const detail = data?.detail || `Request failed with status ${resp.status}`;
      const error = new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
      error.status = resp.status;
      throw error;
    }
    return data;
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") {
      throw new Error("Request timed out while waiting for the backend server.");
    }
    throw err;
  }
}

export const apiClient = {
  checkHealth(baseUrl) {
    return requestJson(baseUrl, "/health", { method: "GET" }, 3500);
  },
  register(baseUrl, { name, email, password }) {
    return requestJson(
      baseUrl,
      "/auth/register",
      { method: "POST", body: JSON.stringify({ name, email, password }) },
      8000
    );
  },
  login(baseUrl, { email, password }) {
    return requestJson(
      baseUrl,
      "/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }) },
      8000
    );
  },
  getMe(baseUrl) {
    return requestJson(baseUrl, "/auth/me", { method: "GET" }, 5000);
  },
  getAuthConfig(baseUrl) {
    return requestJson(baseUrl, "/auth/config", { method: "GET" }, 4000);
  },
  googleLogin(baseUrl, credential) {
    return requestJson(
      baseUrl,
      "/auth/google",
      { method: "POST", body: JSON.stringify({ credential }) },
      10000
    );
  },
  fetchCorpus(baseUrl) {
    return requestJson(baseUrl, "/corpus", { method: "GET" }, 5000);
  },
  listConversations(baseUrl) {
    return requestJson(baseUrl, "/conversations", { method: "GET" }, 6000);
  },
  createConversation(baseUrl, title = "New conversation") {
    return requestJson(
      baseUrl,
      "/conversations",
      { method: "POST", body: JSON.stringify({ title }) },
      6000
    );
  },
  getConversation(baseUrl, conversationId) {
    return requestJson(baseUrl, `/conversations/${conversationId}`, { method: "GET" }, 6000);
  },
  renameConversation(baseUrl, conversationId, title) {
    return requestJson(
      baseUrl,
      `/conversations/${conversationId}`,
      { method: "PATCH", body: JSON.stringify({ title }) },
      6000
    );
  },
  deleteConversation(baseUrl, conversationId) {
    return requestJson(baseUrl, `/conversations/${conversationId}`, { method: "DELETE" }, 6000);
  },
  sendMessage(baseUrl, conversationId, content) {
    return requestJson(
      baseUrl,
      `/conversations/${conversationId}/messages`,
      { method: "POST", body: JSON.stringify({ content }) },
      30000
    );
  },
  async sendMessageStream(baseUrl, conversationId, content, { onMeta, onToken, onDone } = {}) {
    const sessionId = getOrCreateSessionId();
    const token = getAuthToken();
    const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

    const resp = await fetch(`${baseUrl}/conversations/${conversationId}/messages/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Session-Id": sessionId,
        ...authHeaders,
      },
      body: JSON.stringify({ content }),
    });

    if (!resp.ok) {
      const data = await resp.json().catch(() => null);
      const detail = data?.detail || `Stream request failed with status ${resp.status}`;
      throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
    }

    if (!resp.body || typeof resp.body.getReader !== "function") {
      throw new Error("Streaming reader is unavailable in this browser.");
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let finalDone = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() || "";

      for (const frame of frames) {
        const line = frame
          .split("\n")
          .find((l) => l.startsWith("data:"));
        if (!line) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;

        let evt = null;
        try {
          evt = JSON.parse(jsonStr);
        } catch (_parseErr) {
          continue;
        }

        if (evt.type === "meta" && onMeta) {
          onMeta(evt);
        } else if (evt.type === "token" && onToken) {
          onToken(evt.delta || "");
        } else if (evt.type === "done") {
          finalDone = evt;
          if (onDone) onDone(evt);
        }
      }
    }

    return finalDone;
  },
  submitFeedback(baseUrl, messageId, rating, comment = null) {
    return requestJson(
      baseUrl,
      `/messages/${messageId}/feedback`,
      { method: "POST", body: JSON.stringify({ rating, comment }) },
      6000
    );
  },
};
