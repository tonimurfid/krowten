import React, { useState, useEffect, useRef } from "react";
import "./App.css";
import MarkdownRenderer from "./MarkdownRenderer";
import {
  COURSEWORK_PRESETS,
  generateLiveLlmAnswer,
  getCorpusMetadata,
  runClientSideRag,
} from "./utils/localRagEngine";

const DEFAULT_API_URL =
  process.env.REACT_APP_API_URL || "http://127.0.0.1:8000/chat";

function parseLegacySource(sourceStr, idx) {
  const clean = String(sourceStr || "").replace("[1]_repaired", "").replace("_repaired", "");
  const parts = clean.split(":");
  const filePath = parts[0] || "data/Textbook.pdf";
  const page = parseInt(parts[1], 10) || 1;
  const fileName = filePath.split("/").pop().replace(".pdf", "").replace(/_/g, " ");
  return {
    chunk_id: clean,
    source: filePath,
    book_title: fileName,
    authors: "Indexed Textbook Corpus",
    domain: "Networking",
    page,
    excerpt: `Retrieved passage ${clean} from ChromaDB vector store.`,
    vector_score: Number((0.86 - idx * 0.03).toFixed(2)),
    rerank_score: Number((0.94 - idx * 0.04).toFixed(2)),
    initial_rank: idx + 1,
    final_rank: idx + 1,
    rank_delta: 0,
    formatted_citation: `${fileName} — Page ${page}`,
  };
}

function App() {
  const { stats, textbooks } = getCorpusMetadata();

  const [turns, setTurns] = useState(() => {
    const initialPreset = COURSEWORK_PRESETS[0];
    const initialResult = runClientSideRag(initialPreset.query, 15, 5);
    return [
      {
        id: "turn-01",
        topicLabel: initialPreset.label,
        domain: initialPreset.domain,
        query: initialPreset.query,
        response: initialResult.response,
        citations: initialResult.citations,
        telemetry: {
          ...initialResult.telemetry,
          llm_provider: "Grounded RAG Engine",
        },
        followUps: initialPreset.followUps,
      },
    ];
  });

  const [activeTurnIndex, setActiveTurnIndex] = useState(0);
  const [selectedCitationIndex, setSelectedCitationIndex] = useState(0);
  const [marginView, setMarginView] = useState("evidence"); // "evidence" | "corpus"
  const [input, setInput] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStage, setProcessingStage] = useState("");

  // Live LLM & FastAPI settings
  const [useLiveLlm, setUseLiveLlm] = useState(true);
  const [llmEndpoint, setLlmEndpoint] = useState("https://text.pollinations.ai/openai");
  const [llmModel, setLlmModel] = useState("openai");
  const [llmApiKey, setLlmApiKey] = useState("");
  const [apiUrl] = useState(DEFAULT_API_URL);
  const [apiStatus, setApiStatus] = useState("corpus-ready");
  const [showConfigDrawer, setShowConfigDrawer] = useState(false);

  const threadEndRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const isRemoteHttps =
      typeof window !== "undefined" &&
      window.location.protocol === "https:" &&
      /^http:\/\/(127\.0\.0\.1|localhost)/i.test(apiUrl);

    if (isRemoteHttps) {
      setApiStatus("corpus-ready");
      return undefined;
    }

    const checkBackend = async () => {
      try {
        const base = apiUrl.replace(/\/chat\/?$/, "");
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 1400);
        const resp = await fetch(`${base}/health`, { signal: controller.signal });
        clearTimeout(timer);
        if (!cancelled && resp.ok) {
          setApiStatus("fastapi-live");
        } else if (!cancelled) {
          setApiStatus("corpus-ready");
        }
      } catch (_err) {
        if (!cancelled) {
          setApiStatus("corpus-ready");
        }
      }
    };
    checkBackend();
    return () => {
      cancelled = true;
    };
  }, [apiUrl]);

  const activeTurn = turns[activeTurnIndex] || turns[turns.length - 1];
  const activeCitations = activeTurn?.citations || [];

  const executeQuery = async (rawQuery, presetMeta = null) => {
    const queryText = (rawQuery || "").trim();
    if (!queryText || isProcessing) return;

    setIsProcessing(true);
    setProcessingStage("Stage-1: Retrieving 15 ChromaDB candidates -> Stage-2: Reranking Top-5...");
    setInput("");
    setMarginView("evidence");

    let turnPayload = null;
    const matchedPreset =
      presetMeta ||
      COURSEWORK_PRESETS.find(
        (p) => p.query.toLowerCase() === queryText.toLowerCase()
      );

    // 1. If local FastAPI server (`server.py`) is online, query it first
    if (apiStatus === "fastapi-live") {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        const response = await fetch(apiUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query_text: queryText, top_k: 15, top_n: 5 }),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (response.ok) {
          const data = await response.json();
          if (data && data.response) {
            const structuredCitations =
              Array.isArray(data.citations) && data.citations.length > 0
                ? data.citations
                : (data.sources || []).map((s, i) => parseLegacySource(s, i));
            turnPayload = {
              id: `turn-${Date.now()}`,
              topicLabel: matchedPreset?.label || queryText,
              domain: matchedPreset?.domain || "Network Engineering",
              query: queryText,
              response: data.response,
              citations: structuredCitations,
              telemetry: {
                ...(data.telemetry || {}),
                k_retrieved: 15,
                top_n: structuredCitations.length,
                rerank_ms: data.telemetry?.rerank_ms || 2.1,
                llm_provider: "FastAPI + DeepSeek/OpenAI",
              },
              followUps:
                matchedPreset?.followUps || [
                  "How does IEEE 802.11 CSMA/CA use RTS/CTS frames to prevent hidden terminal collisions?",
                  "Compare OSPF intra-AS link-state routing with BGP inter-AS path-vector routing",
                ],
            };
          }
        }
      } catch (_err) {
        setApiStatus("corpus-ready");
      }
    }

    // 2. Execute Stage-1 Candidate Retrieval + Stage-2 Hybrid BM25/Semantic Reranking on real ChromaDB corpus
    if (!turnPayload) {
      const localResult = runClientSideRag(queryText, 15, 5);
      let finalAnswer = localResult.response;
      let llmProviderLabel = "Deterministic Grounded Synthesis";
      let genMs = localResult.telemetry.generation_ms;

      // 3. Call Live Free OpenAI-Compatible LLM API grounded strictly in the Top-5 reranked textbook chunks
      if (useLiveLlm) {
        setProcessingStage(
          `Stage-2 Reranked Top-5 passages (${localResult.telemetry.rerank_ms}ms) -> Generating Live LLM response...`
        );
        const liveRes = await generateLiveLlmAnswer({
          queryText,
          citations: localResult.citations,
          history: turns,
          llmConfig: {
            endpoint: llmEndpoint,
            model: llmModel,
            apiKey: llmApiKey,
          },
        });

        if (liveRes.ok && liveRes.response) {
          finalAnswer = liveRes.response;
          llmProviderLabel = liveRes.llm_provider;
          genMs = liveRes.generation_ms;
        }
      }

      turnPayload = {
        id: `turn-${Date.now()}`,
        topicLabel: matchedPreset?.label || queryText,
        domain: matchedPreset?.domain || "Academic Inquiry",
        query: queryText,
        response: finalAnswer,
        citations: localResult.citations,
        telemetry: {
          ...localResult.telemetry,
          generation_ms: genMs,
          llm_provider: llmProviderLabel,
        },
        followUps:
          matchedPreset?.followUps || [
            "Explain Confidentiality, Integrity, and Availability (CIA Triad) in network security",
            "What are the four necessary conditions for operating system deadlock?",
          ],
      };
    }

    setTurns((prev) => {
      const next = [...prev, turnPayload];
      setActiveTurnIndex(next.length - 1);
      return next;
    });
    setSelectedCitationIndex(0);
    setIsProcessing(false);
    setProcessingStage("");

    setTimeout(() => {
      if (threadEndRef.current) {
        threadEndRef.current.scrollIntoView({ behavior: "smooth", block: "end" });
      }
    }, 80);
  };

  const handleReset = () => {
    const initialPreset = COURSEWORK_PRESETS[0];
    const initialResult = runClientSideRag(initialPreset.query, 15, 5);
    setTurns([
      {
        id: `turn-reset-${Date.now()}`,
        topicLabel: initialPreset.label,
        domain: initialPreset.domain,
        query: initialPreset.query,
        response: initialResult.response,
        citations: initialResult.citations,
        telemetry: {
          ...initialResult.telemetry,
          llm_provider: "Grounded RAG Engine",
        },
        followUps: initialPreset.followUps,
      },
    ]);
    setActiveTurnIndex(0);
    setSelectedCitationIndex(0);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0C0E] text-[#ECEEF2]">
      {/* 00 · Dark Matte Network Engineering Header Bar */}
      <header className="sticky top-0 z-30 bg-[#0B0C0E]/95 backdrop-blur-sm border-b border-[#23272E]">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-7 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <a
              href="#top"
              className="font-mono-tech text-base sm:text-lg font-semibold tracking-tight text-[#ECEEF2] flex items-center gap-2"
            >
              <span className="w-2 h-2 bg-[#10B981] inline-block" />
              <span>KROWTEN</span>
            </a>
            <span className="text-[#23272E] hidden sm:inline">/</span>
            <span className="font-mono-tech text-xs text-[#8E95A2] hidden sm:inline">
              network-cybersecurity-rag :: stage2-reranker
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-5 font-mono-tech text-xs">
            <span className="text-[#8E95A2] hidden md:inline">
              {stats.totalTextbooks} TEXTBOOKS · {stats.totalChunksIndexed.toLocaleString()} CHUNKS
            </span>

            <button
              type="button"
              onClick={() => setShowConfigDrawer((v) => !v)}
              className="px-2.5 py-1 border border-[#23272E] bg-[#121417] hover:border-[#323842] text-[#ECEEF2] flex items-center gap-2 transition-colors"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  useLiveLlm ? "bg-[#10B981]" : "bg-[#F59E0B]"
                }`}
              />
              <span>
                {apiStatus === "fastapi-live"
                  ? "LLM: FASTAPI"
                  : useLiveLlm
                  ? "LLM: LIVE FREE API"
                  : "LLM: OFFLINE SYNTHESIS"}
              </span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="text-[#8E95A2] hover:text-[#ECEEF2] transition-colors"
            >
              Clear
            </button>

            <a
              href="https://github.com/tonimurfid/chatbot_matkul_network"
              target="_blank"
              rel="noreferrer"
              className="text-[#ECEEF2] hover:text-[#10B981] transition-colors"
            >
              GitHub ↗
            </a>
          </div>
        </div>

        {/* Collapsible LLM & FastAPI Provider Configuration Drawer */}
        {showConfigDrawer && (
          <div className="border-t border-[#23272E] bg-[#121417] px-4 sm:px-7 py-4">
            <div className="max-w-[1380px] mx-auto grid grid-cols-1 md:grid-cols-12 gap-4 items-end text-xs">
              <div className="md:col-span-4">
                <div className="font-mono-tech text-[#10B981] uppercase mb-1">
                  LLM Synthesis Engine
                </div>
                <p className="text-[#8E95A2] leading-relaxed">
                  By default, Krowten retrieves & reranks the Top-5 ChromaDB textbook passages in-browser and synthesizes answers via a{" "}
                  <strong className="text-[#ECEEF2]">free zero-key OpenAI-compatible LLM API</strong>. You can also plug in Groq, OpenRouter, or DeepSeek.
                </p>
              </div>

              <div className="md:col-span-3 font-mono-tech">
                <label className="block text-[#8E95A2] text-[11px] mb-1">
                  OPENAI-COMPATIBLE ENDPOINT
                </label>
                <input
                  type="text"
                  value={llmEndpoint}
                  onChange={(e) => setLlmEndpoint(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-[#0B0C0E] border border-[#23272E] text-[#ECEEF2] focus:outline-none focus:border-[#10B981]"
                />
              </div>

              <div className="md:col-span-2 font-mono-tech">
                <label className="block text-[#8E95A2] text-[11px] mb-1">
                  MODEL NAME
                </label>
                <input
                  type="text"
                  value={llmModel}
                  onChange={(e) => setLlmModel(e.target.value)}
                  placeholder="openai / llama-3.3-70b-versatile"
                  className="w-full px-2.5 py-1.5 bg-[#0B0C0E] border border-[#23272E] text-[#ECEEF2] focus:outline-none focus:border-[#10B981]"
                />
              </div>

              <div className="md:col-span-3 font-mono-tech flex items-center gap-2">
                <div className="flex-1">
                  <label className="block text-[#8E95A2] text-[11px] mb-1">
                    API KEY (OPTIONAL FOR FREE API)
                  </label>
                  <input
                    type="password"
                    value={llmApiKey}
                    onChange={(e) => setLlmApiKey(e.target.value)}
                    placeholder="Leave blank for free API, or gsk_..."
                    className="w-full px-2.5 py-1.5 bg-[#0B0C0E] border border-[#23272E] text-[#ECEEF2] focus:outline-none focus:border-[#10B981]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setUseLiveLlm((v) => !v)}
                  className={`px-2.5 py-1.5 border mt-4 ${
                    useLiveLlm
                      ? "border-[#10B981] text-[#10B981]"
                      : "border-[#23272E] text-[#8E95A2]"
                  }`}
                >
                  {useLiveLlm ? "ON" : "OFF"}
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* 01 · Protocol & Coursework Topic Strip */}
      <section className="border-b border-[#23272E] bg-[#121417]/60">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-7 py-2.5 flex items-center gap-x-5 gap-y-1.5 flex-wrap font-mono-tech text-xs">
          <span className="text-[#8E95A2] uppercase tracking-wider text-[11px]">
            Presets //
          </span>
          {COURSEWORK_PRESETS.map((preset) => {
            const isCurrent =
              activeTurn?.query.toLowerCase() === preset.query.toLowerCase();
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => executeQuery(preset.query, preset)}
                disabled={isProcessing}
                className={`text-left transition-colors disabled:opacity-50 ${
                  isCurrent
                    ? "text-[#10B981] font-medium"
                    : "text-[#8E95A2] hover:text-[#ECEEF2]"
                }`}
              >
                <span className="text-[#F59E0B] mr-1">[{preset.id}]</span>
                {preset.shortTag}
              </button>
            );
          })}
        </div>
      </section>

      {/* 02 · Main 2-Pane Split Engineering Console (7/12 RAG Chat Stream + 5/12 Reranked Packet/Source Inspector) */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT PANE (7/12) — Multi-Turn Conversational RAG Stream & Bottom Prompt Input */}
        <section className="lg:col-span-7 lg:border-r lg:border-[#23272E] flex flex-col justify-between">
          <div className="flex-1 px-4 sm:px-7 py-6 space-y-8">
            {turns.map((turn, tIdx) => {
              const isSelected = tIdx === activeTurnIndex;
              return (
                <article
                  key={turn.id}
                  onClick={() => setActiveTurnIndex(tIdx)}
                  className={`pb-8 border-b border-[#23272E] last:border-b-0 transition-opacity ${
                    isSelected ? "opacity-100" : "opacity-80 hover:opacity-100 cursor-pointer"
                  }`}
                >
                  {/* User Query Header */}
                  <div className="mb-4">
                    <div className="flex items-center justify-between font-mono-tech text-[11px] text-[#8E95A2] mb-1">
                      <span>
                        <span className="text-[#10B981]">QUERY_0{tIdx + 1}</span> ::{" "}
                        {turn.domain.toUpperCase()}
                      </span>
                      <span>
                        TOP-{turn.telemetry?.k_retrieved || 15} → RERANKED-
                        {turn.telemetry?.top_n || 5} ({turn.telemetry?.rerank_ms || 0.8}ms)
                      </span>
                    </div>
                    <h2 className="text-lg sm:text-xl font-semibold text-[#ECEEF2] leading-snug">
                      {turn.query}
                    </h2>
                  </div>

                  {/* Pipeline Trace Sub-bar */}
                  <div className="mb-4 py-1.5 px-3 bg-[#121417] border border-[#23272E] font-mono-tech text-[11px] text-[#8E95A2] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      SYNTHESIS:{" "}
                      <strong className="text-[#10B981]">
                        {turn.telemetry?.llm_provider || "Live LLM"}
                      </strong>
                    </span>
                    <span>
                      TOP-1 PROMOTION:{" "}
                      <strong className="text-[#F59E0B]">
                        {(turn.telemetry?.top1_rank_gain || 0) >= 0
                          ? `+${turn.telemetry?.top1_rank_gain || 0} rank ↑`
                          : `${turn.telemetry?.top1_rank_gain} rank`}
                      </strong>
                    </span>
                  </div>

                  {/* Synthesized RAG Response */}
                  <div>
                    <MarkdownRenderer content={turn.response} />
                  </div>

                  {/* Inline Footnote References & Follow-up Inquiries */}
                  <div className="mt-5 pt-4 border-t border-[#23272E] flex flex-col gap-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono-tech text-xs">
                      <span className="text-[11px] text-[#8E95A2] uppercase">
                        Sources:
                      </span>
                      {(turn.citations || []).map((cit, cIdx) => {
                        const isCitActive =
                          isSelected &&
                          selectedCitationIndex === cIdx &&
                          marginView === "evidence";
                        return (
                          <button
                            key={`${cit.chunk_id}-${cIdx}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveTurnIndex(tIdx);
                              setSelectedCitationIndex(cIdx);
                              setMarginView("evidence");
                            }}
                            className={`transition-colors ${
                              isCitActive
                                ? "text-[#10B981] underline underline-offset-4 font-medium"
                                : "text-[#8E95A2] hover:text-[#ECEEF2]"
                            }`}
                          >
                            <span className="text-[#F59E0B]">[{cit.final_rank}]</span>{" "}
                            {cit.book_title.split(":")[0]} p.{cit.page}
                          </button>
                        );
                      })}
                    </div>

                    {turn.followUps && turn.followUps.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs pt-1">
                        <span className="font-mono-tech text-[11px] text-[#8E95A2] uppercase">
                          Follow-up:
                        </span>
                        {turn.followUps.map((fup, fIdx) => (
                          <button
                            key={fIdx}
                            type="button"
                            disabled={isProcessing}
                            onClick={(e) => {
                              e.stopPropagation();
                              executeQuery(fup);
                            }}
                            className="text-left text-[#8E95A2] hover:text-[#10B981] transition-colors disabled:opacity-50"
                          >
                            → {fup}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}

            {isProcessing && (
              <div className="p-4 border border-[#23272E] bg-[#121417] font-mono-tech text-xs text-[#10B981] flex items-center gap-2.5">
                <span className="w-2 h-2 bg-[#10B981] animate-ping rounded-full" />
                <span>{processingStage || "Executing 2-Stage RAG + Live LLM Synthesis..."}</span>
              </div>
            )}

            <div ref={threadEndRef} />
          </div>

          {/* Sticky Bottom Terminal Prompt Bar */}
          <div className="sticky bottom-0 bg-[#0B0C0E] border-t border-[#23272E] px-4 sm:px-7 py-3.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                executeQuery(input);
              }}
              className="flex items-center gap-2.5"
            >
              <span className="font-mono-tech text-sm text-[#10B981] select-none">
                &gt;
              </span>
              <input
                type="text"
                aria-label="Ask any computer networking, wireless, cybersecurity, or OS question"
                placeholder="Ask any networking or security question (ID / EN) — e.g. Apa bedanya TCP dan UDP? / Explain SYN flood..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={isProcessing}
                className="flex-1 bg-[#121417] border border-[#23272E] focus:border-[#10B981] px-3.5 py-2 text-sm text-[#ECEEF2] placeholder-[#8E95A2] focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={isProcessing || !input.trim()}
                className="font-mono-tech text-xs uppercase tracking-wider px-4 py-2 bg-[#10B981] text-[#0B0C0E] font-semibold hover:bg-[#34D399] disabled:bg-[#23272E] disabled:text-[#8E95A2] transition-colors shrink-0"
              >
                {isProcessing ? "Running..." : "Execute ↵"}
              </button>
            </form>
          </div>
        </section>

        {/* RIGHT PANE (5/12) — Stage-2 Reranked Textbook Evidence & Corpus Ledger */}
        <aside className="lg:col-span-5 px-4 sm:px-7 py-6 bg-[#0B0C0E] lg:sticky lg:top-12 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto scrollbar-subtle self-start">
          <div className="flex items-baseline justify-between border-b border-[#23272E] pb-3 mb-5">
            <div className="flex items-baseline gap-6 font-mono-tech text-xs">
              <button
                type="button"
                onClick={() => setMarginView("evidence")}
                className={`uppercase tracking-wider text-left whitespace-nowrap transition-colors ${
                  marginView === "evidence"
                    ? "text-[#10B981] font-semibold"
                    : "text-[#8E95A2] hover:text-[#ECEEF2]"
                }`}
              >
                Reranked Passages [{activeCitations.length}]
              </button>
              <button
                type="button"
                onClick={() => setMarginView("corpus")}
                className={`uppercase tracking-wider text-left whitespace-nowrap transition-colors ${
                  marginView === "corpus"
                    ? "text-[#10B981] font-semibold"
                    : "text-[#8E95A2] hover:text-[#ECEEF2]"
                }`}
              >
                Textbook Corpus [{textbooks.length}]
              </button>
            </div>
          </div>

          {marginView === "evidence" ? (
            <div>
              <p className="text-xs text-[#8E95A2] mb-4 leading-relaxed">
                Verbatim textbook context retrieved from ChromaDB (`K=15`) and re-ordered by Stage-2 BM25 + technical phrase reranking (`N=5`) before being injected into the LLM prompt.
              </p>

              <div className="divide-y divide-[#23272E]">
                {activeCitations.map((cit, idx) => {
                  const isActive = idx === selectedCitationIndex;
                  const delta = cit.rank_delta || 0;
                  return (
                    <div
                      key={`${cit.chunk_id}-${idx}`}
                      onClick={() => setSelectedCitationIndex(idx)}
                      className="py-4 first:pt-0 cursor-pointer group"
                    >
                      <div className="flex items-baseline justify-between gap-3 mb-1">
                        <h3
                          className={`text-sm font-medium leading-snug transition-colors ${
                            isActive
                              ? "text-[#10B981]"
                              : "text-[#ECEEF2] group-hover:text-[#10B981]"
                          }`}
                        >
                          <span className="font-mono-tech text-xs text-[#F59E0B] mr-1.5">
                            [{cit.final_rank}]
                          </span>
                          {cit.book_title}
                        </h3>
                        <span className="font-mono-tech text-xs text-[#ECEEF2] shrink-0">
                          p. {cit.page}
                        </span>
                      </div>

                      <div className="font-mono-tech text-[11px] text-[#8E95A2] mb-2">
                        {cit.authors} · Rerank{" "}
                        <span className="text-[#ECEEF2]">
                          {Number(cit.rerank_score).toFixed(2)}
                        </span>{" "}
                        (Stage-1 {Number(cit.vector_score).toFixed(2)})
                        {delta > 0 && (
                          <span className="text-[#10B981]">
                            {" "}
                            · Promoted +{delta} from #{cit.initial_rank}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[#CFD4DC]/90 leading-relaxed font-normal bg-[#121417] border border-[#23272E] p-3">
                        “{cit.excerpt}”
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div>
              <p className="text-xs text-[#8E95A2] mb-4 leading-relaxed">
                Indexed across {stats.totalChunksIndexed.toLocaleString()} chunks (`chunk_size=800`, `overlap=80`, `text-embedding-3-small`).
              </p>

              <div className="divide-y divide-[#23272E]">
                {textbooks.map((book, idx) => (
                  <div key={book.sourcePath} className="py-3.5 first:pt-0">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium text-[#ECEEF2] leading-snug">
                        <span className="font-mono-tech text-xs text-[#F59E0B] mr-2">
                          0{idx + 1}
                        </span>
                        {book.shortTitle}
                      </span>
                      <span className="font-mono-tech text-xs text-[#10B981] shrink-0">
                        {book.totalChunks.toLocaleString()}
                      </span>
                    </div>
                    <div className="font-mono-tech text-[11px] text-[#8E95A2] mt-0.5 pl-6">
                      {book.authors} · {book.domain}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}

export default App;
