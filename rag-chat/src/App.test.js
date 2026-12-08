import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import App from "./App";
import { apiClient } from "./api/client";

jest.mock("./MarkdownRenderer", () => {
  return function MockMarkdownRenderer({ content }) {
    return <div data-testid="markdown-content">{content}</div>;
  };
});

jest.mock("./api/client", () => ({
  getDefaultApiBaseUrl: () => "http://127.0.0.1:8000",
  saveApiBaseUrl: (u) => u,
  getOrCreateSessionId: () => "test-session-01",
  resetSessionId: () => "test-session-02",
  getAuthToken: () => null,
  saveAuthToken: jest.fn(),
  apiClient: {
    checkHealth: jest.fn(),
    register: jest.fn(),
    login: jest.fn(),
    getMe: jest.fn(),
    getAuthConfig: jest.fn().mockResolvedValue({ google_enabled: false, google_client_id: "" }),
    googleLogin: jest.fn(),
    listConversations: jest.fn(),
    createConversation: jest.fn(),
    getConversation: jest.fn(),
    renameConversation: jest.fn(),
    deleteConversation: jest.fn(),
    sendMessage: jest.fn(),
    submitFeedback: jest.fn(),
  },
}));

const SAMPLE_CONV = {
  id: "conv-1",
  title: "TCP handshake",
  message_count: 2,
  created_at: "2026-12-08T01:00:00Z",
  updated_at: "2026-12-08T01:00:00Z",
};

const SAMPLE_MESSAGES = [
  {
    id: "msg-u1",
    conversation_id: "conv-1",
    role: "user",
    content: "How does TCP establish a connection?",
    created_at: "2026-12-08T01:00:00Z",
  },
  {
    id: "msg-a1",
    conversation_id: "conv-1",
    role: "assistant",
    content: "TCP establishes a reliable connection through SYN, SYN-ACK, and ACK.",
    retrieval_mode: "full_rag",
    citations: [
      {
        chunk_id: "data/Kurose.pdf:256:1",
        book_title: "Computer Networking: A Top-Down Approach (8th Ed.)",
        authors: "James F. Kurose & Keith W. Ross",
        page: 256,
        excerpt: "The client sends a SYN segment...",
        vector_score: 0.85,
        rerank_score: 0.94,
        initial_rank: 3,
        final_rank: 1,
        rank_delta: 2,
      },
    ],
    telemetry: { k_retrieved: 15, top_n: 1, rerank_ms: 1.8, total_ms: 420 },
    created_at: "2026-12-08T01:00:01Z",
  },
];

beforeEach(() => {
  jest.clearAllMocks();
  window.HTMLElement.prototype.scrollIntoView = jest.fn();
  apiClient.checkHealth.mockResolvedValue({ status: "ok", full_rag_ready: true });
  apiClient.listConversations.mockResolvedValue([SAMPLE_CONV]);
  apiClient.getConversation.mockResolvedValue({ ...SAMPLE_CONV, messages: SAMPLE_MESSAGES });
});

test("loads conversation history, displays messages, and opens Sources drawer", async () => {
  render(<App />);

  expect(await screen.findByText("Connected")).toBeInTheDocument();
  expect(await screen.findByText("TCP handshake")).toBeInTheDocument();
  expect(screen.getByText(/SYN, SYN-ACK, and ACK/i)).toBeInTheDocument();

  const sourcesBtn = screen.getByRole("button", { name: /Sources · 1 retrieved passages/i });
  fireEvent.click(sourcesBtn);

  expect(await screen.findByText(/Retrieved sources \(1\)/i)).toBeInTheDocument();
  expect(screen.getByText(/The client sends a SYN segment/i)).toBeInTheDocument();
});

test("does not create empty spam chats on repeated New chat clicks and creates on first message", async () => {
  const newConv = { id: "conv-2", title: "New conversation", message_count: 0 };
  apiClient.createConversation.mockResolvedValue(newConv);
  apiClient.sendMessage.mockResolvedValue({
    conversation: { id: "conv-2", title: "Explain OSPF", message_count: 2 },
    user_message: { id: "u2", role: "user", content: "Explain OSPF" },
    assistant_message: {
      id: "a2",
      role: "assistant",
      content: "OSPF is an intra-AS link-state routing protocol.",
      retrieval_mode: "full_rag",
      citations: [],
    },
  });

  render(<App />);
  await screen.findByText("Connected");

  // Clicking New chat multiple times must NOT spam POST /conversations
  const newChatBtn = screen.getByRole("button", { name: /New chat/i });
  fireEvent.click(newChatBtn);
  fireEvent.click(newChatBtn);
  expect(apiClient.createConversation).not.toHaveBeenCalled();

  const input = screen.getByLabelText(/Ask a follow-up question/i);
  fireEvent.change(input, { target: { value: "Explain OSPF" } });
  fireEvent.submit(input.closest("form"));

  await waitFor(() => expect(apiClient.createConversation).toHaveBeenCalledTimes(1));
  expect(await screen.findByText(/OSPF is an intra-AS link-state routing protocol/i)).toBeInTheDocument();
});

test("renames and deletes a conversation with confirmation", async () => {
  apiClient.renameConversation.mockResolvedValue({ ...SAMPLE_CONV, title: "TCP 3-Way" });
  apiClient.deleteConversation.mockResolvedValue(null);

  render(<App />);
  await screen.findByText("TCP handshake");

  fireEvent.click(screen.getByRole("button", { name: /Rename TCP handshake/i }));
  const renameInput = screen.getByLabelText(/Rename conversation/i);
  fireEvent.change(renameInput, { target: { value: "TCP 3-Way" } });
  fireEvent.submit(renameInput.closest("form"));

  expect(await screen.findByText("TCP 3-Way")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /Delete TCP 3-Way/i }));
  fireEvent.click(screen.getByRole("button", { name: /^Delete$/i }));

  await waitFor(() => expect(apiClient.deleteConversation).toHaveBeenCalledWith("http://127.0.0.1:8000", "conv-1"));
});

test("shows explicit offline banner and retry button when backend is unreachable", async () => {
  apiClient.checkHealth.mockRejectedValue(new Error("Network error"));

  render(<App />);
  expect(await screen.findByText(/Backend unavailable/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Retry connection/i })).toBeInTheDocument();
});

test("opens Sign in / Register modal and signs in with Gmail", async () => {
  apiClient.login.mockResolvedValue({
    access_token: "fake-jwt-token",
    token_type: "bearer",
    user: { id: "u-1", name: "Fatoni", email: "fatoni@gmail.com" },
  });

  render(<App />);
  await screen.findByText("Connected");

  fireEvent.click(screen.getByRole("button", { name: /Sign in \/ Register/i }));
  expect(await screen.findByText(/Sign in to krowten\./i)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText(/Email address/i), {
    target: { value: "fatoni@gmail.com" },
  });
  fireEvent.change(screen.getByLabelText(/^Password$/i), {
    target: { value: "securepassword123" },
  });
  fireEvent.click(screen.getByRole("button", { name: /Sign in with Email/i }));

  await waitFor(() =>
    expect(apiClient.login).toHaveBeenCalledWith("http://127.0.0.1:8000", {
      email: "fatoni@gmail.com",
      password: "securepassword123",
    })
  );
});
