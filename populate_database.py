"""
Populate and update the ChromaDB vector store from academic PDF textbooks in `data/`.

Indexes 8 computer networking, wireless communications, cybersecurity, and
operating systems textbooks using RecursiveCharacterTextSplitter
(chunk_size=800, chunk_overlap=80) with deterministic page-level chunk IDs.
"""

import argparse
import os
import shutil
from pypdf import PdfReader
from langchain_community.document_loaders import PyMuPDFLoader
from langchain_community.vectorstores import Chroma
from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain.schema.document import Document
from get_embedding_function import get_embedding_function

CHROMA_PATH = "chroma"
DATA_PATH = "data"
CHUNK_SIZE = 800
CHUNK_OVERLAP = 80


def main():
    parser = argparse.ArgumentParser(description="Index academic PDF textbooks into ChromaDB.")
    parser.add_argument("--reset", action="store_true", help="Clear existing ChromaDB directory before indexing.")
    args = parser.parse_args()

    if args.reset:
        print("Clearing existing ChromaDB vector store...")
        clear_database()

    documents = load_documents()
    chunks = split_documents(documents)
    add_to_chroma(chunks)


def validate_pdf(file_path: str) -> bool:
    if not file_path.lower().endswith(".pdf"):
        return False
    try:
        reader = PdfReader(file_path)
        _ = len(reader.pages)
        return True
    except Exception as exc:
        print(f"Skipping unreadable PDF {file_path}: {exc}")
        return False


def load_documents() -> list[Document]:
    if not os.path.exists(DATA_PATH):
        print(f"Data directory '{DATA_PATH}' not found.")
        return []

    documents: list[Document] = []
    for pdf_file in sorted(os.listdir(DATA_PATH)):
        pdf_path = os.path.join(DATA_PATH, pdf_file)
        if validate_pdf(pdf_path):
            loader = PyMuPDFLoader(pdf_path)
            documents.extend(loader.load())
    return documents


def split_documents(documents: list[Document]) -> list[Document]:
    text_splitter = RecursiveCharacterTextSplitter(
        chunk_size=CHUNK_SIZE,
        chunk_overlap=CHUNK_OVERLAP,
        length_function=len,
        is_separator_regex=False,
    )
    return text_splitter.split_documents(documents)


def calculate_chunk_ids(chunks: list[Document]) -> list[Document]:
    """
    Create deterministic chunk IDs formatted as:
    `data/James Kurose, Keith Ross - Computer Networking-Pearson (2021).pdf:256:1`
    (Source Path : Page Number : Intra-Page Chunk Index)
    """
    last_page_id = None
    current_chunk_index = 0

    for chunk in chunks:
        source = chunk.metadata.get("source")
        page = chunk.metadata.get("page")
        current_page_id = f"{source}:{page}"

        if current_page_id == last_page_id:
            current_chunk_index += 1
        else:
            current_chunk_index = 0

        chunk_id = f"{current_page_id}:{current_chunk_index}"
        last_page_id = current_page_id
        chunk.metadata["id"] = chunk_id

    return chunks


def add_to_chroma(chunks: list[Document]):
    db = Chroma(
        persist_directory=CHROMA_PATH,
        embedding_function=get_embedding_function(),
    )

    chunks_with_ids = calculate_chunk_ids(chunks)
    existing_items = db.get(include=[])
    existing_ids = set(existing_items["ids"])
    print(f"Existing indexed chunks in ChromaDB: {len(existing_ids)}")

    new_chunks = [c for c in chunks_with_ids if c.metadata["id"] not in existing_ids]

    if new_chunks:
        print(f"Adding new textbook chunks: {len(new_chunks)}")
        new_chunk_ids = [chunk.metadata["id"] for chunk in new_chunks]
        db.add_documents(new_chunks, ids=new_chunk_ids)
        db.persist()
    else:
        print("ChromaDB index is already up to date.")


def clear_database():
    if os.path.exists(CHROMA_PATH):
        shutil.rmtree(CHROMA_PATH)


if __name__ == "__main__":
    main()
