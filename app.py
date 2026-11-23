"""
Streamlit interface for testing the Krowten FastAPI RAG + Reranking endpoint.
"""

import os
import requests
import streamlit as st

FASTAPI_URL = os.getenv("FASTAPI_URL", "http://127.0.0.1:8000/chat")

st.set_page_config(page_title="Krowten Academic RAG", layout="wide")
st.title("Krowten — Academic RAG + Stage-2 Reranking")
st.caption("Computer Networking, Wireless Systems, Cybersecurity & Operating Systems Coursework Assistant")

user_input = st.text_input("Masukkan pertanyaan akademik Anda (mis. TCP 3-Way Handshake, OSPF vs BGP, CSMA/CA, CIA Triad):")

if st.button("Kirim"):
    if user_input.strip():
        with st.spinner("Menjalankan Stage-1 Retrieval & Stage-2 Reranking..."):
            response = requests.post(FASTAPI_URL, json={"query_text": user_input}, timeout=30)
            if response.status_code == 200:
                result = response.json()
                st.subheader("Jawaban")
                st.markdown(result.get("response", ""))

                citations = result.get("citations") or []
                if citations:
                    st.subheader("Kutipan Buku Teks (Stage-2 Reranked)")
                    for item in citations:
                        delta = item.get("rank_delta", 0)
                        delta_str = f"+{delta} ↑" if delta > 0 else (f"{delta} ↓" if delta < 0 else "0")
                        st.markdown(
                            f"- **#{item.get('final_rank')} · {item.get('formatted_citation')}** "
                            f"(`Rerank: {item.get('rerank_score')}` | `Stage-1: {item.get('vector_score')}` | `Δ Rank: {delta_str}`)"
                        )
                elif result.get("sources"):
                    st.subheader("Sumber Referensi")
                    for source in result["sources"]:
                        st.write(f"- {source}")
            else:
                st.error(f"Terjadi kesalahan ({response.status_code}): {response.text}")
    else:
        st.warning("Mohon masukkan pertanyaan terlebih dahulu.")
