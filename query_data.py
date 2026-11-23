"""
CLI tool to run two-stage RAG + Reranking queries against the local ChromaDB textbook index.
"""

import argparse
from langchain_community.vectorstores import Chroma
from langchain_community.llms.ollama import Ollama
from get_embedding_function import get_embedding_function
from reranker import rerank_candidates

CHROMA_PATH = "chroma"

PROMPT_TEMPLATE = """Answer the networking or cybersecurity coursework question based only on the following reranked textbook excerpts:

{context}

---

Question: {question}
"""


def main():
    parser = argparse.ArgumentParser(description="Query Krowten Academic RAG from CLI.")
    parser.add_argument("query_text", type=str, help="The networking or cybersecurity query.")
    parser.add_argument("--top-k", type=int, default=15, help="Stage-1 retrieval pool size.")
    parser.add_argument("--top-n", type=int, default=5, help="Stage-2 reranked context size.")
    args = parser.parse_args()
    query_rag(args.query_text, top_k=args.top_k, top_n=args.top_n)


def query_rag(query_text: str, top_k: int = 15, top_n: int = 5):
    embedding_function = get_embedding_function()
    db = Chroma(persist_directory=CHROMA_PATH, embedding_function=embedding_function)

    raw_results = db.similarity_search_with_score(query_text, k=top_k)
    reranked_chunks, telemetry = rerank_candidates(query_text, raw_results, top_n=top_n)

    context_text = "\n\n---\n\n".join(
        [f"[{c.formatted_citation} | rerank={c.rerank_score:.2f}]\n{c.content}" for c in reranked_chunks]
    )
    prompt = PROMPT_TEMPLATE.format(context=context_text, question=query_text)

    model = Ollama(model="llama3.1:latest")
    response_text = model.invoke(prompt)

    sources = [c.chunk_id for c in reranked_chunks]
    print(f"Telemetry: {telemetry}")
    print(f"Response: {response_text}\nSources: {sources}")
    return response_text


if __name__ == "__main__":
    main()
