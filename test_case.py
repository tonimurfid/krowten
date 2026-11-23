"""
Synthetic evaluation question generator for Krowten Academic RAG benchmarking.
"""

import os
import random
import pandas as pd
from langchain.prompts import ChatPromptTemplate
from langchain_text_splitters import RecursiveCharacterTextSplitter
from openai import OpenAI

PROMPT_TEMPLATE = """You are an academic evaluator for Computer Networking and Cybersecurity coursework.
Generate one rigorous exam-style question that can be answered directly from the textbook passage below:

Passage:
{passage}

Question:
"""


def get_client() -> OpenAI:
    api_key = os.getenv("API_KEY") or os.getenv("OPENAI_API_KEY")
    base_url = os.getenv("LLM_BASE_URL", "https://api.deepseek.com")
    return OpenAI(api_key=api_key, base_url=base_url)


def load_data(csv_path: str) -> pd.DataFrame:
    return pd.read_csv(csv_path)


def split_abstracts(df: pd.DataFrame, chunk_size: int = 800, chunk_overlap: int = 80) -> list[dict]:
    text_splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        length_function=len,
    )
    chunks = []
    for _, row in df.iterrows():
        for text in text_splitter.split_text(str(row["abstract"])):
            chunks.append({"id": row["id"], "title": row["title"], "chunk": text})
    return chunks


def generate_question(passage: str) -> str:
    client = get_client()
    prompt = ChatPromptTemplate.from_template(PROMPT_TEMPLATE)
    formatted_prompt = prompt.format(passage=passage)

    response = client.chat.completions.create(
        model=os.getenv("LLM_MODEL", "deepseek-chat"),
        messages=[
            {"role": "system", "content": "You are an academic question generator for networking and cybersecurity."},
            {"role": "user", "content": formatted_prompt},
        ],
        stream=False,
    )
    return response.choices[0].message.content


def main(csv_path: str) -> list[dict]:
    df = load_data(csv_path)
    chunks = split_abstracts(df)
    sample_count = min(5, len(chunks))
    selected_chunks = random.sample(chunks, sample_count)

    results = []
    for chunk in selected_chunks:
        question = generate_question(chunk["chunk"])
        results.append({
            "id": chunk["id"],
            "title": chunk["title"],
            "chunk": chunk["chunk"],
            "generated_question": question,
        })
    return results


if __name__ == "__main__":
    csv_file_path = "data.csv"
    if os.path.exists(csv_file_path):
        for q in main(csv_file_path):
            print(f"ID: {q['id']}\nTitle: {q['title']}\nQuestion: {q['generated_question']}\n" + "-" * 80)
    else:
        print(f"CSV benchmark file '{csv_file_path}' not found.")
