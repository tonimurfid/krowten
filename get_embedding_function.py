"""
Embedding provider configuration for Krowten Academic RAG.

Supports OpenAI `text-embedding-3-small` (default, matching the 11,326 indexed
ChromaDB vectors) with optional fallback to local Ollama (`nomic-embed-text`).
"""

import os
from dotenv import load_dotenv

load_dotenv()


def get_embedding_function(provider: str | None = None):
    selected_provider = (provider or os.getenv("EMBEDDING_PROVIDER", "openai")).strip().lower()

    if selected_provider == "ollama":
        from langchain_community.embeddings.ollama import OllamaEmbeddings

        model_name = os.getenv("OLLAMA_EMBED_MODEL", "nomic-embed-text")
        return OllamaEmbeddings(model=model_name)

    from langchain_openai import OpenAIEmbeddings

    openai_api_key = os.getenv("OPENAI_API_KEY")
    if not openai_api_key:
        raise ValueError(
            "OPENAI_API_KEY is not set in the environment or .env file. "
            "Set OPENAI_API_KEY or use EMBEDDING_PROVIDER=ollama."
        )

    model_name = os.getenv("OPENAI_EMBED_MODEL", "text-embedding-3-small")
    return OpenAIEmbeddings(openai_api_key=openai_api_key, model=model_name)
