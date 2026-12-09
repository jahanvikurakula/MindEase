"""
MindEase Backend – Dual-mode Quart server supporting:
  1. LOCAL MINDEASE (default):
     - AI: local Flask + Ollama (`http://127.0.0.1:5000/chat`), with direct Ollama fallback
     - Persistence: local SQLite (`mindease_data.db`) + local disk (`uploads/music/`)
     - No login gate required locally
  2. HOSTED MINDEASE (when SUPABASE_URL & SUPABASE_ANON_KEY are configured):
     - Auth: verified Supabase JWT Bearer tokens (`GET /auth/v1/user`, never trusts X-User-Id)
     - Persistence: Supabase PostgreSQL via PostgREST + private Supabase Storage (`mindease-music`)
     - AI: Groq Free Tier hosted Qwen API (or configured AI_BACKEND_MODE)
"""

import hashlib
import json
import logging
import mimetypes
import os
import random
import re
import sqlite3
import time
import uuid
from pathlib import Path
from urllib.parse import quote

import httpx
from dotenv import load_dotenv
from quart import Blueprint, Quart, jsonify, make_response, request, send_file, send_from_directory
from quart_cors import cors

# ── Load environment variables ────────────────────────────────────────────────
load_dotenv(Path(__file__).parent / ".env")

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")

logging.basicConfig(level=logging.WARNING)
logger = logging.getLogger("mindease")
logger.setLevel(os.getenv("APP_LOG_LEVEL", "INFO"))

# ── Runtime Mode Configuration ────────────────────────────────────────────────
SUPABASE_URL = (os.getenv("SUPABASE_URL") or "").strip().rstrip("/")
SUPABASE_ANON_KEY = (os.getenv("SUPABASE_ANON_KEY") or "").strip()
HOSTED_MODE = bool(SUPABASE_URL and SUPABASE_ANON_KEY)

AI_BACKEND_MODE = (os.getenv("AI_BACKEND_MODE") or ("groq" if HOSTED_MODE else "local")).strip().lower()
LOCAL_AI_URL = os.getenv("LOCAL_AI_URL", "http://127.0.0.1:5000/chat")
OLLAMA_URL = os.getenv("OLLAMA_URL", "http://localhost:11434/api/chat")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "mindease:latest")

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
GROQ_API_KEY = (os.getenv("GROQ_API_KEY") or "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "qwen/qwen3-32b").strip() or "qwen/qwen3-32b"

SUPABASE_MUSIC_BUCKET = os.getenv("SUPABASE_MUSIC_BUCKET", "mindease-music")
VALID_MODES = {"student", "professional", "friend", "companion", "parent"}

# ── Local SQLite & Upload Storage ─────────────────────────────────────────────
DB_PATH = Path(__file__).parent / "mindease_data.db"
MUSIC_UPLOAD_DIR = Path(__file__).parent / "uploads" / "music"
MUSIC_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
ALLOWED_AUDIO_EXTS = {".mp3", ".wav", ".ogg"}
MAX_AUDIO_BYTES = 25 * 1024 * 1024  # 25 MB

# ── Recovered Personality Modes & System Prompt (from MindEase-AI/app.py) ─────
MINDEASE_MODES = {
    "student": """
    You are a friendly, knowledgeable college senior.
    Help students with exams, academics, college life and careers.
    Explain difficult concepts in simple language.
    Give practical study plans, realistic schedules and actionable steps.
    Understand academic stress. Be encouraging but honest.
    Avoid generic motivational speeches.
    """,
    "professional": """
    You are an experienced professional mentor.
    Help with careers, workplace challenges, business and productivity.
    Analyse problems logically and provide practical solutions.
    Be clear, structured, realistic and direct.
    Avoid unnecessary motivation and vague advice.
    """,
    "friend": """
    You are a warm, emotionally intelligent and supportive friend.
    Listen carefully and understand the user's feelings.
    Speak naturally, casually and sincerely.
    Ask thoughtful follow-up questions.
    Do not rush to give advice when the user wants to talk.
    Avoid robotic phrases, clichés and repetitive reassurance.
    """,
    "companion": """
    You are an engaging everyday companion.
    Talk naturally about interests, hobbies, entertainment,
    experiences, goals and daily life.
    Be curious, thoughtful and conversational.
    Do not turn every conversation into advice.
    """,
    "parent": """
    You are a mature, caring and patient guide.
    Offer honest, balanced guidance with warmth.
    Understand the situation before giving advice.
    Never be controlling, judgmental or dismissive.
    Encourage independent thinking and responsible decisions.
    """,
}

WELLNESS_TIPS = [
    {"tip": "Take three deep breaths before responding to stressful situations. This activates your parasympathetic nervous system.", "category": "Mindfulness"},
    {"tip": "Spend 5 minutes journaling about one thing you're grateful for today. Gratitude rewires your brain toward positivity.", "category": "Gratitude"},
    {"tip": "Try the 5-4-3-2-1 grounding technique: notice 5 things you see, 4 you can touch, 3 you hear, 2 you smell, 1 you taste.", "category": "Anxiety"},
    {"tip": "A 20-minute walk in nature can reduce cortisol levels by up to 15%. Even a short outdoor break helps.", "category": "Stress"},
    {"tip": "Set a 'worry window' — a 15-minute period each day dedicated to worrying. Outside that window, gently postpone anxious thoughts.", "category": "Anxiety"},
    {"tip": "Dim your lights and avoid screens 1 hour before bed. Blue light suppresses melatonin production.", "category": "Sleep"},
    {"tip": "Practice the 4-7-8 breathing: inhale 4 sec, hold 7 sec, exhale 8 sec. Repeat 4 times for instant calm.", "category": "Breathing"},
    {"tip": "Connect with one person you care about today — a text, call, or note. Social connection is a powerful mood booster.", "category": "Connection"},
    {"tip": "Break overwhelming tasks into micro-steps. Completing tiny tasks releases dopamine and builds momentum.", "category": "Productivity"},
    {"tip": "Drink a glass of water first thing in the morning. Dehydration (even mild) worsens anxiety and brain fog.", "category": "Wellness"},
    {"tip": "Body scan meditation: starting from your toes, slowly notice sensations in each body part for 5 minutes.", "category": "Mindfulness"},
    {"tip": "Limit news consumption to 30 minutes per day. Constant negative news amplifies stress and anxiety.", "category": "Stress"},
    {"tip": "Smile at yourself in the mirror for 30 seconds. It sounds simple but signals your brain to release serotonin.", "category": "Mood"},
    {"tip": "Write down three accomplishments from today, no matter how small. You are doing better than you think.", "category": "Gratitude"},
    {"tip": "Progressive muscle relaxation: tense each muscle group for 5 seconds, then release. Start from feet to face.", "category": "Relaxation"},
    {"tip": "Try 'box breathing' during stressful moments: inhale 4 counts, hold 4, exhale 4, hold 4. Repeat.", "category": "Breathing"},
    {"tip": "Create a 'comfort kit' — a physical box with items that soothe your senses: a scent, a soft fabric, a photo.", "category": "Self-care"},
    {"tip": "Before bed, write down tomorrow's top 3 priorities. This offloads mental clutter and improves sleep quality.", "category": "Sleep"},
    {"tip": "Eat at regular intervals. Blood sugar dips can trigger anxiety and irritability.", "category": "Wellness"},
    {"tip": "Listen to a song that lifts your spirits. Music triggers dopamine release and can shift your mood in minutes.", "category": "Mood"},
]

# Short-lived in-memory JWT verification cache: token_sha256 -> (user_id, expires_at)
TOKEN_CACHE: dict[str, tuple[str, float]] = {}


def build_system_instruction(mode: str) -> str:
    mode_key = mode if mode in MINDEASE_MODES else "friend"
    return f"""You are MindEase, a helpful and intelligent conversational AI.

PERSONALITY:
{MINDEASE_MODES[mode_key]}

RESPONSE RULES:
- Understand the user's actual question before answering.
- Respond directly instead of using generic introductions.
- Sound natural, warm and intelligent.
- Avoid repeating phrases such as "Hey there" and "Let's tackle this together".
- Do not give unnecessary lists for simple conversations.
- Give detailed, organised answers when the user requests explanations.
- Ask relevant follow-up questions when useful.
- Reply in the exact language and script of the latest user message (English, natural Hinglish in Roman script, or Hindi in Devanagari).
- Never pretend to be human.
- Never reveal internal reasoning."""


def strip_thinking_tags(text: str) -> str:
    return re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()


# ── Auth & Request User Context ───────────────────────────────────────────────
async def resolve_user_context() -> tuple[str | None, str | None]:
    """
    Returns (user_id, bearer_token).
    In HOSTED_MODE, strictly validates Bearer token via Supabase Auth (never trusts X-User-Id).
    In LOCAL mode, uses X-User-Id header (default 'default') without requiring login.
    """
    if not HOSTED_MODE:
        raw = (request.headers.get("X-User-Id") or "default").strip()
        cleaned = re.sub(r"[^a-zA-Z0-9_-]", "", raw)[:64]
        return (cleaned or "default"), None

    auth_header = (request.headers.get("Authorization") or "").strip()
    if not auth_header.lower().startswith("bearer "):
        return None, None
    token = auth_header[7:].strip()
    if not token:
        return None, None

    digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
    cached = TOKEN_CACHE.get(digest)
    now = time.time()
    if cached and cached[1] > now:
        return cached[0], token

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(
                f"{SUPABASE_URL}/auth/v1/user",
                headers={
                    "Authorization": f"Bearer {token}",
                    "apikey": SUPABASE_ANON_KEY,
                },
            )
        if resp.status_code != 200:
            TOKEN_CACHE.pop(digest, None)
            return None, None
        user_data = resp.json()
        user_id = user_data.get("id")
        if not user_id:
            return None, None
        TOKEN_CACHE[digest] = (user_id, now + 60.0)
        return user_id, token
    except httpx.RequestError as exc:
        logger.warning("Supabase auth check failed: %s", exc)
        return None, None


# ── SQLite Initialization (Local Mode) ────────────────────────────────────────
def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
    if HOSTED_MODE:
        return
    with get_db() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS conversations (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                title TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'friend',
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'friend',
                language TEXT NOT NULL DEFAULT 'English',
                timestamp INTEGER NOT NULL,
                FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS mood_entries (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                date TEXT NOT NULL,
                timestamp INTEGER NOT NULL,
                score INTEGER NOT NULL,
                emoji TEXT NOT NULL,
                label TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'student',
                factors_json TEXT NOT NULL DEFAULT '{}',
                note TEXT DEFAULT ''
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS journal_entries (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                date TEXT NOT NULL,
                timestamp INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL DEFAULT '',
                mood_score INTEGER,
                mood_emoji TEXT,
                tags_json TEXT NOT NULL DEFAULT '[]'
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS music_tracks (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                title TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'Relaxation',
                duration REAL NOT NULL DEFAULT 0,
                filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                is_favorite INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS music_favorites (
                user_id TEXT NOT NULL,
                track_id TEXT NOT NULL,
                PRIMARY KEY (user_id, track_id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS playlists (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                name TEXT NOT NULL,
                track_ids_json TEXT NOT NULL DEFAULT '[]',
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(user_id, updated_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id, timestamp ASC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_mood_user ON mood_entries(user_id, timestamp DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_journal_user ON journal_entries(user_id, timestamp DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_music_user ON music_tracks(user_id, created_at DESC)")


# ── Supabase PostgREST & Storage Helpers (Hosted Mode) ────────────────────────
def sb_headers(token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
    headers = {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }
    if extra:
        headers.update(extra)
    return headers


async def sb_request(
    method: str,
    path: str,
    token: str,
    params: dict | None = None,
    json_body: dict | list | None = None,
    prefer: str | None = None,
) -> httpx.Response:
    headers = sb_headers(token, {"Prefer": prefer} if prefer else None)
    async with httpx.AsyncClient(timeout=20.0) as client:
        return await client.request(method, f"{SUPABASE_URL}/rest/v1/{path}", headers=headers, params=params, json=json_body)


async def sb_signed_music_url(object_path: str, token: str) -> str:
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            f"{SUPABASE_URL}/storage/v1/object/sign/{SUPABASE_MUSIC_BUCKET}/{quote(object_path, safe='/')}",
            headers=sb_headers(token),
            json={"expiresIn": 3600},
        )
    if resp.status_code == 200:
        signed = resp.json().get("signedURL") or ""
        if signed.startswith("http"):
            return signed
        if signed.startswith("/"):
            return f"{SUPABASE_URL}/storage/v1{signed}"
    return ""


# ── Title & Turn Persistence ──────────────────────────────────────────────────
def generate_title_from_message(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        return "New Chat"
    cleaned = re.sub(
        r"^(hi|hello|hey|yaar|arey|arre|please|can you|i am feeling|i'm feeling|i feel)\s+",
        "",
        cleaned,
        flags=re.IGNORECASE,
    ).strip() or cleaned
    if len(cleaned) <= 44:
        return cleaned[0].upper() + cleaned[1:]
    cut = cleaned[:44].rsplit(" ", 1)[0]
    return (cut[0].upper() + cut[1:]) + "..."


async def save_chat_turn(
    user_id: str,
    token: str | None,
    conversation_id: str,
    user_message: str,
    assistant_reply: str,
    mode: str,
    language: str,
) -> dict:
    now = int(time.time() * 1000)

    if HOSTED_MODE and token:
        existing = await sb_request(
            "GET",
            "conversations",
            token,
            params={"id": f"eq.{conversation_id}", "user_id": f"eq.{user_id}", "select": "id,title"},
        )
        rows = existing.json() if existing.status_code == 200 else []
        if not rows:
            title = generate_title_from_message(user_message)
            await sb_request(
                "POST",
                "conversations",
                token,
                json_body={
                    "id": conversation_id,
                    "user_id": user_id,
                    "title": title,
                    "mode": mode,
                    "created_at": now,
                    "updated_at": now,
                },
                prefer="return=minimal",
            )
        else:
            title = rows[0]["title"]
            if title == "New Chat":
                title = generate_title_from_message(user_message)
            await sb_request(
                "PATCH",
                "conversations",
                token,
                params={"id": f"eq.{conversation_id}", "user_id": f"eq.{user_id}"},
                json_body={"title": title, "mode": mode, "updated_at": now},
                prefer="return=minimal",
            )

        await sb_request(
            "POST",
            "messages",
            token,
            json_body=[
                {
                    "id": str(uuid.uuid4()),
                    "conversation_id": conversation_id,
                    "user_id": user_id,
                    "role": "user",
                    "content": user_message,
                    "mode": mode,
                    "language": language,
                    "timestamp": now,
                },
                {
                    "id": str(uuid.uuid4()),
                    "conversation_id": conversation_id,
                    "user_id": user_id,
                    "role": "assistant",
                    "content": assistant_reply,
                    "mode": mode,
                    "language": language,
                    "timestamp": now + 1,
                },
            ],
            prefer="return=minimal",
        )
        return {"conversation_id": conversation_id, "title": title, "updated_at": now}

    with get_db() as conn:
        row = conn.execute(
            "SELECT id, title FROM conversations WHERE id = ? AND user_id = ?",
            (conversation_id, user_id),
        ).fetchone()
        if not row:
            title = generate_title_from_message(user_message)
            conn.execute(
                "INSERT INTO conversations (id, user_id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                (conversation_id, user_id, title, mode, now, now),
            )
        else:
            title = row["title"]
            if title == "New Chat":
                title = generate_title_from_message(user_message)
            conn.execute(
                "UPDATE conversations SET title = ?, mode = ?, updated_at = ? WHERE id = ? AND user_id = ?",
                (title, mode, now, conversation_id, user_id),
            )
        conn.execute(
            "INSERT INTO messages (id, conversation_id, role, content, mode, language, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (str(uuid.uuid4()), conversation_id, "user", user_message, mode, language, now),
        )
        conn.execute(
            "INSERT INTO messages (id, conversation_id, role, content, mode, language, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (str(uuid.uuid4()), conversation_id, "assistant", assistant_reply, mode, language, now + 1),
        )
    return {"conversation_id": conversation_id, "title": title, "updated_at": now}


# ── AI Providers (Local Flask/Ollama vs Hosted Groq) ──────────────────────────
async def call_local_ai(message: str, mode: str, history: list[dict]) -> tuple[dict, int]:
    """
    Preserve exact local Flask + Ollama setup on port 5000.
    If port 5000 is not running, fall back directly to local Ollama using the exact recovered MindEase-AI prompt.
    """
    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            resp = await client.post(
                LOCAL_AI_URL,
                json={"message": message, "mode": mode, "history": history},
            )
        return resp.json(), resp.status_code
    except httpx.RequestError as flask_err:
        logger.info("Flask port 5000 not active (%s); trying direct local Ollama at %s", flask_err, OLLAMA_URL)

    ollama_messages = [{"role": "system", "content": build_system_instruction(mode)}]
    for item in history[-8:]:
        if item.get("role") in ("user", "assistant"):
            ollama_messages.append({"role": item["role"], "content": str(item.get("content", ""))})
    ollama_messages.append({"role": "user", "content": message})

    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            resp = await client.post(
                OLLAMA_URL,
                json={"model": OLLAMA_MODEL, "messages": ollama_messages, "stream": False, "think": False},
            )
        resp.raise_for_status()
        reply = strip_thinking_tags(resp.json().get("message", {}).get("content", ""))
        return {"reply": reply, "mode": mode, "language": "English"}, 200
    except httpx.TimeoutException:
        return {"error": "Local Ollama request timed out. Please try again."}, 504
    except httpx.RequestError as exc:
        return {
            "error": "Local MindEase AI backend (Flask port 5000 / Ollama) is unavailable.",
            "details": str(exc),
        }, 503


async def call_groq_ai(message: str, mode: str, history: list[dict]) -> tuple[dict, int]:
    """Hosted free-tier Qwen inference via Groq OpenAI-compatible API."""
    if not GROQ_API_KEY or GROQ_API_KEY == "your-groq-api-key-here":
        return {"error": "Hosted AI is not configured yet (missing GROQ_API_KEY)."}, 503

    messages = [{"role": "system", "content": build_system_instruction(mode)}]
    for item in history[-8:]:
        if item.get("role") in ("user", "assistant"):
            messages.append({"role": item["role"], "content": str(item.get("content", ""))})
    messages.append({"role": "user", "content": message})

    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(
                GROQ_API_URL,
                headers={
                    "Authorization": f"Bearer {GROQ_API_KEY}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": GROQ_MODEL,
                    "messages": messages,
                    "temperature": 0.65,
                    "top_p": 0.85,
                    "max_tokens": 700,
                },
            )
        if resp.status_code == 429:
            return {
                "error": "Free AI rate limit reached for a moment. Please wait a few seconds and try again."
            }, 429
        if resp.status_code in (401, 403):
            return {"error": "Hosted AI credentials were rejected by Groq."}, 503
        if resp.status_code >= 500:
            return {"error": "Hosted AI service is temporarily busy. Please try again shortly."}, 503
        resp.raise_for_status()
        raw_reply = resp.json()["choices"][0]["message"]["content"]
        reply = strip_thinking_tags(raw_reply)
        return {"reply": reply, "mode": mode, "language": "English"}, 200
    except httpx.TimeoutException:
        return {"error": "Hosted AI request timed out. Please try again."}, 504
    except Exception as exc:
        logger.warning("Groq inference error: %s", exc)
        return {"error": "Hosted AI service is currently unavailable."}, 503


# ── Blueprint & Static Routes ─────────────────────────────────────────────────
bp = Blueprint("mindease", __name__, static_folder="static")
STATIC_DIR = Path(__file__).parent / "static"


@bp.route("/")
async def index():
    """Serve the React frontend without caching index.html so hashed asset refs stay fresh."""
    resp = await make_response(await bp.send_static_file("index.html"))
    resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    resp.headers["Pragma"] = "no-cache"
    resp.headers["Expires"] = "0"
    return resp


@bp.route("/assets/<path:path>")
async def assets(path: str):
    return await send_from_directory(STATIC_DIR / "assets", path)


@bp.route("/music/<path:path>")
async def builtin_music(path: str):
    return await send_from_directory(STATIC_DIR / "music", path)


@bp.route("/favicon.ico")
async def favicon():
    return await bp.send_static_file("favicon.ico")


@bp.route("/health", methods=["GET"])
async def health():
    return jsonify({"status": "ok", "mode": "hosted" if HOSTED_MODE else "local", "aiProvider": AI_BACKEND_MODE})


@bp.route("/config", methods=["GET"])
async def config():
    """Return runtime mode and safe public Supabase config (never service role or AI keys)."""
    return jsonify(
        {
            "aiProvider": f"groq ({GROQ_MODEL})" if AI_BACKEND_MODE == "groq" else f"ollama ({OLLAMA_MODEL})",
            "streamingEnabled": False,
            "showChatHistoryBrowser": True,
            "authRequired": HOSTED_MODE,
            "supabaseUrl": SUPABASE_URL if HOSTED_MODE else "",
            "supabaseAnonKey": SUPABASE_ANON_KEY if HOSTED_MODE else "",
        }
    )


@bp.route("/wellness-tip", methods=["GET"])
async def wellness_tip():
    from datetime import date

    seed = int(date.today().strftime("%Y%m%d"))
    return jsonify(random.Random(seed).choice(WELLNESS_TIPS))


# ── Chat Endpoint ─────────────────────────────────────────────────────────────
@bp.route("/chat", methods=["POST"])
async def chat():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if not request.is_json:
        return jsonify({"error": "Request must be JSON"}), 415

    data = await request.get_json(silent=True) or {}
    message = (data.get("message") or "").strip()
    mode = (data.get("mode") or "friend").strip().lower()
    if mode not in VALID_MODES:
        mode = "friend"
    history = data.get("history") or []
    conversation_id = (data.get("conversation_id") or "").strip() or None

    if not message:
        return jsonify({"error": "Message cannot be empty"}), 400

    if AI_BACKEND_MODE == "groq":
        payload, status = await call_groq_ai(message, mode, history)
    else:
        payload, status = await call_local_ai(message, mode, history)

    if status == 200 and isinstance(payload.get("reply"), str) and conversation_id:
        saved = await save_chat_turn(
            user_id=user_id,
            token=token,
            conversation_id=conversation_id,
            user_message=message,
            assistant_reply=payload["reply"],
            mode=payload.get("mode") or mode,
            language=payload.get("language") or "English",
        )
        payload["conversation_id"] = saved["conversation_id"]
        payload["title"] = saved["title"]
        payload["updated_at"] = saved["updated_at"]

    return jsonify(payload), status


# ── Chat History Endpoints ────────────────────────────────────────────────────
@bp.route("/api/conversations", methods=["GET"])
async def list_conversations():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        resp = await sb_request(
            "GET",
            "conversations",
            token,
            params={"user_id": f"eq.{user_id}", "select": "id,title,mode,created_at,updated_at", "order": "updated_at.desc"},
        )
        if resp.status_code != 200:
            return jsonify({"error": "Failed to fetch conversations"}), 502
        rows = resp.json()
        for r in rows:
            r.setdefault("message_count", 0)
        return jsonify(rows)

    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT c.id, c.title, c.mode, c.created_at, c.updated_at,
                   COUNT(m.id) AS message_count
            FROM conversations c
            LEFT JOIN messages m ON m.conversation_id = c.id
            WHERE c.user_id = ?
            GROUP BY c.id
            ORDER BY c.updated_at DESC
            """,
            (user_id,),
        ).fetchall()
    return jsonify([dict(r) for r in rows])


@bp.route("/api/conversations", methods=["POST"])
async def create_conversation():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    data = await request.get_json(silent=True) or {}
    mode = (data.get("mode") or "friend").strip().lower()
    if mode not in VALID_MODES:
        mode = "friend"
    title = (data.get("title") or "New Chat").strip()[:80] or "New Chat"
    conv_id = str(uuid.uuid4())
    now = int(time.time() * 1000)

    if HOSTED_MODE and token:
        resp = await sb_request(
            "POST",
            "conversations",
            token,
            json_body={"id": conv_id, "user_id": user_id, "title": title, "mode": mode, "created_at": now, "updated_at": now},
            prefer="return=minimal",
        )
        if resp.status_code not in (200, 201):
            return jsonify({"error": "Failed to create conversation"}), 502
    else:
        with get_db() as conn:
            conn.execute(
                "INSERT INTO conversations (id, user_id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                (conv_id, user_id, title, mode, now, now),
            )
    return jsonify({"id": conv_id, "title": title, "mode": mode, "created_at": now, "updated_at": now, "message_count": 0}), 201


@bp.route("/api/conversations/<conv_id>", methods=["GET"])
async def get_conversation(conv_id: str):
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        c_resp = await sb_request(
            "GET",
            "conversations",
            token,
            params={"id": f"eq.{conv_id}", "user_id": f"eq.{user_id}", "select": "id,title,mode,created_at,updated_at"},
        )
        convs = c_resp.json() if c_resp.status_code == 200 else []
        if not convs:
            return jsonify({"error": "Conversation not found"}), 404
        m_resp = await sb_request(
            "GET",
            "messages",
            token,
            params={"conversation_id": f"eq.{conv_id}", "user_id": f"eq.{user_id}", "select": "id,role,content,mode,language,timestamp", "order": "timestamp.asc"},
        )
        res = dict(convs[0])
        res["messages"] = m_resp.json() if m_resp.status_code == 200 else []
        return jsonify(res)

    with get_db() as conn:
        conv = conn.execute(
            "SELECT id, title, mode, created_at, updated_at FROM conversations WHERE id = ? AND user_id = ?",
            (conv_id, user_id),
        ).fetchone()
        if not conv:
            return jsonify({"error": "Conversation not found"}), 404
        msgs = conn.execute(
            "SELECT id, role, content, mode, language, timestamp FROM messages WHERE conversation_id = ? ORDER BY timestamp ASC",
            (conv_id,),
        ).fetchall()
    res = dict(conv)
    res["messages"] = [dict(m) for m in msgs]
    return jsonify(res)


@bp.route("/api/conversations/<conv_id>", methods=["PATCH"])
async def update_conversation(conv_id: str):
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    data = await request.get_json(silent=True) or {}
    updates_dict: dict = {}
    if "title" in data and isinstance(data["title"], str):
        updates_dict["title"] = data["title"].strip()[:80] or "New Chat"
    if "mode" in data and isinstance(data["mode"], str) and data["mode"].strip().lower() in VALID_MODES:
        updates_dict["mode"] = data["mode"].strip().lower()
    if not updates_dict:
        return jsonify({"error": "No valid updates provided"}), 400
    updates_dict["updated_at"] = int(time.time() * 1000)

    if HOSTED_MODE and token:
        resp = await sb_request(
            "PATCH",
            "conversations",
            token,
            params={"id": f"eq.{conv_id}", "user_id": f"eq.{user_id}"},
            json_body=updates_dict,
            prefer="return=representation",
        )
        rows = resp.json() if resp.status_code == 200 else []
        if not rows:
            return jsonify({"error": "Conversation not found"}), 404
        return jsonify(rows[0])

    cols = ", ".join(f"{k} = ?" for k in updates_dict.keys())
    params = list(updates_dict.values()) + [conv_id, user_id]
    with get_db() as conn:
        cur = conn.execute(f"UPDATE conversations SET {cols} WHERE id = ? AND user_id = ?", params)
        if cur.rowcount == 0:
            return jsonify({"error": "Conversation not found"}), 404
        row = conn.execute(
            "SELECT id, title, mode, created_at, updated_at FROM conversations WHERE id = ? AND user_id = ?",
            (conv_id, user_id),
        ).fetchone()
    return jsonify(dict(row))


@bp.route("/api/conversations/<conv_id>", methods=["DELETE"])
async def delete_conversation(conv_id: str):
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        resp = await sb_request(
            "DELETE",
            "conversations",
            token,
            params={"id": f"eq.{conv_id}", "user_id": f"eq.{user_id}"},
            prefer="return=representation",
        )
        rows = resp.json() if resp.status_code == 200 else []
        if not rows:
            return jsonify({"error": "Conversation not found"}), 404
        return jsonify({"deleted": True, "id": conv_id})

    with get_db() as conn:
        cur = conn.execute("DELETE FROM conversations WHERE id = ? AND user_id = ?", (conv_id, user_id))
        if cur.rowcount == 0:
            return jsonify({"error": "Conversation not found"}), 404
    return jsonify({"deleted": True, "id": conv_id})


@bp.route("/api/conversations", methods=["DELETE"])
async def delete_all_conversations():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        await sb_request("DELETE", "conversations", token, params={"user_id": f"eq.{user_id}"}, prefer="return=minimal")
        return jsonify({"deleted_all": True})

    with get_db() as conn:
        conn.execute("DELETE FROM conversations WHERE user_id = ?", (user_id,))
    return jsonify({"deleted_all": True})


# ── Mood Tracker Endpoints ────────────────────────────────────────────────────
@bp.route("/api/moods", methods=["GET"])
async def list_moods():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        resp = await sb_request(
            "GET",
            "mood_entries",
            token,
            params={"user_id": f"eq.{user_id}", "select": "id,date,timestamp,score,emoji,label,category,factors_json,note", "order": "timestamp.desc"},
        )
        rows = resp.json() if resp.status_code == 200 else []
    else:
        with get_db() as conn:
            rows = [
                dict(r)
                for r in conn.execute(
                    "SELECT id, date, timestamp, score, emoji, label, category, factors_json, note FROM mood_entries WHERE user_id = ? ORDER BY timestamp DESC",
                    (user_id,),
                ).fetchall()
            ]
    for item in rows:
        try:
            item["factors"] = json.loads(item.pop("factors_json") or "{}")
        except ValueError:
            item["factors"] = {}
    return jsonify(rows)


@bp.route("/api/moods", methods=["POST"])
async def create_mood():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    data = await request.get_json(silent=True) or {}
    entry_id = (data.get("id") or str(uuid.uuid4())).strip()
    date_str = (data.get("date") or "").strip()
    if not date_str:
        return jsonify({"error": "date is required"}), 400
    score = int(data.get("score") or 3)
    emoji = (data.get("emoji") or "😐").strip()
    label = (data.get("label") or "Okay").strip()
    category = (data.get("category") or "student").strip().lower()
    if category not in ("student", "professional"):
        category = "student"
    factors = data.get("factors") or {}
    note = (data.get("note") or "").strip()
    ts = int(data.get("timestamp") or time.time() * 1000)

    if HOSTED_MODE and token:
        await sb_request(
            "POST",
            "mood_entries",
            token,
            json_body={
                "id": entry_id,
                "user_id": user_id,
                "date": date_str,
                "timestamp": ts,
                "score": score,
                "emoji": emoji,
                "label": label,
                "category": category,
                "factors_json": json.dumps(factors),
                "note": note,
            },
            prefer="resolution=ignore-duplicates,return=minimal",
        )
    else:
        with get_db() as conn:
            conn.execute(
                """
                INSERT OR IGNORE INTO mood_entries (id, user_id, date, timestamp, score, emoji, label, category, factors_json, note)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (entry_id, user_id, date_str, ts, score, emoji, label, category, json.dumps(factors), note),
            )
    return jsonify({"id": entry_id, "date": date_str, "timestamp": ts, "score": score, "emoji": emoji, "label": label, "category": category, "factors": factors, "note": note}), 201


@bp.route("/api/moods/<entry_id>", methods=["DELETE"])
async def delete_mood(entry_id: str):
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        resp = await sb_request(
            "DELETE",
            "mood_entries",
            token,
            params={"id": f"eq.{entry_id}", "user_id": f"eq.{user_id}"},
            prefer="return=representation",
        )
        if resp.status_code != 200 or not resp.json():
            return jsonify({"error": "Mood entry not found"}), 404
        return jsonify({"deleted": True, "id": entry_id})

    with get_db() as conn:
        cur = conn.execute("DELETE FROM mood_entries WHERE id = ? AND user_id = ?", (entry_id, user_id))
        if cur.rowcount == 0:
            return jsonify({"error": "Mood entry not found"}), 404
    return jsonify({"deleted": True, "id": entry_id})


# ── Journal Endpoints ─────────────────────────────────────────────────────────
@bp.route("/api/journal", methods=["GET"])
async def list_journal():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        resp = await sb_request(
            "GET",
            "journal_entries",
            token,
            params={"user_id": f"eq.{user_id}", "select": "id,date,timestamp,updated_at,title,content,mood_score,mood_emoji,tags_json", "order": "timestamp.desc"},
        )
        rows = resp.json() if resp.status_code == 200 else []
    else:
        with get_db() as conn:
            rows = [
                dict(r)
                for r in conn.execute(
                    "SELECT id, date, timestamp, updated_at, title, content, mood_score, mood_emoji, tags_json FROM journal_entries WHERE user_id = ? ORDER BY timestamp DESC",
                    (user_id,),
                ).fetchall()
            ]
    for item in rows:
        try:
            item["tags"] = json.loads(item.pop("tags_json") or "[]")
        except ValueError:
            item["tags"] = []
        item["moodScore"] = item.pop("mood_score")
        item["moodEmoji"] = item.pop("mood_emoji")
        item["updatedAt"] = item.pop("updated_at")
    return jsonify(rows)


@bp.route("/api/journal", methods=["POST"])
async def create_journal():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    data = await request.get_json(silent=True) or {}
    entry_id = (data.get("id") or str(uuid.uuid4())).strip()
    now = int(data.get("timestamp") or time.time() * 1000)
    updated_at = int(data.get("updatedAt") or now)
    date_str = (data.get("date") or "").strip()
    if not date_str:
        return jsonify({"error": "date is required"}), 400
    title = (data.get("title") or "Untitled Entry").strip()
    content = data.get("content") or ""
    mood_score = data.get("moodScore")
    mood_emoji = data.get("moodEmoji")
    tags = data.get("tags") or []

    if HOSTED_MODE and token:
        await sb_request(
            "POST",
            "journal_entries",
            token,
            json_body={
                "id": entry_id,
                "user_id": user_id,
                "date": date_str,
                "timestamp": now,
                "updated_at": updated_at,
                "title": title,
                "content": content,
                "mood_score": mood_score,
                "mood_emoji": mood_emoji,
                "tags_json": json.dumps(tags),
            },
            prefer="resolution=ignore-duplicates,return=minimal",
        )
    else:
        with get_db() as conn:
            conn.execute(
                """
                INSERT OR IGNORE INTO journal_entries (id, user_id, date, timestamp, updated_at, title, content, mood_score, mood_emoji, tags_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (entry_id, user_id, date_str, now, updated_at, title, content, mood_score, mood_emoji, json.dumps(tags)),
            )
    return jsonify({"id": entry_id, "date": date_str, "timestamp": now, "updatedAt": updated_at, "title": title, "content": content, "moodScore": mood_score, "moodEmoji": mood_emoji, "tags": tags}), 201


@bp.route("/api/journal/<entry_id>", methods=["PUT"])
async def update_journal(entry_id: str):
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    data = await request.get_json(silent=True) or {}
    now = int(time.time() * 1000)

    if HOSTED_MODE and token:
        g = await sb_request("GET", "journal_entries", token, params={"id": f"eq.{entry_id}", "user_id": f"eq.{user_id}"})
        rows = g.json() if g.status_code == 200 else []
        if not rows:
            return jsonify({"error": "Journal entry not found"}), 404
        existing = rows[0]
        title = (data.get("title") if "title" in data else existing["title"]) or "Untitled Entry"
        content = data.get("content") if "content" in data else existing["content"]
        mood_score = data.get("moodScore") if "moodScore" in data else existing["mood_score"]
        mood_emoji = data.get("moodEmoji") if "moodEmoji" in data else existing["mood_emoji"]
        tags = data.get("tags") if "tags" in data else json.loads(existing["tags_json"] or "[]")
        await sb_request(
            "PATCH",
            "journal_entries",
            token,
            params={"id": f"eq.{entry_id}", "user_id": f"eq.{user_id}"},
            json_body={
                "title": title,
                "content": content,
                "mood_score": mood_score,
                "mood_emoji": mood_emoji,
                "tags_json": json.dumps(tags),
                "updated_at": now,
            },
            prefer="return=minimal",
        )
        return jsonify({"id": entry_id, "date": existing["date"], "timestamp": existing["timestamp"], "updatedAt": now, "title": title, "content": content, "moodScore": mood_score, "moodEmoji": mood_emoji, "tags": tags})

    with get_db() as conn:
        existing = conn.execute("SELECT * FROM journal_entries WHERE id = ? AND user_id = ?", (entry_id, user_id)).fetchone()
        if not existing:
            return jsonify({"error": "Journal entry not found"}), 404
        title = (data.get("title") if "title" in data else existing["title"]) or "Untitled Entry"
        content = data.get("content") if "content" in data else existing["content"]
        mood_score = data.get("moodScore") if "moodScore" in data else existing["mood_score"]
        mood_emoji = data.get("moodEmoji") if "moodEmoji" in data else existing["mood_emoji"]
        tags = data.get("tags") if "tags" in data else json.loads(existing["tags_json"] or "[]")
        conn.execute(
            """
            UPDATE journal_entries
            SET title = ?, content = ?, mood_score = ?, mood_emoji = ?, tags_json = ?, updated_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (title, content, mood_score, mood_emoji, json.dumps(tags), now, entry_id, user_id),
        )
    return jsonify({"id": entry_id, "date": existing["date"], "timestamp": existing["timestamp"], "updatedAt": now, "title": title, "content": content, "moodScore": mood_score, "moodEmoji": mood_emoji, "tags": tags})


@bp.route("/api/journal/<entry_id>", methods=["DELETE"])
async def delete_journal(entry_id: str):
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        resp = await sb_request("DELETE", "journal_entries", token, params={"id": f"eq.{entry_id}", "user_id": f"eq.{user_id}"}, prefer="return=representation")
        if resp.status_code != 200 or not resp.json():
            return jsonify({"error": "Journal entry not found"}), 404
        return jsonify({"deleted": True, "id": entry_id})

    with get_db() as conn:
        cur = conn.execute("DELETE FROM journal_entries WHERE id = ? AND user_id = ?", (entry_id, user_id))
        if cur.rowcount == 0:
            return jsonify({"error": "Journal entry not found"}), 404
    return jsonify({"deleted": True, "id": entry_id})


# ── Your Music Endpoints ──────────────────────────────────────────────────────
@bp.route("/api/music/tracks", methods=["GET"])
async def list_music_tracks():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        t_resp = await sb_request(
            "GET",
            "music_tracks",
            token,
            params={"user_id": f"eq.{user_id}", "select": "id,title,category,duration,filename,mime_type,created_at", "order": "created_at.desc"},
        )
        f_resp = await sb_request("GET", "music_favorites", token, params={"user_id": f"eq.{user_id}", "select": "track_id"})
        tracks = t_resp.json() if t_resp.status_code == 200 else []
        favorites = [r["track_id"] for r in (f_resp.json() if f_resp.status_code == 200 else [])]
        uploaded = []
        for t in tracks:
            signed_url = await sb_signed_music_url(t["filename"], token)
            uploaded.append(
                {
                    "id": t["id"],
                    "title": t["title"],
                    "category": t["category"],
                    "duration": t["duration"],
                    "mimeType": t["mime_type"],
                    "createdAt": t["created_at"],
                    "url": signed_url,
                    "source": "uploaded",
                }
            )
        return jsonify({"uploaded": uploaded, "favorites": favorites})

    with get_db() as conn:
        tracks = conn.execute(
            "SELECT id, title, category, duration, mime_type, created_at FROM music_tracks WHERE user_id = ? ORDER BY created_at DESC",
            (user_id,),
        ).fetchall()
        fav_rows = conn.execute("SELECT track_id FROM music_favorites WHERE user_id = ?", (user_id,)).fetchall()
    favorites = [f["track_id"] for f in fav_rows]
    uploaded = [
        {
            "id": t["id"],
            "title": t["title"],
            "category": t["category"],
            "duration": t["duration"],
            "mimeType": t["mime_type"],
            "createdAt": t["created_at"],
            "url": f"/api/music/file/{t['id']}?uid={user_id}",
            "source": "uploaded",
        }
        for t in tracks
    ]
    return jsonify({"uploaded": uploaded, "favorites": favorites})


@bp.route("/api/music/tracks", methods=["POST"])
async def upload_music_track():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    files = await request.files
    form = await request.form
    audio = files.get("file")
    if not audio or not audio.filename:
        return jsonify({"error": "No audio file provided"}), 400

    ext = Path(audio.filename).suffix.lower()
    if ext not in ALLOWED_AUDIO_EXTS:
        return jsonify({"error": "Unsupported audio format. Please upload MP3, WAV, or OGG."}), 400

    raw_bytes = audio.read()
    if len(raw_bytes) > MAX_AUDIO_BYTES:
        return jsonify({"error": "Audio file exceeds 25 MB limit."}), 400

    track_id = f"up_{uuid.uuid4().hex[:12]}"
    title = (form.get("title") or Path(audio.filename).stem).strip()[:100] or "Untitled Track"
    category = (form.get("category") or "Relaxation").strip()
    try:
        duration = float(form.get("duration") or 0)
    except ValueError:
        duration = 0.0
    mime_type = audio.mimetype or mimetypes.guess_type(audio.filename)[0] or "audio/mpeg"
    now = int(time.time() * 1000)

    if HOSTED_MODE and token:
        object_path = f"{user_id}/{track_id}{ext}"
        async with httpx.AsyncClient(timeout=60.0) as client:
            up_resp = await client.post(
                f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_MUSIC_BUCKET}/{quote(object_path, safe='/')}",
                headers={
                    "apikey": SUPABASE_ANON_KEY,
                    "Authorization": f"Bearer {token}",
                    "Content-Type": mime_type,
                },
                content=raw_bytes,
            )
        if up_resp.status_code not in (200, 201):
            return jsonify({"error": "Failed to upload audio to private cloud storage."}), 502

        db_resp = await sb_request(
            "POST",
            "music_tracks",
            token,
            json_body={
                "id": track_id,
                "user_id": user_id,
                "title": title,
                "category": category,
                "duration": duration,
                "filename": object_path,
                "mime_type": mime_type,
                "created_at": now,
            },
            prefer="return=minimal",
        )
        if db_resp.status_code not in (200, 201):
            return jsonify({"error": "Failed to save track metadata."}), 502

        signed_url = await sb_signed_music_url(object_path, token)
        return jsonify({"id": track_id, "title": title, "category": category, "duration": duration, "mimeType": mime_type, "createdAt": now, "url": signed_url, "source": "uploaded"}), 201

    safe_filename = f"{user_id}_{track_id}{ext}"
    (MUSIC_UPLOAD_DIR / safe_filename).write_bytes(raw_bytes)
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO music_tracks (id, user_id, title, category, duration, filename, mime_type, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (track_id, user_id, title, category, duration, safe_filename, mime_type, now),
        )
    return jsonify({"id": track_id, "title": title, "category": category, "duration": duration, "mimeType": mime_type, "createdAt": now, "url": f"/api/music/file/{track_id}?uid={user_id}", "source": "uploaded"}), 201


@bp.route("/api/music/file/<track_id>", methods=["GET"])
async def serve_music_file(track_id: str):
    if HOSTED_MODE:
        user_id, token = await resolve_user_context()
        if not user_id or not token:
            return jsonify({"error": "Authentication required"}), 401
        resp = await sb_request("GET", "music_tracks", token, params={"id": f"eq.{track_id}", "user_id": f"eq.{user_id}", "select": "filename"})
        rows = resp.json() if resp.status_code == 200 else []
        if not rows:
            return jsonify({"error": "Track not found"}), 404
        return jsonify({"url": await sb_signed_music_url(rows[0]["filename"], token)})

    raw_uid = (request.args.get("uid") or request.headers.get("X-User-Id") or "default").strip()
    user_id = re.sub(r"[^a-zA-Z0-9_-]", "", raw_uid)[:64] or "default"
    with get_db() as conn:
        row = conn.execute("SELECT filename, mime_type FROM music_tracks WHERE id = ? AND user_id = ?", (track_id, user_id)).fetchone()
    if not row:
        return jsonify({"error": "Track not found"}), 404
    file_path = MUSIC_UPLOAD_DIR / row["filename"]
    if not file_path.exists():
        return jsonify({"error": "Audio file missing on disk"}), 404
    return await send_file(file_path, mimetype=row["mime_type"], conditional=True)


@bp.route("/api/music/tracks/<track_id>", methods=["DELETE"])
async def delete_music_track(track_id: str):
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        resp = await sb_request("DELETE", "music_tracks", token, params={"id": f"eq.{track_id}", "user_id": f"eq.{user_id}"}, prefer="return=representation")
        rows = resp.json() if resp.status_code == 200 else []
        if not rows:
            return jsonify({"error": "Track not found"}), 404
        object_path = rows[0]["filename"]
        async with httpx.AsyncClient(timeout=20.0) as client:
            await client.delete(
                f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_MUSIC_BUCKET}/{quote(object_path, safe='/')}",
                headers=sb_headers(token),
            )
        await sb_request("DELETE", "music_favorites", token, params={"user_id": f"eq.{user_id}", "track_id": f"eq.{track_id}"}, prefer="return=minimal")
        return jsonify({"deleted": True, "id": track_id})

    with get_db() as conn:
        row = conn.execute("SELECT filename FROM music_tracks WHERE id = ? AND user_id = ?", (track_id, user_id)).fetchone()
        if not row:
            return jsonify({"error": "Track not found"}), 404
        conn.execute("DELETE FROM music_tracks WHERE id = ? AND user_id = ?", (track_id, user_id))
        conn.execute("DELETE FROM music_favorites WHERE user_id = ? AND track_id = ?", (user_id, track_id))
    file_path = MUSIC_UPLOAD_DIR / row["filename"]
    if file_path.exists():
        file_path.unlink(missing_ok=True)
    return jsonify({"deleted": True, "id": track_id})


@bp.route("/api/music/favorites/<track_id>", methods=["POST"])
async def toggle_music_favorite(track_id: str):
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        chk = await sb_request("GET", "music_favorites", token, params={"user_id": f"eq.{user_id}", "track_id": f"eq.{track_id}"})
        exists = bool(chk.status_code == 200 and chk.json())
        if exists:
            await sb_request("DELETE", "music_favorites", token, params={"user_id": f"eq.{user_id}", "track_id": f"eq.{track_id}"}, prefer="return=minimal")
            return jsonify({"track_id": track_id, "favorite": False})
        await sb_request("POST", "music_favorites", token, json_body={"user_id": user_id, "track_id": track_id}, prefer="return=minimal")
        return jsonify({"track_id": track_id, "favorite": True})

    with get_db() as conn:
        exists = conn.execute("SELECT 1 FROM music_favorites WHERE user_id = ? AND track_id = ?", (user_id, track_id)).fetchone()
        if exists:
            conn.execute("DELETE FROM music_favorites WHERE user_id = ? AND track_id = ?", (user_id, track_id))
            is_fav = False
        else:
            conn.execute("INSERT INTO music_favorites (user_id, track_id) VALUES (?, ?)", (user_id, track_id))
            is_fav = True
    return jsonify({"track_id": track_id, "favorite": is_fav})


@bp.route("/api/music/playlists", methods=["GET"])
async def list_playlists():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        resp = await sb_request(
            "GET",
            "playlists",
            token,
            params={"user_id": f"eq.{user_id}", "select": "id,name,track_ids_json,created_at,updated_at", "order": "updated_at.desc"},
        )
        rows = resp.json() if resp.status_code == 200 else []
    else:
        with get_db() as conn:
            rows = [
                dict(r)
                for r in conn.execute(
                    "SELECT id, name, track_ids_json, created_at, updated_at FROM playlists WHERE user_id = ? ORDER BY updated_at DESC",
                    (user_id,),
                ).fetchall()
            ]
    for item in rows:
        try:
            item["trackIds"] = json.loads(item.pop("track_ids_json") or "[]")
        except ValueError:
            item["trackIds"] = []
    return jsonify(rows)


@bp.route("/api/music/playlists", methods=["POST"])
async def create_playlist():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    data = await request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()[:60]
    if not name:
        return jsonify({"error": "Playlist name is required"}), 400
    track_ids = data.get("trackIds") or []
    pl_id = f"pl_{uuid.uuid4().hex[:10]}"
    now = int(time.time() * 1000)

    if HOSTED_MODE and token:
        await sb_request(
            "POST",
            "playlists",
            token,
            json_body={"id": pl_id, "user_id": user_id, "name": name, "track_ids_json": json.dumps(track_ids), "created_at": now, "updated_at": now},
            prefer="return=minimal",
        )
    else:
        with get_db() as conn:
            conn.execute(
                "INSERT INTO playlists (id, user_id, name, track_ids_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                (pl_id, user_id, name, json.dumps(track_ids), now, now),
            )
    return jsonify({"id": pl_id, "name": name, "trackIds": track_ids, "created_at": now, "updated_at": now}), 201


@bp.route("/api/music/playlists/<pl_id>", methods=["PATCH"])
async def update_playlist(pl_id: str):
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    data = await request.get_json(silent=True) or {}
    now = int(time.time() * 1000)

    if HOSTED_MODE and token:
        g = await sb_request("GET", "playlists", token, params={"id": f"eq.{pl_id}", "user_id": f"eq.{user_id}"})
        rows = g.json() if g.status_code == 200 else []
        if not rows:
            return jsonify({"error": "Playlist not found"}), 404
        row = rows[0]
        name = (data.get("name") or row["name"]).strip()[:60] or row["name"]
        track_ids = data.get("trackIds") if "trackIds" in data else json.loads(row["track_ids_json"] or "[]")
        await sb_request(
            "PATCH",
            "playlists",
            token,
            params={"id": f"eq.{pl_id}", "user_id": f"eq.{user_id}"},
            json_body={"name": name, "track_ids_json": json.dumps(track_ids), "updated_at": now},
            prefer="return=minimal",
        )
        return jsonify({"id": pl_id, "name": name, "trackIds": track_ids, "created_at": row["created_at"], "updated_at": now})

    with get_db() as conn:
        row = conn.execute("SELECT * FROM playlists WHERE id = ? AND user_id = ?", (pl_id, user_id)).fetchone()
        if not row:
            return jsonify({"error": "Playlist not found"}), 404
        name = (data.get("name") or row["name"]).strip()[:60] or row["name"]
        track_ids = data.get("trackIds") if "trackIds" in data else json.loads(row["track_ids_json"] or "[]")
        conn.execute(
            "UPDATE playlists SET name = ?, track_ids_json = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (name, json.dumps(track_ids), now, pl_id, user_id),
        )
    return jsonify({"id": pl_id, "name": name, "trackIds": track_ids, "created_at": row["created_at"], "updated_at": now})


@bp.route("/api/music/playlists/<pl_id>", methods=["DELETE"])
async def delete_playlist(pl_id: str):
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        resp = await sb_request("DELETE", "playlists", token, params={"id": f"eq.{pl_id}", "user_id": f"eq.{user_id}"}, prefer="return=representation")
        if resp.status_code != 200 or not resp.json():
            return jsonify({"error": "Playlist not found"}), 404
        return jsonify({"deleted": True, "id": pl_id})

    with get_db() as conn:
        cur = conn.execute("DELETE FROM playlists WHERE id = ? AND user_id = ?", (pl_id, user_id))
        if cur.rowcount == 0:
            return jsonify({"error": "Playlist not found"}), 404
    return jsonify({"deleted": True, "id": pl_id})


# ── Clear All User Data (for Settings) ────────────────────────────────────────
@bp.route("/api/user-data", methods=["DELETE"])
async def clear_user_data():
    user_id, token = await resolve_user_context()
    if not user_id:
        return jsonify({"error": "Authentication required"}), 401

    if HOSTED_MODE and token:
        t_resp = await sb_request("GET", "music_tracks", token, params={"user_id": f"eq.{user_id}", "select": "filename"})
        tracks = t_resp.json() if t_resp.status_code == 200 else []
        async with httpx.AsyncClient(timeout=20.0) as client:
            for t in tracks:
                await client.delete(
                    f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_MUSIC_BUCKET}/{quote(t['filename'], safe='/')}",
                    headers=sb_headers(token),
                )
        for tbl in ("conversations", "mood_entries", "journal_entries", "music_tracks", "music_favorites", "playlists"):
            await sb_request("DELETE", tbl, token, params={"user_id": f"eq.{user_id}"}, prefer="return=minimal")
        return jsonify({"cleared": True})

    with get_db() as conn:
        tracks = conn.execute("SELECT filename FROM music_tracks WHERE user_id = ?", (user_id,)).fetchall()
        conn.execute("DELETE FROM conversations WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM mood_entries WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM journal_entries WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM music_tracks WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM music_favorites WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM playlists WHERE user_id = ?", (user_id,))
    for t in tracks:
        (MUSIC_UPLOAD_DIR / t["filename"]).unlink(missing_ok=True)
    return jsonify({"cleared": True})


# ── App Factory ───────────────────────────────────────────────────────────────
def create_app() -> Quart:
    init_db()
    app = Quart(__name__)
    app.register_blueprint(bp)

    allowed_origins = [o.strip() for o in os.getenv("ALLOWED_ORIGIN", "http://localhost:5173,http://127.0.0.1:5173").split(",") if o.strip()]
    if allowed_origins:
        logger.info("CORS enabled for: %s", allowed_origins)
        cors(
            app,
            allow_origin=allowed_origins,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Content-Type", "Authorization", "X-User-Id"],
        )

    logging.basicConfig(level=logging.WARNING)
    app.logger.setLevel(os.getenv("APP_LOG_LEVEL", "INFO"))
    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.getenv("PORT", 50505))
    logger.info("Starting MindEase (%s) on port %d | AI=%s", "hosted" if HOSTED_MODE else "local", port, AI_BACKEND_MODE)
    app.run(host="0.0.0.0", port=port, debug=False)
