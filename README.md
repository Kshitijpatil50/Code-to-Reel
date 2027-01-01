<div align="center">

# 🎬 Code to Reel

**Turn any public GitHub repository into a short narrated, animated documentary explaining how the code works.**

Live deployment: **[https://code-to-reel.vercel.app/](https://code-to-reel.vercel.app/)**

Paste a repo URL, press play, and watch an editorial screening room walk through architecture, dependencies, request flows, key source lines, commit history, and gotchas — complete with voice narration, synced captions, interactive graph inspection, and downloadable video exports.

<p>
  <a href="https://code-to-reel.vercel.app/" target="_blank" rel="noopener noreferrer">
    <img src="https://img.shields.io/badge/Live_Demo-code--to--reel.vercel.app-C83E2B?style=for-the-badge&logo=vercel&logoColor=white" alt="Live Demo on Vercel" />
  </a>
</p>

<p>
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=111111" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-7-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=for-the-badge&logo=vite&logoColor=white" alt="Vite 8" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
  <img src="https://img.shields.io/badge/Express-4-141311?style=for-the-badge&logo=express&logoColor=f3ecdc" alt="Express 4" />
  <img src="https://img.shields.io/badge/Zod-4-3E67B1?style=for-the-badge&logo=zod&logoColor=white" alt="Zod 4" />
</p>

<p>
  <img src="https://img.shields.io/badge/Voice-Gnani_Shivani_(timbre--v3.0)-C83E2B?style=flat-square&logo=soundcharts&logoColor=white" alt="Gnani Shivani Voice" />
  <img src="https://img.shields.io/badge/AI-Gemini_%26_Gnani_Evon_v3.5-E6A829?style=flat-square&logo=googlegemini&logoColor=111111" alt="Gemini and Gnani Evon" />
  <img src="https://img.shields.io/badge/Export-WebM_%7C_HTML_%7C_SRT_%7C_JSON_%7C_MD-2F5233?style=flat-square&logo=ffmpeg&logoColor=white" alt="Export Formats" />
  <img src="https://img.shields.io/badge/Tests-node%3Atest-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="node:test" />
</p>

<p>
  <a href="#-features">Features</a> •
  <a href="#-how-it-works">How It Works</a> •
  <a href="#-9-scene-types">Scenes</a> •
  <a href="#-quick-start">Quick Start</a> •
  <a href="#-environment-variables">Env Vars</a> •
  <a href="#-api-endpoints">API</a> •
  <a href="#-keyboard-shortcuts">Shortcuts</a> •
  <a href="#-project-structure">Structure</a>
</p>

</div>

---

## ✨ Features

| | Capability | Details |
| :--- | :--- | :--- |
| 🎞️ | **GitHub Repo → Animated Film** | Ingests any public GitHub repo URL (including optional branch/tree URLs), ranks the most important files, builds an import dependency graph, and directs a chaptered screening. |
| 🎙️ | **Studio Voice Narration** | Powered by **Gnani AI Vachana** (`timbre-v3.0`) locked to the **Shivani** voice whenever `GNANI_API_KEY` is configured, with automatic fallback to Gemini TTS or browser Web Speech (never mixing voices in a single film). |
| 🤖 | **Validated Screenplay Pipeline** | Generates structured JSON screenplays with **Gnani Evon v3.5** or **Gemini**, validates every file path, symbol, line range, edge, and commit SHA in code, and runs a targeted repair pass before playback. |
| 🎥 | **Record & Export as WebM Video** | Client-side Canvas 2D documentary renderer + Web Audio API muxing + `MediaRecorder` exports a playable, downloadable **WebM** video clip with burned-in captions right from the Player. |
| 📦 | **Multi-Format Exports** | Download a **WebM video clip**, self-contained **Standalone HTML Film**, **Screenplay JSON**, **SRT Captions**, or **Markdown Notes**. |
| 🖥️ | **Immersive Theater Mode** | Dedicated full-screen screening mode (`T` shortcut) with dimmed room backdrop, auto-hiding chrome on idle, and cinema aspect framing. |
| 💬 | **Ask the Director** | Grounded Q&A drawer inside the Player that answers questions about the active repository using packed source context and clickable chapter/file citations. |
| 🧭 | **Interactive Graph & File Inspection** | Click nodes in architecture or dependency maps to inspect source previews, incoming/outgoing edges, and jump straight to chapters discussing that file. |
| 🎨 | **Customizable Captions** | Toggle captions (`C`) and tune placement, sizing, contrast, and style presets — reflected live in both playback and WebM/HTML exports. |
| ⚡ | **Built-in Example Reels & Caching** | Instant zero-setup screening copies (`mitt`, `clsx`, `p-limit`), recent film history, shareable deep links (`?example=...&chapter=...&t=...`), and server-side archive caching keyed by repo, commit SHA, cut length, and voice. |

---

## 🏗️ How It Works

```mermaid
flowchart LR
    A["🔗 GitHub URL<br/>or Example Reel"] --> B["📂 Browser Ingest<br/>tree · rank · import graph · pack"]
    B --> C["🗄️ Film Archive Check<br/>owner / repo / commit SHA / cut"]
    C -- "Cache Hit" --> F["🎬 Screening Room<br/>Player + Theater Mode"]
    C -- "Cache Miss" --> D["✍️ Screenplay & Validator<br/>Evon v3.5 or Gemini<br/>+ repair pass"]
    D --> E["🎙️ Voice Narration<br/>Gnani Shivani (timbre-v3.0)<br/>or Web Speech fallback"]
    E --> F
    F --> G["📤 Export & Q&A<br/>WebM · HTML · SRT · JSON · MD<br/>Ask the Director"]
```

1. **Client-side ingestion (`src/lib/ingest.ts`)** fetches repository metadata, commit history, tree structure, and key source files directly from GitHub (with an optional in-memory token for higher rate limits — never persisted or sent to the backend).
2. **Screenplay generation & strict code validation (`server.ts`, `server/validator.ts`)** verifies file paths, symbols, line ranges, graph edges, and commit SHAs against the real packed repo context.
3. **Consistent narration (`server/gnani.ts`, `server/audio.ts`)** synthesizes WAV audio per chapter via **Gnani Vachana (`timbre-v3.0`, voice `Shivani`)**, caching clips by voice key so older voices are never accidentally reused. If upstream chat endpoints are blocked by a firewall, screenplay and Q&A calls cleanly fall back to **Gemini** when `GEMINI_API_KEY` is configured.
4. **Code-split screening room (`src/components/Player.tsx`)** lazy-loads the Player, Video Exporter, and Standalone HTML bundler for fast initial loads and clean chunk sizes under 500 kB.

---

## 🎭 9 Scene Types

Every chapter selects the visual storytelling layout that best fits the code:

| Icon | Scene Type | What It Shows |
| :---: | :--- | :--- |
| 📊 | `stats` | Language breakdown, scale metrics, and repository vitality at a glance |
| 🗂️ | `file_tree` | Animated directory exploration highlighting core entry points |
| 🏛️ | `architecture` | Sugiyama-layered system diagram with clickable component nodes |
| 🕸️ | `dependency_map` | Module import graph showing fan-in, fan-out, and coupling |
| 💻 | `code_focus` | Syntax-highlighted source walkthrough with animated line spotlights |
| 🔀 | `request_flow` | Step-by-step execution trace across functions and files |
| 🕒 | `timeline` | Real commit history beats grounded in repository SHAs |
| ⚠️ | `gotchas` | Edge cases, trade-offs, and subtle implementation traps |
| 📰 | `text_fallback` | Editorial title card and structured summary slide |

---

## 🍿 Included Example Reels

Open the app and press play immediately on three pre-generated screening copies:

| Repository | Title | Chapters | Duration | Language |
| :--- | :--- | :---: | :---: | :--- |
| `developit/mitt` | *Two Hundred Bytes of Events* | 10 | 4m 57s | TypeScript |
| `lukeed/clsx` | *Inside clsx: 239 Bytes of Class Names* | 11 | 3m 49s | JavaScript |
| `sindresorhus/p-limit` | *A Small Gate for Async Work* | 11 | 3m 26s | JavaScript |

---

## 🚀 Quick Start

### Prerequisites

- **Node.js** `20+` (uses `import.meta.dirname` and built-in `node:test`)
- **npm** `10+`
- A **Gemini API key** and/or **Gnani AI Vachana API key**

### Install & Run Locally

```bash
# 1. Install dependencies
npm install

# 2. Copy the environment template and fill in your keys
cp .env.example .env

# 3. Start the full-stack dev server (Express + Vite middleware on port 3000)
npm run dev
```

Open **`http://localhost:3000`** in your browser.

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Express + Vite dev server via `tsx server.ts` on port `3000` |
| `npm run build` | Build production frontend into `dist/` (code-split, zero warnings) |
| `npm run start` | Run the production server (`node server.ts`) |
| `npm run preview` | Preview the built static bundle with Vite |
| `npm run lint` | Type-check the codebase with `tsc --noEmit` |
| `npm run clean` | Remove build artifacts (`dist/` and `server.js`) |

### Run Unit Tests

```bash
npx tsx --test \
  server/gnani.test.ts \
  server/validator.test.ts \
  src/lib/reel.test.ts \
  src/lib/theaterMode.test.ts \
  src/lib/videoExportConfig.test.ts
```

---

## 🔐 Environment Variables

Configure these in `.env` (never commit secrets or expose API keys to client code):

| Variable | Required | Default | Purpose |
| :--- | :---: | :--- | :--- |
| `GEMINI_API_KEY` | Recommended | — | Server-side Gemini API key for screenplay generation, Q&A, and automatic fallback when Gnani chat is unreachable. |
| `GNANI_API_KEY` | Optional | — | Single server-side Gnani Vachana API key powering narration TTS (`timbre-v3.0`, **Shivani**), screenplay generation (`evon-v3.5`), and Ask the Director Q&A (`evon-v3.5`). |
| `GNANI_TEXT_MODEL` | Optional | `evon-v3.5` | Gnani chat model used for screenplay generation and Q&A. |
| `GNANI_TTS_MODEL` | Locked | `timbre-v3.0` | TTS model locked server-side for consistent synthesis. |
| `GNANI_TTS_VOICE` | Locked | `Shivani` | Narration voice locked server-side to **Shivani** when `GNANI_API_KEY` is configured. |
| `GNANI_TTS_LANGUAGE` | Optional | `en-IN` | Language code passed to Gnani TTS. |
| `APP_URL` | Optional | — | Public deployment URL for self-referential links. |

> **Security note:** Optional GitHub Personal Access Tokens entered in the UI live strictly in React memory for the current session and are never persisted or forwarded to the backend server.

---

## 🔌 API Endpoints

All endpoints are served by `server.ts` with rate limiting, Zod validation, and disk caching in `.reel-cache/`:

| Method | Route | Description |
| :---: | :--- | :--- |
| `GET` | `/api/config` | Returns rate limits, remaining daily quota, active model/voice descriptor, and example reel summaries. |
| `GET` | `/api/examples` | Lists pre-generated example screening copies. |
| `GET` | `/api/film-cache/:owner/:repo/:sha` | Checks the server film archive for a cached screening by repo, commit SHA, and cut length. |
| `POST` | `/api/film-cache` | Persists a completed film payload to the server archive cache. |
| `POST` | `/api/screenplay` | Generates, validates, and (if needed) repairs a chaptered JSON screenplay from packed repository context. |
| `POST` | `/api/speech` | Synthesizes chapter narration audio (`audio/wav`) using **Shivani (Gnani)** or configured fallback provider. |
| `POST` | `/api/ask` | Answers grounded questions in **Ask the Director** with clickable citations. |

---

## ⌨️ Keyboard Shortcuts

| Key | Action |
| :---: | :--- |
| `Space` | Play / Pause |
| `←` / `→` | Previous / Next chapter |
| `C` | Toggle captions |
| `F` | Toggle browser fullscreen |
| `T` | Toggle Theater Mode |
| `M` | Toggle Chapters drawer |
| `V` | Mute / Unmute narration |
| `R` | Replay film (when finished) |
| `Esc` | Close active modal/drawer, or exit Theater Mode |

---

## 📁 Project Structure

```text
.
├── server.ts                       # Express server, API routes, Vite dev middleware
├── vite.config.ts                  # Vite 8 native config + Rolldown code splitting
├── metadata.json                   # App metadata
├── .env.example                    # Safe environment variable template
├── public/
│   ├── assets/                     # Static visual assets
│   └── examples/                   # Pre-generated films (mitt, clsx, p-limit)
├── shared/
│   ├── limits.ts                   # Shared rate limits & cut length constants
│   ├── schemas.ts                  # Zod request/response & screenplay schemas
│   └── types.ts                    # Shared TypeScript contracts
├── server/
│   ├── audio.ts                    # PCM-to-WAV helpers & duration calculation
│   ├── cache.ts                    # Disk-backed film, screenplay, and speech cache
│   ├── config.ts                   # Model, voice (Shivani), and server defaults
│   ├── gemini.ts                   # Gemini API wrapper
│   ├── gnani.ts                    # Gnani Vachana TTS + Evon v3.5 chat + firewall detection
│   ├── prompts.ts                  # Screenplay, repair, and director Q&A prompts
│   ├── rateLimit.ts                # Per-IP and global daily quota limiter
│   ├── validator.ts                # Code-level grounding & integrity validator
│   └── *.test.ts                   # Server unit tests
└── src/
    ├── App.tsx                     # Root state machine & lazy-loaded Player shell
    ├── index.css                   # Tailwind CSS v4 tokens, paper grain, theater styles
    ├── components/
    │   ├── SlateHome.tsx           # Landing slate with URL input, cut length & examples
    │   ├── ClapperLoader.tsx       # Multi-stage progress clapperboard
    │   ├── Player.tsx              # Screening room, controls, Theater Mode, shortcuts
    │   ├── VideoExportModal.tsx    # Lazy-loaded WebM video recorder & preview modal
    │   ├── AskDirector.tsx         # Grounded Q&A drawer with citations
    │   ├── ChaptersDrawer.tsx      # Chapter list & quick jump
    │   ├── CaptionStyleMenu.tsx    # Caption appearance customizer
    │   ├── GraphNodePopover.tsx    # Interactive file/node inspector popover
    │   ├── ManifestDrawer.tsx      # Repo stats, file manifest, and validation inspector
    │   ├── ErrorSlate.tsx          # Friendly error recovery slate
    │   └── scenes/                 # All 9 animated documentary scene renderers
    └── lib/
        ├── ingest.ts               # Browser-side GitHub repo fetcher & packer
        ├── rankPack.ts             # File importance scoring & token budgeting
        ├── imports.ts              # Static import graph extractor
        ├── sugiyama.ts             # Layered DAG graph layout engine
        ├── highlight.ts            # Lightweight syntax tokenizer
        ├── videoCanvasRenderer.ts  # Offscreen Canvas 2D renderer for all 9 scene types
        ├── videoExporter.ts        # MediaRecorder + Web Audio WebM muxer
        ├── exportHtml.ts           # Standalone offline HTML & JSON exporter
        ├── exportFormats.ts        # SRT captions & Markdown notes exporter
        ├── captions.ts             # Timed caption cue builder
        ├── captionStyle.ts         # Caption style persistence & presets
        ├── timeline.ts             # Multi-chapter playback timeline math
        ├── theaterMode.ts          # Theater mode shortcut & idle chrome logic
        ├── deepLink.ts             # Shareable URL parsing & builder
        └── *.test.ts               # Client pure-logic unit tests
```

---

## 🛠️ Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Canvas 2D, Web Audio API, `MediaRecorder`
- **Backend:** Express 4, Zod v4, Node.js (`tsx` in dev, disk caching in `.reel-cache/`)
- **AI & Voice:** Gnani AI Vachana (`timbre-v3.0` locked to **Shivani**, `evon-v3.5`), Google Gemini (`@google/genai`), Browser Web Speech API fallback
- **Build & Testing:** Vite 8 (Rolldown code splitting with `import.meta.dirname`), `tsc --noEmit`, `node:test`

---

## Deployment

Live deployment: **[https://code-to-reel.vercel.app/](https://code-to-reel.vercel.app/)**

When hosting on platforms like Vercel, Cloud Run, or Node hosts:
- `npm run build` outputs code-split static assets into `dist/` with **zero Vite warnings** (every chunk is under 500 kB; initial entry is ~91 kB).
- Set `GEMINI_API_KEY` and/or `GNANI_API_KEY` in your host's server-side environment variables.
- Vercel routes `/api/*` requests to the serverless Express entry point (`api/index.ts` + `vercel.json`). For traditional Node hosts, run `npm run start`.

---

<div align="center">

Built by **Kshitij Patil**

</div>
