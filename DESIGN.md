# Krowten V3 Design Direction (`DESIGN.md`)

## Design Read
Reading this as: academic RAG chat workspace for computer science students and technical interviewers, in a calm warm-stone and forest-green editorial workspace language, dial **ENERGY 1 / RHYTHM 2 / MOTION 1**.

- **Dial:** `ENERGY 1 / RHYTHM 2 / MOTION 1`
  - **ENERGY 1 (Calm):** Long-form technical reading (TCP state machines, OSPF/BGP tables, OS deadlock proofs) demands a quiet, high-legibility canvas rather than loud gradients or dashboard chrome.
  - **RHYTHM 2 (Consistent with intentional breaks):** Persistent left conversation rail + centered single-column reading thread + collapsible right Sources & Reranking inspector drawer that opens only when inspecting provenance.
  - **MOTION 1 (Hover, focus, and state transitions only):** Zero endless loops (`animate-ping` removed); subtle 150ms color/drawer transitions that stop completely under `prefers-reduced-motion: reduce`.

## Brand Identity & Palette (WCAG AA Verified via `contrast-check.py`)

Derived directly from the owner's UI reference (`krowten.` calm light stone-sage academic workspace):

| Token | Hex | Role | Verified Contrast Ratio |
|---|---|---|---|
| `--bg` | `#FFFFFF` | Main reading workspace canvas | Base |
| `--bg-sidebar` | `#F4F5F2` | Left navigation & conversation history rail | Base (secondary) |
| `--bg-tint` | `#E8EEE7` | Active conversation item & user prompt bubble | Base (accent tint) |
| `--bg-card` | `#F7F8F5` | Collapsible Sources summary bar & drawer cards | Base (card) |
| `--ink` | `#1B211E` | Primary headings and body text | **16.37:1** on `#FFFFFF`, **14.96:1** on `#F4F5F2` (PASS) |
| `--muted` | `#4E5953` | Secondary metadata, timestamps, citations | **7.30:1** on `#FFFFFF`, **6.67:1** on `#F4F5F2` (PASS) |
| `--accent` | `#2D4F40` | Single primary accent (`+ New chat`, `Krowten` label, send button, focus ring) | **9.11:1** on `#FFFFFF` (PASS) |
| `--accent-hover` | `#213D31` | Primary button hover state | **11.82:1** with `#FFFFFF` text (PASS) |
| `--status-ok` | `#2D6A4F` | Real backend `Connected` status indicator | **6.39:1** on `#FFFFFF` (PASS) |
| `--status-warn` | `#9A5B13` | Explicit `Offline fallback` status indicator | **5.41:1** on `#FFFFFF`, **5.09:1** on `#FEF7EC` (PASS) |
| `--status-err` | `#B42318` | Error alerts & destructive delete confirmation | **6.57:1** on `#FFFFFF`, **6.05:1** on `#FEF3F2` (PASS) |
| `--border` | `#DCE1DC` | Subtle non-interactive section dividers | Structural hairline |
| `--border-control` | `#737E78` | Interactive input, card, and button borders | **3.85:1** on `#F4F5F2`, **3.77:1** (`#7B8680`) on `#FFFFFF` (PASS 3.0:1 non-text) |

## Typography
- **UI & Reading Sans (`Plus Jakarta Sans`)**: Chosen for clean geometric clarity in technical paragraphs, bullet lists, and protocol comparison tables without feeling like a generic system template.
- **Technical Mono (`JetBrains Mono`)**: Reserved strictly for code identifiers (`SYN`, `cwnd`, `OSPF`), page numbers, reranking scores, and latency telemetry (`tabular-nums`).

## One-Line Reasons for Major Decisions (R-31)
- **Why light stone-sage + forest green?** Matches the user's explicit UI reference and reduces eye fatigue during long academic study sessions while separating Krowten's product identity from generic dark-neon AI chatbots.
- **Why a 2-pane default layout with a collapsible right Sources drawer?** Keeps reading focus on the explanation first, while letting users and interviewers inspect Stage-1 vs Stage-2 reranking telemetry on demand without clutter.
- **Why `Plus Jakarta Sans` + `JetBrains Mono`?** Separates readable prose from technical protocol flags and numeric rerank metrics.
- **Why explicit connection status dot + text (`Connected` / `Offline fallback` / `Disconnected`)?** Marks real backend health state (never decorative) and pairs color with text for color-blind accessibility.
- **Why minimal SVG icons (`+`, `↑`, `>`, copy, trash, pencil, menu, close) instead of emoji?** Keeps visual weight consistent and avoids cross-OS emoji rendering noise.
- **Why rounded-lg (`10px–14px`) for composer and Sources bar vs subtle `8px` for buttons?** Uses radius variation intentionally to distinguish the primary writing canvas from compact sidebar actions (R-11).
