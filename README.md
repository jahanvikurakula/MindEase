# MindEase – AI Mental Wellness Companion

MindEase is a calm, responsive mental wellness web application offering empathetic AI conversations across five distinct personalities, persistent chat history, Student & Professional mood tracking, private journaling, wellness resources, and an integrated relaxing music player.

> **Disclaimer:** MindEase is an AI-powered emotional support companion and is **not** a substitute for licensed therapy, clinical diagnosis, or emergency medical care. If you are in immediate danger or crisis, please call/text **988** (US/Canada), **9152987821** (iCall India), or contact your local emergency services.

---

## Features

- **5 Selectable AI Personality Modes**
  - **Friend** — Warm, casual, non-judgmental everyday support
  - **Student** — Study planning, exam stress, assignments, and college life guidance
  - **Professional** — Structured career growth, workplace clarity, and productivity advice
  - **Companion** — Calm everyday conversations, hobbies, goals, and personal check-ins
  - **Parent Guidance** — Mature, grounded, balanced life perspective
- **Persistent Chat History** — Automatically saves conversations, generates titles from initial messages, supports renaming, deleting individual chats, clearing all history, and resuming past threads with preserved mode & context.
- **Mood Tracker (Student & Professional)** — Dedicated factor ratings for Student (`Academic pressure`, `Exam stress`, `College life`, `Personal feelings`, `Study burnout`) and Professional (`Workplace stress`, `Work-life balance`, `Productivity`, `Career pressure`, `Professional burnout`) life, daily intensity check-ins, notes, and weekly/monthly SVG trend charts.
- **Reflections Journal** — Create, search, mood-filter, auto-save, and delete timestamped journal entries.
- **Your Music** — Built-in CC0 ambient soundscapes across 7 categories (`Relaxation`, `Meditation`, `Focus`, `Study`, `Sleep`, `Nature Sounds`, `Stress Relief`), personal `MP3`/`WAV`/`OGG` uploads, favorites, playlists, and a persistent mini-player that continues playing while navigating pages.
- **Guided Breathing & Crisis Support** — Built-in 4-7-8 breathing exercise modal, light/dark mode toggle, and crisis helpline resources.
- **Responsive Design** — Clean desktop sidebar and mobile top bar with slide-out navigation drawer.

---

## Screenshots

> Add screenshots of the deployed MindEase pages (`Home`, `Chat`, `Mood Tracker`, `Journal`, `Your Music`) in `docs/screenshots/` and link them here:
>
> - `Home (Dark / Light Mode)`
> - `Chat & Personality Selector`
> - `Mood Tracker & Trends`
> - `Your Music Player`

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite, React Router, DOMPurify, CSS Modules
- **Backend Web & Persistence:** Python, Quart, Quart-CORS, HTTPX, SQLite (local) / PostgreSQL (Supabase Free in production)
- **Local AI Inference:** Python Flask + Ollama (`mindease:latest` based on Qwen3 1.7B)
- **Public AI Inference (Production):** Groq Free Tier OpenAI-compatible Qwen API

---

## Project Architecture

```text
├── app/
│   ├── frontend/                # React + TypeScript + Vite SPA
│   │   ├── public/music/        # Built-in CC0 ambient WAV tracks
│   │   └── src/
│   │       ├── api/             # REST API client (mindease-api.ts)
│   │       ├── components/      # Sidebar, AppLayout, BreathingExercise, MoodChart, CrisisAlert
│   │       ├── context/         # ThemeContext, AppDataContext, MusicContext
│   │       └── pages/           # Landing, Chat, MoodTracker, Journal, Resources, YourMusic, Settings
│   └── backend/
│       ├── mindease_app.py      # Web server, static serving, /chat proxy, SQLite/Postgres CRUD APIs
│       ├── .env.example         # Backend environment variable template
│       └── requirements.txt     # Python dependencies
└── .gitignore                   # Excludes .env, .venv, node_modules, *.db, uploads/, static/
```

---

## Local Setup & Running Locally

### Prerequisites
- **Node.js** >= 20
- **Python** >= 3.10
- **Ollama** (for local AI inference with `mindease:latest`) + local Flask server on port `5000`

### 1. Configure Environment Variables
Copy `app/backend/.env.example` to `app/backend/.env` and customize if needed:
```bash
cp app/backend/.env.example app/backend/.env
```

### 2. Backend Setup
```bash
cd app/backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate
pip install -r requirements.txt
```

Start your local Flask + Ollama server on port `5000` (`POST http://127.0.0.1:5000/chat`), then start the MindEase web server on port `50505`:
```bash
python -m quart --app mindease_app:app run --port 50505 --host 127.0.0.1
```

### 3. Frontend Setup & Build
```bash
cd app/frontend
npm install
npm run build   # Builds production bundle to app/backend/static/
# Or for hot-reload development:
npm run dev     # Starts Vite on http://localhost:5173
```

Open **http://localhost:50505** (production build) or **http://localhost:5173** (dev server).

---

## Environment Variables

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `AI_BACKEND_MODE` | Backend | `local` for local Flask+Ollama, `groq` for hosted Groq Qwen API |
| `LOCAL_AI_URL` | Backend | Local Flask chat endpoint (`http://127.0.0.1:5000/chat`) |
| `GROQ_API_KEY` | Backend | Free-tier Groq API key (stored privately in Render env vars) |
| `GROQ_MODEL` | Backend | Hosted Qwen model ID on Groq |
| `DATABASE_URL` | Backend | Supabase Postgres connection string (optional locally; SQLite used if unset) |
| `SUPABASE_URL` | Backend | Supabase project URL for persistent uploaded audio storage |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend | Supabase service role key (backend-only secret) |
| `ALLOWED_ORIGIN` | Backend | Comma-separated allowed frontend origins for CORS |
| `VITE_API_BASE_URL` | Frontend | Deployed Render backend base URL (empty for local same-origin) |

---

## Public Deployment (₹0 Stack)

- **Frontend:** Vercel Hobby (`app/frontend` root, `npm run build`, no card required)
- **Backend:** Render Free Web Service (`app/backend` root, Hypercorn ASGI, sleeps after 15m idle, no card required)
- **Database & Audio Storage:** Supabase Free (500 MB Postgres + 1 GB Storage, pauses after 7 days inactivity, no card required)
- **Hosted AI:** Groq Free Tier (no card required; API key kept strictly on backend)
