# Krowten — Editorial RAG & Stage-2 Reranking Workbench (`rag-chat`)

Frontend application for **Krowten**, built with React and Tailwind CSS following an editorial monograph layout:

- **Column 01 (`3/12`)**: Domain filter (`Networking`, `Wireless`, `Cybersecurity`, `OS & Architecture`), clickable exam/lab query presets, and the 8-textbook corpus ledger (`11,326 chunks`).
- **Column 02 (`5/12`)**: Citation-grounded academic Q&A stream with protocol comparison tables and interactive textbook page badges.
- **Column 03 (`4/12`)**: **Stage-1 Vector vs. Stage-2 Reranker Inspector**, visualizing candidate pool size (`K=15`), reranked top context (`N=5`), rank promotion (`+Δ ↑`), score comparison bars, and verbatim PDF textbook excerpts.

## Development & Build

```bash
npm install --legacy-peer-deps
npm start
npm run build
```
