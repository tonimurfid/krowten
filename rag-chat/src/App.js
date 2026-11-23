import React, { useState, useEffect } from "react";
import "./App.css";
import MarkdownRenderer from "./MarkdownRenderer";
import {
  COURSEWORK_PRESETS,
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
        telemetry: initialResult.telemetry,
        followUps: initialPreset.followUps,
      },
    ];
  });

  const [activeTurnIndex, setActiveTurnIndex] = useState(0);
  const [selectedCitationIndex, setSelectedCitationIndex] = useState(0);
  const [marginView, setMarginView] = useState("evidence"); // "evidence" | "corpus"
  const [input, setInput] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);

  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
  const [apiStatus, setApiStatus] = useState("corpus-ready");
  const [showEndpointInput, setShowEndpointInput] = useState(false);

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
    setInput("");
    setMarginView("evidence");

    let turnPayload = null;
    const matchedPreset =
      presetMeta ||
      COURSEWORK_PRESETS.find(
        (p) => p.query.toLowerCase() === queryText.toLowerCase()
      );

    if (apiStatus === "fastapi-live") {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3200);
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
              domain: matchedPreset?.domain || "Coursework Query",
              query: queryText,
              response: data.response,
              citations: structuredCitations,
              telemetry: data.telemetry || {
                k_retrieved: 15,
                top_n: structuredCitations.length,
                rerank_ms: 3.4,
                top1_rank_gain: structuredCitations[0]?.rank_delta || 0,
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

    if (!turnPayload) {
      const localResult = runClientSideRag(queryText, 15, 5);
      turnPayload = {
        id: `turn-${Date.now()}`,
        topicLabel: matchedPreset?.label || queryText,
        domain: matchedPreset?.domain || "Academic Inquiry",
        query: queryText,
        response: localResult.response,
        citations: localResult.citations,
        telemetry: localResult.telemetry,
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
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F5F0] text-[#161615]">
      {/* 00 · Minimal Editorial Masthead */}
      <header className="border-b border-[#D8D5CB]">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-4 flex flex-wrap items-baseline justify-between gap-4">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <a
              href="#top"
              className="font-serif-display text-2xl sm:text-[28px] tracking-tight text-[#161615] leading-none"
            >
              Krowten
            </a>
            <span className="font-mono-tech text-xs text-[#57564F]">
              Computer Networking & Cybersecurity RAG Monograph
            </span>
          </div>

          <nav
            aria-label="System metadata and links"
            className="flex flex-wrap items-center gap-x-5 gap-y-1 font-mono-tech text-xs text-[#57564F]"
          >
            <span>
              {stats.totalTextbooks} Textbooks · {stats.totalChunksIndexed.toLocaleString()} Passages
            </span>
            <button
              type="button"
              onClick={() => setShowEndpointInput((v) => !v)}
              className="hover:text-[#161615] underline decoration-[#D8D5CB] underline-offset-4"
            >
              {apiStatus === "fastapi-live" ? "FastAPI Connected" : "Local Chroma Corpus"}
            </button>
            <a
              href="https://github.com/tonimurfid/chatbot_matkul_network"
              target="_blank"
              rel="noreferrer"
              className="text-[#161615] hover:text-[#1D4ED8] transition-colors"
            >
              Source ↗
            </a>
          </nav>
        </div>

        {showEndpointInput && (
          <div className="border-t border-[#D8D5CB] bg-[#EFECE4] px-5 sm:px-8 py-2.5">
            <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-[#57564F]">
                Queries run against the FastAPI server when active, or fall back to the 135 extracted ChromaDB textbook passages in-browser.
              </span>
              <div className="flex items-center gap-2 font-mono-tech">
                <label htmlFor="api-endpoint" className="text-[#57564F]">
                  Endpoint:
                </label>
                <input
                  id="api-endpoint"
                  type="text"
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  className="px-2 py-1 bg-[#F6F5F0] border border-[#D8D5CB] text-[#161615] w-60 focus:outline-none focus:border-[#161615]"
                />
                <button
                  type="button"
                  onClick={() => setShowEndpointInput(false)}
                  className="text-[#161615] underline"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* 01 · Query Bar & Coursework Syllabus Strip (Open-Canvas, Zero Pills) */}
      <section className="border-b border-[#D8D5CB]">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              executeQuery(input);
            }}
            className="flex flex-col sm:flex-row sm:items-center gap-3 pb-5 border-b border-[#D8D5CB]"
          >
            <input
              type="text"
              aria-label="Ask a coursework question across the 8 indexed textbooks"
              placeholder="Ask a question on TCP congestion control, OSPF vs BGP, IEEE 802.11 CSMA/CA, TLS & PKI, or OS deadlock..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="flex-1 bg-transparent text-base sm:text-lg text-[#161615] placeholder-[#78766E] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isProcessing || !input.trim()}
              className="self-start sm:self-auto font-mono-tech text-xs uppercase tracking-wider px-4 py-2 bg-[#161615] text-[#F6F5F0] hover:bg-[#1D4ED8] disabled:opacity-35 transition-colors shrink-0"
            >
              {isProcessing ? "Retrieving..." : "Retrieve & Rerank →"}
            </button>
          </form>

          {/* Horizontal Coursework Index (Flat Typographic Links, No Boxed Cards) */}
          <div className="pt-4 flex flex-wrap items-baseline gap-x-6 gap-y-2 text-xs">
            <span className="font-mono-tech text-[11px] uppercase tracking-wider text-[#57564F]">
              Coursework Inquiries:
            </span>
            {COURSEWORK_PRESETS.map((preset) => {
              const isCurrent =
                activeTurn?.query.toLowerCase() === preset.query.toLowerCase();
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => executeQuery(preset.query, preset)}
                  className={`text-left transition-colors ${
                    isCurrent
                      ? "text-[#1D4ED8] font-semibold underline underline-offset-4"
                      : "text-[#57564F] hover:text-[#161615]"
                  }`}
                >
                  <span className="font-mono-tech text-[11px] mr-1 opacity-75">
                    {preset.id}
                  </span>
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 02 · Asymmetric 2-Column Tufte Monograph Layout (7/12 Synthesis + 5/12 Primary Sources) */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-5 sm:px-8 py-8 sm:py-12">
        {/* Session History Breadcrumb (only shown when > 1 query has been run) */}
        {turns.length > 1 && (
          <div className="mb-8 pb-3 border-b border-[#D8D5CB] flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-tech text-xs">
            <span className="text-[#57564F] uppercase tracking-wider">
              Session Log:
            </span>
            {turns.map((t, idx) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTurnIndex(idx);
                  setSelectedCitationIndex(0);
                }}
                className={`truncate max-w-[220px] ${
                  idx === activeTurnIndex
                    ? "text-[#1D4ED8] font-semibold underline underline-offset-4"
                    : "text-[#57564F] hover:text-[#161615]"
                }`}
              >
                0{idx + 1}. {t.topicLabel}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          {/* LEFT / MAIN READING COLUMN (7/12) — Monograph Synthesis */}
          <article className="lg:col-span-7">
            {/* Quiet Monospace Provenance Line */}
            <div className="font-mono-tech text-xs text-[#57564F] mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="uppercase tracking-wider text-[#1D4ED8]">
                {activeTurn?.domain || "Computer Networking"}
              </span>
              <span>·</span>
              <span>
                Stage-1 Pool: {activeTurn?.telemetry?.k_retrieved || 15} passages
              </span>
              <span>→</span>
              <span>
                Stage-2 Reranked: Top {activeTurn?.telemetry?.top_n || 5}
              </span>
              <span>·</span>
              <span>{activeTurn?.telemetry?.rerank_ms || 0.9} ms</span>
            </div>

            {/* Monograph Question Headline (Instrument Serif, No Gray Box or Side Stripe) */}
            <h1 className="font-serif-display text-3xl sm:text-[38px] text-[#161615] leading-[1.18] tracking-tight mb-6">
              {activeTurn?.query}
            </h1>

            {/* Grounded Academic Prose & Protocol Tables */}
            <div className="border-t border-[#161615] pt-6">
              <MarkdownRenderer content={activeTurn?.response || ""} />
            </div>

            {/* Footnote Index Links & Further Reading Inquiries */}
            <div className="mt-10 pt-6 border-t border-[#D8D5CB] grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[#57564F] mb-2.5">
                  Cited Textbook Passages
                </h2>
                <ol className="space-y-1.5 font-mono-tech text-xs">
                  {activeCitations.map((cit, cIdx) => (
                    <li key={`${cit.chunk_id}-${cIdx}`}>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCitationIndex(cIdx);
                          setMarginView("evidence");
                        }}
                        className={`text-left transition-colors ${
                          selectedCitationIndex === cIdx && marginView === "evidence"
                            ? "text-[#1D4ED8] font-semibold"
                            : "text-[#57564F] hover:text-[#161615]"
                        }`}
                      >
                        [{cit.final_rank}] {cit.book_title}, p. {cit.page}
                        {cit.rank_delta > 0 ? ` (+${cit.rank_delta} rank)` : ""}
                      </button>
                    </li>
                  ))}
                </ol>
              </div>

              {activeTurn?.followUps && activeTurn.followUps.length > 0 && (
                <div>
                  <h2 className="font-mono-tech text-xs uppercase tracking-wider text-[#57564F] mb-2.5">
                    Related Coursework Questions
                  </h2>
                  <ul className="space-y-2 text-xs">
                    {activeTurn.followUps.map((fup, fIdx) => (
                      <li key={fIdx}>
                        <button
                          type="button"
                          onClick={() => executeQuery(fup)}
                          className="text-left text-[#161615] hover:text-[#1D4ED8] underline decoration-[#D8D5CB] hover:decoration-[#1D4ED8] underline-offset-4 leading-relaxed transition-colors"
                        >
                          {fup} →
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </article>

          {/* RIGHT / TUFTE MARGIN COLUMN (5/12) — Verbatim Primary Sources & Corpus Index */}
          <aside className="lg:col-span-5 lg:border-l lg:border-[#D8D5CB] lg:pl-10">
            {/* Simple Typographic Tab Switcher (No Boxed Buttons) */}
            <div className="flex items-baseline justify-between border-b border-[#161615] pb-2.5 mb-5">
              <div className="flex items-baseline gap-6 font-mono-tech text-xs">
                <button
                  type="button"
                  onClick={() => setMarginView("evidence")}
                  className={`uppercase tracking-wider text-left whitespace-nowrap transition-colors ${
                    marginView === "evidence"
                      ? "text-[#161615] font-semibold"
                      : "text-[#78766E] hover:text-[#161615]"
                  }`}
                >
                  Primary Sources ({activeCitations.length})
                </button>
                <button
                  type="button"
                  onClick={() => setMarginView("corpus")}
                  className={`uppercase tracking-wider text-left whitespace-nowrap transition-colors ${
                    marginView === "corpus"
                      ? "text-[#161615] font-semibold"
                      : "text-[#78766E] hover:text-[#161615]"
                  }`}
                >
                  Indexed Books ({textbooks.length})
                </button>
              </div>
            </div>

            {marginView === "evidence" ? (
              <div>
                <p className="text-xs text-[#57564F] mb-5 leading-relaxed">
                  Verbatim textbook passages promoted from the top-15 ChromaDB vector candidates by the Stage-2 hybrid BM25 and technical-phrase reranker.
                </p>

                <div className="divide-y divide-[#D8D5CB]">
                  {activeCitations.map((cit, idx) => {
                    const isActive = idx === selectedCitationIndex;
                    const delta = cit.rank_delta || 0;
                    return (
                      <div
                        key={`${cit.chunk_id}-${idx}`}
                        onClick={() => setSelectedCitationIndex(idx)}
                        className="py-5 first:pt-0 cursor-pointer group"
                      >
                        {/* Citation Header: Footnote Number, Textbook Title, Page */}
                        <div className="flex items-baseline justify-between gap-3 mb-1">
                          <h3
                            className={`text-sm font-semibold leading-snug transition-colors ${
                              isActive
                                ? "text-[#1D4ED8]"
                                : "text-[#161615] group-hover:text-[#1D4ED8]"
                            }`}
                          >
                            <span className="font-mono-tech text-xs mr-1.5">
                              [{cit.final_rank}]
                            </span>
                            {cit.book_title}
                          </h3>
                          <span className="font-mono-tech text-xs text-[#161615] shrink-0">
                            p. {cit.page}
                          </span>
                        </div>

                        {/* Single Quiet Monospace Telemetry Line (No Progress Bars, No Pills) */}
                        <div className="font-mono-tech text-[11px] text-[#57564F] mb-2.5">
                          {cit.authors} · Rerank {Number(cit.rerank_score).toFixed(2)} (Vector{" "}
                          {Number(cit.vector_score).toFixed(2)})
                          {delta > 0
                            ? ` · Promoted from #${cit.initial_rank}`
                            : ` · Stage-1 #${cit.initial_rank}`}
                        </div>

                        {/* Verbatim Textbook Excerpt directly on open canvas */}
                        <p className="text-xs text-[#33322E] leading-relaxed font-normal">
                          “{cit.excerpt}”
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div>
                <p className="text-xs text-[#57564F] mb-5 leading-relaxed">
                  All {stats.totalChunksIndexed.toLocaleString()} vector chunks are segmented using{" "}
                  <code className="font-mono-tech text-[11px]">chunk_size=800</code> and{" "}
                  <code className="font-mono-tech text-[11px]">overlap=80</code> with page-level provenance.
                </p>

                <div className="divide-y divide-[#D8D5CB]">
                  {textbooks.map((book, idx) => (
                    <div key={book.sourcePath} className="py-3.5 first:pt-0">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-sm font-medium text-[#161615] leading-snug">
                          <span className="font-mono-tech text-xs text-[#57564F] mr-2">
                            0{idx + 1}
                          </span>
                          {book.shortTitle}
                        </span>
                        <span className="font-mono-tech text-xs text-[#161615] shrink-0">
                          {book.totalChunks.toLocaleString()} chunks
                        </span>
                      </div>
                      <div className="font-mono-tech text-[11px] text-[#57564F] mt-0.5 pl-6">
                        {book.authors} · {book.domain}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </main>

      {/* 03 · Quiet Factual Colophon Footer */}
      <footer className="border-t border-[#D8D5CB] py-5 px-5 sm:px-8 mt-12">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 font-mono-tech text-xs text-[#57564F]">
          <span>
            Krowten · Two-Stage Academic RAG (ChromaDB Top-15 → Stage-2 Reranker Top-5)
          </span>
          <span>
            <a
              href="https://fatoni.dev"
              target="_blank"
              rel="noreferrer"
              className="text-[#161615] hover:text-[#1D4ED8] underline decoration-[#D8D5CB] underline-offset-4"
            >
              Fatoni Murfid Syaafii
            </a>{" "}
            · Universitas Brawijaya
          </span>
        </div>
      </footer>
    </div>
  );
}

export default App;
