import React, { useEffect } from "react";
import { CloseIcon } from "./Icons";

function formatRetrievalMode(mode) {
  if (mode === "full_rag") return "Full Backend RAG (11,326 ChromaDB vectors)";
  if (mode === "full_corpus_fts") return "Full Corpus FTS (11,326 ChromaDB chunks)";
  if (mode === "meta_conversation") return "Conversation memory (no new retrieval)";
  if (mode === "no_relevant_context") return "Out of scope (no matching passages)";
  if (mode === "fallback_corpus") return "Backend Fallback (135-passage subset)";
  if (mode === "client_offline") return "Offline Client Fallback (135-passage subset)";
  return mode || "Unknown mode";
}

export default function SourcesDrawer({ isOpen, onClose, message }) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const citations = message?.citations || [];
  const telemetry = message?.telemetry || {};
  const retrievalMode = message?.retrieval_mode || telemetry.retrieval_mode;

  return (
    <aside
      aria-label="Retrieved sources and reranking inspector"
      className="fixed inset-y-0 right-0 z-40 w-full sm:w-96 xl:static xl:z-auto xl:w-96 bg-[#F4F5F2] border-l border-[#DCE1DC] flex flex-col h-full shrink-0"
    >
      <div className="px-5 py-4 border-b border-[#DCE1DC] flex items-center justify-between bg-[#F4F5F2]">
        <div>
          <h2 className="text-sm font-semibold text-[#1B211E]">
            Retrieved sources ({citations.length})
          </h2>
          <p className="text-xs text-[#4E5953] mt-0.5">
            {formatRetrievalMode(retrievalMode)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sources panel"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#4E5953] hover:text-[#1B211E] hover:bg-[#E8EEE7]"
        >
          <CloseIcon />
        </button>
      </div>

      <div className="px-5 py-3 border-b border-[#DCE1DC] bg-[#F7F8F5] grid grid-cols-3 gap-2 font-mono-tech text-xs">
        <div>
          <div className="text-[11px] text-[#4E5953]">Pipeline</div>
          <div className="font-semibold text-[#1B211E]">
            Top-{telemetry.k_retrieved || 15} to {telemetry.top_n || citations.length}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#4E5953]">Rerank</div>
          <div className="font-semibold text-[#1B211E]">
            {telemetry.rerank_ms !== undefined ? `${telemetry.rerank_ms} ms` : "n/a"}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#4E5953]">Total</div>
          <div className="font-semibold text-[#1B211E]">
            {telemetry.total_ms !== undefined ? `${Math.round(telemetry.total_ms)} ms` : "n/a"}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {citations.length === 0 ? (
          <p className="text-sm text-[#4E5953] px-1 py-4">
            Select an assistant answer with retrieved references to inspect its textbook passages and reranking scores.
          </p>
        ) : (
          citations.map((cit, idx) => {
            const delta = cit.rank_delta || 0;
            return (
              <div
                key={`${cit.chunk_id}-${idx}`}
                className="p-3.5 rounded-lg bg-white border border-[#DCE1DC]"
              >
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <h3 className="text-sm font-semibold text-[#1B211E] leading-snug">
                    <span className="font-mono-tech text-xs text-[#2D4F40] mr-1.5">
                      [{cit.final_rank || idx + 1}]
                    </span>
                    {cit.book_title}
                  </h3>
                  <span className="font-mono-tech text-xs text-[#1B211E] shrink-0">
                    p. {cit.page}
                  </span>
                </div>

                <div className="font-mono-tech text-[11px] text-[#4E5953] mb-2">
                  {cit.authors} · Rerank {Number(cit.rerank_score || 0).toFixed(2)} (Stage-1{" "}
                  {Number(cit.vector_score || 0).toFixed(2)})
                  {delta > 0 ? ` · Promoted +${delta}` : ""}
                </div>

                <p className="text-xs text-[#1B211E] leading-relaxed bg-[#F7F8F5] p-2.5 rounded-md border border-[#DCE1DC]">
                  "{cit.excerpt}"
                </p>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
