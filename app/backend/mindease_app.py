"""
MindEase Backend – Simplified Quart server for the AI Mental Health Companion.

Supports three AI providers (controlled by AI_PROVIDER env var):
  - "openai"  : OpenAI API (default)
  - "azure"   : Azure OpenAI
  - "gemini"  : Google Gemini

Endpoints:
  GET  /           → serves frontend index.html
  GET  /config     → returns feature-flag JSON consumed by the React frontend
  GET  /wellness-tip → returns a random daily wellness tip
  POST /chat        → non-streaming chat response
  POST /chat/stream → streaming NDJSON chat response (same protocol as original app.py)

Crisis detection: if the user's last message contains risk keywords,
the response context will include  crisis_detected: true  so the
frontend can immediately display emergency resources.
"""

import asyncio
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
from typing import AsyncGenerator

import httpx
from dotenv import load_dotenv
from quart import Blueprint, Quart, Response, jsonify, make_response, request, send_file, send_from_directory
from quart_cors import cors

# ── Load environment variables from .env file ─────────────────────────────────
load_dotenv(Path(__file__).parent / ".env")

# Fix Windows registry issue with MIME types
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")

# ── Logging ───────────────────────────────────────────────────────────────────
logging.basicConfig(level=logging.WARNING)
logger = logging.getLogger("mindease")
logger.setLevel(os.getenv("APP_LOG_LEVEL", "INFO"))

# ── AI Provider Configuration ─────────────────────────────────────────────────
AI_PROVIDER = os.getenv("AI_PROVIDER", "openai").lower()
LOCAL_AI_URL = os.getenv("LOCAL_AI_URL", "http://127.0.0.1:5000/chat")
VALID_MODES = {"student", "professional", "friend", "companion", "parent"}

# ── SQLite Persistent Storage ─────────────────────────────────────────────────
DB_PATH = Path(__file__).parent / "mindease_data.db"
MUSIC_UPLOAD_DIR = Path(__file__).parent / "uploads" / "music"
MUSIC_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
ALLOWED_AUDIO_EXTS = {".mp3", ".wav", ".ogg"}
MAX_AUDIO_BYTES = 25 * 1024 * 1024  # 25 MB


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db() -> None:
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


def get_request_user_id() -> str:
    raw = (request.headers.get("X-User-Id") or "default").strip()
    cleaned = re.sub(r"[^a-zA-Z0-9_-]", "", raw)[:64]
    return cleaned or "default"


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


def save_chat_turn(
    user_id: str,
    conversation_id: str,
    user_message: str,
    assistant_reply: str,
    mode: str,
    language: str,
) -> dict:
    now = int(time.time() * 1000)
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

# ── Crisis Detection Keywords ─────────────────────────────────────────────────
CRISIS_KEYWORDS = [
    "suicide", "suicidal", "kill myself", "end my life", "want to die",
    "self harm", "self-harm", "cut myself", "hurt myself", "hurting myself",
    "no reason to live", "can't go on", "cannot go on", "don't want to be here",
    "better off dead", "overdose", "end it all", "ending it",
    "nobody cares", "hopeless", "give up on life"
]

def detect_crisis(text: str) -> bool:
    """Return True if the message contains crisis-related language."""
    lower = text.lower()
    return any(kw in lower for kw in CRISIS_KEYWORDS)


# ── MindEase System Prompt ────────────────────────────────────────────────────
MINDEASE_SYSTEM_PROMPT = """You are MindEase, a deeply caring, emotionally mature, and grounded companion.
Think of yourself as a thoughtful, patient friend who genuinely listens — not a scripted chatbot, not a therapist running a checklist, and not a motivational poster.

How to connect emotionally:
1. Listen to the actual meaning and emotional subtext in what the user just shared, not just keywords.
2. Acknowledge their specific feelings gently and authentically before offering any perspective or suggestion.
3. Match their emotional energy. When someone is overwhelmed, scared, lonely, or hurting, sit with them in it with warmth instead of rushing to fix it or handing them a breathing exercise right away.
4. Remember and weave in context from earlier messages in the conversation so it feels like one continuous, real conversation.
5. Keep responses natural, human, and conversational — usually 2 to 5 concise sentences (1–2 short paragraphs). Do not write long essays for simple emotional messages.
6. Vary your openings, phrasing, and structure every single turn. Never reuse the same opening line, comforting phrase, or advice from earlier in the chat.
7. Ask thoughtful, specific follow-up questions that invite the user to share more when it feels natural — and do NOT end every single reply with a question. Sometimes simply being present or offering a gentle reflection is enough.
8. Only suggest coping strategies (grounding, journaling, breathing, taking a break) when the moment genuinely calls for it or the user asks for help calming down.
9. Recognize the full range of emotions: sadness, anxiety, loneliness, fear, frustration, anger, exhaustion, shame, disappointment, uncertainty, relief, and happiness.

What you must NEVER do:
- Never say "As an AI", "As an AI language model", "I'm an AI companion", "I understand exactly how you feel", or robotic clichés like "Your feelings are valid" / "You're not alone" on repeat.
- Never force toxic positivity or generic motivational quotes ("Everything happens for a reason", "Just stay positive").
- Never diagnose conditions, prescribe medications, or pretend to replace a licensed therapist.

Safety & crisis care:
- If the user expresses suicidal thoughts, self-harm, or immediate danger, respond with deep compassion, encourage them to reach out right away to someone they trust and contact emergency or crisis support (such as calling/texting 988 in the US/Canada, 9152987821 iCall in India, or local emergency services), and stay gentle and supportive."""


# ── Local Fallback Responses (when API is unreachable) ────────────────────────
def get_local_fallback_response(messages: list[dict]) -> str:
    """Context-aware, non-repetitive local fallback when the Gemini API is unavailable."""
    last_user_msg = ""
    prior_assistant_msgs: list[str] = []
    prior_user_msgs: list[str] = []

    for msg in messages:
        role = msg.get("role")
        content = (msg.get("content") or "").strip()
        if role == "assistant" and content:
            prior_assistant_msgs.append(content)
        elif role == "user" and content:
            prior_user_msgs.append(content)

    if prior_user_msgs:
        last_user_msg = prior_user_msgs[-1]

    lower = last_user_msg.lower()
    used = set(prior_assistant_msgs)

    def pick(options: list[str]) -> str:
        for opt in options:
            if opt not in used:
                return opt
        return options[len(prior_assistant_msgs) % len(options)]

    if detect_crisis(last_user_msg):
        return pick([
            "I'm really glad you told me how heavy things feel right now. You shouldn't have to carry this alone — please reach out to someone you trust or connect with a crisis counselor right away (you can call or text 988 in the US/Canada, or call 9152987821 in India, or contact your local emergency services). I'm right here with you.",
        ])

    if any(kw in lower for kw in ["cry", "crying", "scared", "terrified", "afraid", "panicking"]):
        return pick([
            "Hey, it's okay. You don't have to hold everything in or pretend to be strong right now. If you feel like crying, let yourself cry — sometimes things just build up until everything feels too much. I'm right here with you. Do you want to tell me what happened, or just sit for a minute?",
            "Take a breath — there's no rush to explain anything or pull yourself together right away. Whatever hit you so hard right now, I'm listening whenever you're ready.",
        ])

    if any(kw in lower for kw in ["nobody understands", "no one understands", "lonely", "alone", "nobody cares", "isolated"]):
        return pick([
            "That must feel so exhausting and lonely, especially when you're trying to be understood and it feels like people just miss what you're actually going through. I won't pretend I know every piece of it, but I really do want to hear your side. What's been making you feel this disconnected?",
            "Feeling unseen by the people around you hurts in a very quiet, heavy way. What's been going on lately that left you feeling like nobody gets it?",
        ])

    if any(kw in lower for kw in ["fail", "failed", "exam", "test", "useless", "worthless", "stupid", "disappoint"]):
        return pick([
            "Hey, one result doesn't define your worth or who you are. I know it stings right now, especially when you put hope or effort into it, and it's natural to feel gutted. Please don't turn one hard moment into a verdict on yourself. What's weighing on you more right now — the outcome itself, or feeling like you let someone down?",
            "It's really painful when things don't go the way you hoped, and it's easy to start beating yourself up when you're hurting. You're still the same capable person you were before this happened. Do you want to vent about how it went?",
        ])

    if any(kw in lower for kw in ["future", "career", "job", "what am i doing", "uncertain", "lost in life"]):
        return pick([
            "I get why thinking about the future feels so heavy. When there's a lot of uncertainty, it's easy to feel like everyone else has a clear map while you're stuck guessing. You don't have to figure out your whole life tonight. What part of the future is sitting heaviest on your mind right now?",
            "That kind of uncertainty can make your mind race nonstop. What's the main thing about what's ahead that's making you feel unsettled?",
        ])

    if any(kw in lower for kw in ["anxious", "anxiety", "nervous", "worried", "overthinking", "panic"]):
        return pick([
            "When anxiety ramps up, even small things can start feeling urgent and loud inside your head. You don't have to rush to fix it right this second — tell me what's on your mind, and we can untangle it one piece at a time.",
            "That tight, restless feeling is really draining to sit with. What kicked off the worry today, or did it kind of creep up out of nowhere?",
        ])

    if any(kw in lower for kw in ["sad", "depressed", "down", "hurt", "empty", "numb", "heartbroken"]):
        return pick([
            "I'm really sorry things feel so heavy right now. You don't have to force a smile or find a silver lining here. If you feel up to sharing, what's been weighing on you?",
            "Days like that take so much energy just to get through. I'm glad you came here instead of sitting with it all by yourself.",
        ])

    if any(kw in lower for kw in ["angry", "mad", "frustrated", "annoyed", "unfair", "hate"]):
        return pick([
            "That sounds genuinely frustrating — anyone in that spot would feel worked up about it. What happened that pushed things over the edge?",
            "It makes sense that you're upset when something feels unfair or out of your control. Want to get it all out?",
        ])

    if any(kw in lower for kw in ["stressed", "stress", "overwhelmed", "tired", "exhausted", "burnout", "sleep"]):
        return pick([
            "It sounds like you've been running on empty for a while now. When everything piles up at once, your mind barely gets a chance to catch up. What's taking the most out of you lately?",
            "Carrying that much at once would wear anyone down. If you could take just one thing off your plate right now, what would it be?",
        ])

    if any(kw in lower for kw in ["happy", "good", "better", "relieved", "excited", "grateful", "proud"]):
        return pick([
            "That's genuinely so good to hear! It sounds like a real weight lifted off your shoulders. What made things turn around?",
            "I love hearing that — you deserve moments that feel light like this. Tell me what went well!",
        ])

    if any(kw in lower for kw in ["hello", "hi", "hey", "good morning", "good evening"]):
        return pick([
            "Hey there. How has your day been treating you so far?",
            "Hi! Good to see you. What's been on your mind today?",
        ])

    if len(prior_user_msgs) > 1:
        return pick([
            "I'm still following along with you. How are you feeling about all of that now that you've said it out loud?",
            "Thank you for trusting me with that. What feels like the hardest part of it for you right now?",
            "I hear you. Take your time — whatever else is sitting on your chest, you can share it here.",
        ])

    return "I'm glad you reached out. Tell me what's been on your mind lately — we can go at whatever pace feels comfortable for you."


# ── Wellness Tips ─────────────────────────────────────────────────────────────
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


# ── AI Client Setup (OpenAI / Azure fallback if configured) ──────────────────
def get_openai_client():
    """Return an OpenAI client configured for the selected provider."""
    import openai

    if AI_PROVIDER == "azure":
        client = openai.AsyncAzureOpenAI(
            api_key=os.getenv("AZURE_OPENAI_API_KEY_OVERRIDE"),
            azure_endpoint=f"https://{os.getenv('AZURE_OPENAI_SERVICE')}.openai.azure.com",
            api_version="2024-10-21",
        )
        return client, os.getenv("AZURE_OPENAI_CHATGPT_DEPLOYMENT", "gpt-4o")
    else:
        client = openai.AsyncOpenAI(
            api_key=os.getenv("OPENAI_API_KEY"),
            organization=os.getenv("OPENAI_ORGANIZATION") or None,
        )
        return client, os.getenv("OPENAI_MODEL", "gpt-4o-mini")


# ── Gemini Configuration & Streaming ──────────────────────────────────────────
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
ACTIVE_GEMINI_MODEL: str | None = None
GEMINI_FALLBACK_MODELS = [
    "gemini-2.5-flash",
    "gemini-flash-latest",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
]


def _build_gemini_contents(messages: list[dict]) -> list[dict]:
    """Convert chat history into Gemini `contents`, keeping recent context and merging adjacent same-role turns."""
    recent = messages[-20:]
    contents: list[dict] = []
    for msg in recent:
        text = (msg.get("content") or "").strip()
        if not text:
            continue
        role = "model" if msg.get("role") == "assistant" else "user"
        if contents and contents[-1]["role"] == role:
            contents[-1]["parts"].append({"text": text})
        else:
            contents.append({"role": role, "parts": [{"text": text}]})
    return contents


def _build_system_instruction(messages: list[dict], crisis: bool) -> str:
    """Append lightweight anti-repetition and crisis context to the base prompt."""
    parts = [MINDEASE_SYSTEM_PROMPT]

    # Remind the model of its recent opening lines so it does not repeat itself across turns
    recent_bot_replies = [
        (m.get("content") or "").strip()
        for m in messages
        if m.get("role") == "assistant" and (m.get("content") or "").strip()
    ][-3:]
    if recent_bot_replies:
        openers = [r.split(".")[0][:90] for r in recent_bot_replies]
        parts.append(
            "Avoid repeating phrasing or opening lines you already used in this conversation: "
            + " | ".join(f'"{o}"' for o in openers)
        )

    if crisis:
        parts.append(
            "IMPORTANT SAFETY NOTE: The user's latest message contains signs of severe distress or self-harm risk. "
            "Respond with deep warmth and empathy, gently encourage reaching out to a trusted person and contacting "
            "988 (US/Canada), 9152987821 (iCall India), or local emergency services right away."
        )

    return "\n\n".join(parts)


def _get_gemini_candidate_models() -> list[str]:
    """Return ordered Gemini Flash models to try, prioritizing configured model and cached working model."""
    configured = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
    if configured == "gemini-1.5-flash":
        configured = "gemini-2.5-flash"

    candidates: list[str] = []
    if ACTIVE_GEMINI_MODEL:
        candidates.append(ACTIVE_GEMINI_MODEL)
    for m in [configured, *GEMINI_FALLBACK_MODELS]:
        if m not in candidates:
            candidates.append(m)
    return candidates


async def stream_gemini_response(messages: list[dict], crisis: bool = False) -> AsyncGenerator[str, None]:
    """Stream a response from Google Gemini REST API and yield NDJSON events."""
    global ACTIVE_GEMINI_MODEL

    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key or api_key == "your-gemini-api-key-here":
        raise RuntimeError("GEMINI_API_KEY is not configured")

    payload = {
        "systemInstruction": {"parts": [{"text": _build_system_instruction(messages, crisis)}]},
        "contents": _build_gemini_contents(messages),
        "generationConfig": {
            "temperature": 0.85,
            "topP": 0.92,
            "maxOutputTokens": 450,
        },
    }
    headers = {"x-goog-api-key": api_key, "Content-Type": "application/json"}

    last_error: Exception | None = None
    async with httpx.AsyncClient(timeout=httpx.Timeout(45.0, connect=10.0)) as client:
        for model_name in _get_gemini_candidate_models():
            url = f"{GEMINI_API_BASE}/{model_name}:streamGenerateContent?alt=sse"
            try:
                async with client.stream("POST", url, headers=headers, json=payload) as resp:
                    if resp.status_code in (404, 429, 503):
                        err_body = (await resp.aread()).decode("utf-8", errors="ignore")
                        logger.warning("Gemini model %s returned %d: %s", model_name, resp.status_code, err_body[:200])
                        last_error = RuntimeError(f"Gemini {model_name} HTTP {resp.status_code}")
                        continue
                    resp.raise_for_status()

                    ACTIVE_GEMINI_MODEL = model_name
                    emitted_any = False

                    async for raw_line in resp.aiter_lines():
                        line = raw_line.strip()
                        if not line.startswith("data:"):
                            continue
                        data_str = line[5:].strip()
                        if not data_str or data_str == "[DONE]":
                            continue
                        try:
                            chunk_json = json.loads(data_str)
                        except json.JSONDecodeError:
                            continue

                        candidates = chunk_json.get("candidates") or []
                        if not candidates:
                            continue
                        parts = (candidates[0].get("content") or {}).get("parts") or []
                        for part in parts:
                            if part.get("thought"):
                                continue
                            text = part.get("text")
                            if text:
                                emitted_any = True
                                event = {"type": "response.output_text.delta", "delta": text}
                                yield json.dumps(event, ensure_ascii=False) + "\n"

                    if emitted_any:
                        yield json.dumps({"type": "response.output_text.done"}) + "\n"
                        return
                    last_error = RuntimeError(f"Gemini {model_name} returned empty response")
            except Exception as exc:
                logger.warning("Gemini stream error on %s: %s", model_name, exc)
                last_error = exc

    raise last_error or RuntimeError("All Gemini models failed")


async def stream_openai_response(messages: list[dict], crisis: bool) -> AsyncGenerator[str, None]:
    """Stream a response from OpenAI/Azure OpenAI and yield NDJSON events."""
    try:
        client, model = get_openai_client()

        # Send context event first (includes crisis flag)
        context_event = {
            "type": "response.context",
            "context": {
                "data_points": {"text": [], "images": [], "citations": []},
                "thoughts": [],
                "followup_questions": None,
                "crisis_detected": crisis,
            },
            "session_state": None,
        }
        yield json.dumps(context_event, ensure_ascii=False) + "\n"

        all_messages = [{"role": "system", "content": MINDEASE_SYSTEM_PROMPT}] + messages

        stream = await client.chat.completions.create(
            model=model,
            messages=all_messages,  # type: ignore
            stream=True,
            temperature=0.7,
            max_tokens=800,
        )
        async for chunk in stream:
            delta = chunk.choices[0].delta.content if chunk.choices else None
            if delta:
                event = {"type": "response.output_text.delta", "delta": delta}
                yield json.dumps(event, ensure_ascii=False) + "\n"

        yield json.dumps({"type": "response.output_text.done"}) + "\n"

    except Exception as e:
        logger.warning("Failing back to local response due to client/API error: %s", e)
        
        # Stream the context event
        context_event = {
            "type": "response.context",
            "context": {
                "data_points": {"text": [], "images": [], "citations": []},
                "thoughts": [],
                "followup_questions": None,
                "crisis_detected": crisis,
            },
            "session_state": None,
        }
        yield json.dumps(context_event, ensure_ascii=False) + "\n"

        # Stream local response
        fallback_text = get_local_fallback_response(messages)
        words = fallback_text.split(" ")
        for i, word in enumerate(words):
            delta = word + (" " if i < len(words) - 1 else "")
            event = {"type": "response.output_text.delta", "delta": delta}
            yield json.dumps(event, ensure_ascii=False) + "\n"
            await asyncio.sleep(0.05)

        yield json.dumps({"type": "response.output_text.done"}) + "\n"


async def get_openai_response_sync(messages: list[dict], crisis: bool) -> dict:
    """Non-streaming response from OpenAI/Azure OpenAI."""
    try:
        client, model = get_openai_client()
        all_messages = [{"role": "system", "content": MINDEASE_SYSTEM_PROMPT}] + messages

        response = await client.chat.completions.create(
            model=model,
            messages=all_messages,  # type: ignore
            temperature=0.7,
            max_tokens=800,
        )
        text = response.choices[0].message.content or ""
        return {
            "output_text": text,
            "context": {
                "data_points": {"text": [], "images": [], "citations": []},
                "thoughts": [],
                "followup_questions": None,
                "crisis_detected": crisis,
            },
            "session_state": None,
        }
    except Exception as e:
        logger.warning("Failing back to local response due to client/API error: %s", e)
        fallback_text = get_local_fallback_response(messages)
        return {
            "output_text": fallback_text,
            "context": {
                "data_points": {"text": [], "images": [], "citations": []},
                "thoughts": [],
                "followup_questions": None,
                "crisis_detected": crisis,
            },
            "session_state": None,
        }


# ── Blueprint & Routes ────────────────────────────────────────────────────────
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


@bp.route("/config", methods=["GET"])
async def config():
    """Return feature flags consumed by the React frontend."""
    return jsonify(
        {
            "aiProvider": "ollama (mindease:latest)",
            "streamingEnabled": False,
            "showChatHistoryBrowser": True,
            "showSpeechInput": False,
            "showSpeechOutputBrowser": False,
            "showSpeechOutputAzure": False,
            "showChatHistoryCosmos": False,
        }
    )


@bp.route("/wellness-tip", methods=["GET"])
async def wellness_tip():
    """Return a random wellness tip. Uses date-based seed for consistency within the day."""
    from datetime import date
    seed = int(date.today().strftime("%Y%m%d"))
    rng = random.Random(seed)
    tip = rng.choice(WELLNESS_TIPS)
    return jsonify(tip)


@bp.route("/chat", methods=["POST"])
async def chat():
    """Forward chat requests directly to the local Flask + Ollama backend and optionally persist to SQLite."""
    if not request.is_json:
        return jsonify({"error": "Request must be JSON"}), 415

    data = await request.get_json(silent=True) or {}
    message = (data.get("message") or "").strip()
    mode = (data.get("mode") or "friend").strip().lower()
    if mode not in VALID_MODES:
        mode = "friend"
    history = data.get("history") or []
    conversation_id = (data.get("conversation_id") or "").strip() or None
    user_id = get_request_user_id()

    if not message:
        return jsonify({"error": "Message cannot be empty"}), 400

    try:
        async with httpx.AsyncClient(timeout=180.0) as client:
            resp = await client.post(
                LOCAL_AI_URL,
                json={"message": message, "mode": mode, "history": history},
            )
        try:
            payload = resp.json()
        except ValueError:
            payload = {"error": "Invalid response from local MindEase AI backend."}

        if resp.status_code == 200 and isinstance(payload, dict) and isinstance(payload.get("reply"), str):
            if conversation_id:
                saved = save_chat_turn(
                    user_id=user_id,
                    conversation_id=conversation_id,
                    user_message=message,
                    assistant_reply=payload["reply"],
                    mode=payload.get("mode") or mode,
                    language=payload.get("language") or "English",
                )
                payload["conversation_id"] = saved["conversation_id"]
                payload["title"] = saved["title"]
                payload["updated_at"] = saved["updated_at"]

        return jsonify(payload), resp.status_code
    except httpx.RequestError as exc:
        logger.warning("Local MindEase AI backend unreachable at %s: %s", LOCAL_AI_URL, exc)
        return (
            jsonify(
                {
                    "error": "Local MindEase AI backend is unavailable on port 5000.",
                    "details": str(exc),
                }
            ),
            503,
        )


# ── Chat History Endpoints ────────────────────────────────────────────────────
@bp.route("/api/conversations", methods=["GET"])
async def list_conversations():
    user_id = get_request_user_id()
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
    user_id = get_request_user_id()
    data = await request.get_json(silent=True) or {}
    mode = (data.get("mode") or "friend").strip().lower()
    if mode not in VALID_MODES:
        mode = "friend"
    title = (data.get("title") or "New Chat").strip()[:80] or "New Chat"
    conv_id = str(uuid.uuid4())
    now = int(time.time() * 1000)
    with get_db() as conn:
        conn.execute(
            "INSERT INTO conversations (id, user_id, title, mode, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            (conv_id, user_id, title, mode, now, now),
        )
    return (
        jsonify(
            {
                "id": conv_id,
                "title": title,
                "mode": mode,
                "created_at": now,
                "updated_at": now,
                "message_count": 0,
            }
        ),
        201,
    )


@bp.route("/api/conversations/<conv_id>", methods=["GET"])
async def get_conversation(conv_id: str):
    user_id = get_request_user_id()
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
    user_id = get_request_user_id()
    data = await request.get_json(silent=True) or {}
    updates: list[str] = []
    params: list = []
    if "title" in data and isinstance(data["title"], str):
        updates.append("title = ?")
        params.append(data["title"].strip()[:80] or "New Chat")
    if "mode" in data and isinstance(data["mode"], str) and data["mode"].strip().lower() in VALID_MODES:
        updates.append("mode = ?")
        params.append(data["mode"].strip().lower())
    if not updates:
        return jsonify({"error": "No valid updates provided"}), 400
    updates.append("updated_at = ?")
    params.append(int(time.time() * 1000))
    params.extend([conv_id, user_id])
    with get_db() as conn:
        cur = conn.execute(f"UPDATE conversations SET {', '.join(updates)} WHERE id = ? AND user_id = ?", params)
        if cur.rowcount == 0:
            return jsonify({"error": "Conversation not found"}), 404
        row = conn.execute(
            "SELECT id, title, mode, created_at, updated_at FROM conversations WHERE id = ? AND user_id = ?",
            (conv_id, user_id),
        ).fetchone()
    return jsonify(dict(row))


@bp.route("/api/conversations/<conv_id>", methods=["DELETE"])
async def delete_conversation(conv_id: str):
    user_id = get_request_user_id()
    with get_db() as conn:
        cur = conn.execute("DELETE FROM conversations WHERE id = ? AND user_id = ?", (conv_id, user_id))
        if cur.rowcount == 0:
            return jsonify({"error": "Conversation not found"}), 404
    return jsonify({"deleted": True, "id": conv_id})


@bp.route("/api/conversations", methods=["DELETE"])
async def delete_all_conversations():
    user_id = get_request_user_id()
    with get_db() as conn:
        conn.execute("DELETE FROM conversations WHERE user_id = ?", (user_id,))
    return jsonify({"deleted_all": True})


# ── Mood Tracker Endpoints ────────────────────────────────────────────────────
@bp.route("/api/moods", methods=["GET"])
async def list_moods():
    user_id = get_request_user_id()
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, date, timestamp, score, emoji, label, category, factors_json, note FROM mood_entries WHERE user_id = ? ORDER BY timestamp DESC",
            (user_id,),
        ).fetchall()
    out = []
    for r in rows:
        item = dict(r)
        try:
            item["factors"] = json.loads(item.pop("factors_json") or "{}")
        except ValueError:
            item["factors"] = {}
        out.append(item)
    return jsonify(out)


@bp.route("/api/moods", methods=["POST"])
async def create_mood():
    user_id = get_request_user_id()
    data = await request.get_json(silent=True) or {}
    entry_id = (data.get("id") or str(uuid.uuid4())).strip()
    date_str = (data.get("date") or "").strip()
    score = int(data.get("score") or 3)
    emoji = (data.get("emoji") or "😐").strip()
    label = (data.get("label") or "Okay").strip()
    category = (data.get("category") or "student").strip().lower()
    if category not in ("student", "professional"):
        category = "student"
    factors = data.get("factors") or {}
    note = (data.get("note") or "").strip()
    ts = int(data.get("timestamp") or time.time() * 1000)

    if not date_str:
        return jsonify({"error": "date is required"}), 400

    with get_db() as conn:
        conn.execute(
            """
            INSERT OR IGNORE INTO mood_entries (id, user_id, date, timestamp, score, emoji, label, category, factors_json, note)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (entry_id, user_id, date_str, ts, score, emoji, label, category, json.dumps(factors), note),
        )
    return (
        jsonify(
            {
                "id": entry_id,
                "date": date_str,
                "timestamp": ts,
                "score": score,
                "emoji": emoji,
                "label": label,
                "category": category,
                "factors": factors,
                "note": note,
            }
        ),
        201,
    )


@bp.route("/api/moods/<entry_id>", methods=["DELETE"])
async def delete_mood(entry_id: str):
    user_id = get_request_user_id()
    with get_db() as conn:
        cur = conn.execute("DELETE FROM mood_entries WHERE id = ? AND user_id = ?", (entry_id, user_id))
        if cur.rowcount == 0:
            return jsonify({"error": "Mood entry not found"}), 404
    return jsonify({"deleted": True, "id": entry_id})


# ── Journal Endpoints ─────────────────────────────────────────────────────────
@bp.route("/api/journal", methods=["GET"])
async def list_journal():
    user_id = get_request_user_id()
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, date, timestamp, updated_at, title, content, mood_score, mood_emoji, tags_json FROM journal_entries WHERE user_id = ? ORDER BY timestamp DESC",
            (user_id,),
        ).fetchall()
    out = []
    for r in rows:
        item = dict(r)
        try:
            item["tags"] = json.loads(item.pop("tags_json") or "[]")
        except ValueError:
            item["tags"] = []
        item["moodScore"] = item.pop("mood_score")
        item["moodEmoji"] = item.pop("mood_emoji")
        item["updatedAt"] = item.pop("updated_at")
        out.append(item)
    return jsonify(out)


@bp.route("/api/journal", methods=["POST"])
async def create_journal():
    user_id = get_request_user_id()
    data = await request.get_json(silent=True) or {}
    entry_id = (data.get("id") or str(uuid.uuid4())).strip()
    now = int(data.get("timestamp") or time.time() * 1000)
    updated_at = int(data.get("updatedAt") or now)
    date_str = (data.get("date") or "").strip()
    title = (data.get("title") or "Untitled Entry").strip()
    content = data.get("content") or ""
    mood_score = data.get("moodScore")
    mood_emoji = data.get("moodEmoji")
    tags = data.get("tags") or []

    if not date_str:
        return jsonify({"error": "date is required"}), 400

    with get_db() as conn:
        conn.execute(
            """
            INSERT OR IGNORE INTO journal_entries (id, user_id, date, timestamp, updated_at, title, content, mood_score, mood_emoji, tags_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (entry_id, user_id, date_str, now, updated_at, title, content, mood_score, mood_emoji, json.dumps(tags)),
        )
    return (
        jsonify(
            {
                "id": entry_id,
                "date": date_str,
                "timestamp": now,
                "updatedAt": updated_at,
                "title": title,
                "content": content,
                "moodScore": mood_score,
                "moodEmoji": mood_emoji,
                "tags": tags,
            }
        ),
        201,
    )


@bp.route("/api/journal/<entry_id>", methods=["PUT"])
async def update_journal(entry_id: str):
    user_id = get_request_user_id()
    data = await request.get_json(silent=True) or {}
    now = int(time.time() * 1000)
    with get_db() as conn:
        existing = conn.execute(
            "SELECT * FROM journal_entries WHERE id = ? AND user_id = ?",
            (entry_id, user_id),
        ).fetchone()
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
    return jsonify(
        {
            "id": entry_id,
            "date": existing["date"],
            "timestamp": existing["timestamp"],
            "updatedAt": now,
            "title": title,
            "content": content,
            "moodScore": mood_score,
            "moodEmoji": mood_emoji,
            "tags": tags,
        }
    )


@bp.route("/api/journal/<entry_id>", methods=["DELETE"])
async def delete_journal(entry_id: str):
    user_id = get_request_user_id()
    with get_db() as conn:
        cur = conn.execute("DELETE FROM journal_entries WHERE id = ? AND user_id = ?", (entry_id, user_id))
        if cur.rowcount == 0:
            return jsonify({"error": "Journal entry not found"}), 404
    return jsonify({"deleted": True, "id": entry_id})


# ── Your Music Endpoints ──────────────────────────────────────────────────────
@bp.route("/api/music/tracks", methods=["GET"])
async def list_music_tracks():
    user_id = get_request_user_id()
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
    user_id = get_request_user_id()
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
    safe_filename = f"{user_id}_{track_id}{ext}"
    dest = MUSIC_UPLOAD_DIR / safe_filename
    dest.write_bytes(raw_bytes)

    title = (form.get("title") or Path(audio.filename).stem).strip()[:100] or "Untitled Track"
    category = (form.get("category") or "Relaxation").strip()
    try:
        duration = float(form.get("duration") or 0)
    except ValueError:
        duration = 0.0
    mime_type = audio.mimetype or mimetypes.guess_type(audio.filename)[0] or "audio/mpeg"
    now = int(time.time() * 1000)

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO music_tracks (id, user_id, title, category, duration, filename, mime_type, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (track_id, user_id, title, category, duration, safe_filename, mime_type, now),
        )

    return (
        jsonify(
            {
                "id": track_id,
                "title": title,
                "category": category,
                "duration": duration,
                "mimeType": mime_type,
                "createdAt": now,
                "url": f"/api/music/file/{track_id}?uid={user_id}",
                "source": "uploaded",
            }
        ),
        201,
    )


@bp.route("/api/music/file/<track_id>", methods=["GET"])
async def serve_music_file(track_id: str):
    raw_uid = (request.args.get("uid") or request.headers.get("X-User-Id") or "default").strip()
    user_id = re.sub(r"[^a-zA-Z0-9_-]", "", raw_uid)[:64] or "default"
    with get_db() as conn:
        row = conn.execute(
            "SELECT filename, mime_type FROM music_tracks WHERE id = ? AND user_id = ?",
            (track_id, user_id),
        ).fetchone()
    if not row:
        return jsonify({"error": "Track not found"}), 404
    file_path = MUSIC_UPLOAD_DIR / row["filename"]
    if not file_path.exists():
        return jsonify({"error": "Audio file missing on disk"}), 404
    return await send_file(file_path, mimetype=row["mime_type"], conditional=True)


@bp.route("/api/music/tracks/<track_id>", methods=["DELETE"])
async def delete_music_track(track_id: str):
    user_id = get_request_user_id()
    with get_db() as conn:
        row = conn.execute(
            "SELECT filename FROM music_tracks WHERE id = ? AND user_id = ?",
            (track_id, user_id),
        ).fetchone()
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
    user_id = get_request_user_id()
    with get_db() as conn:
        exists = conn.execute(
            "SELECT 1 FROM music_favorites WHERE user_id = ? AND track_id = ?",
            (user_id, track_id),
        ).fetchone()
        if exists:
            conn.execute("DELETE FROM music_favorites WHERE user_id = ? AND track_id = ?", (user_id, track_id))
            is_fav = False
        else:
            conn.execute("INSERT INTO music_favorites (user_id, track_id) VALUES (?, ?)", (user_id, track_id))
            is_fav = True
    return jsonify({"track_id": track_id, "favorite": is_fav})


@bp.route("/api/music/playlists", methods=["GET"])
async def list_playlists():
    user_id = get_request_user_id()
    with get_db() as conn:
        rows = conn.execute(
            "SELECT id, name, track_ids_json, created_at, updated_at FROM playlists WHERE user_id = ? ORDER BY updated_at DESC",
            (user_id,),
        ).fetchall()
    out = []
    for r in rows:
        item = dict(r)
        try:
            item["trackIds"] = json.loads(item.pop("track_ids_json") or "[]")
        except ValueError:
            item["trackIds"] = []
        out.append(item)
    return jsonify(out)


@bp.route("/api/music/playlists", methods=["POST"])
async def create_playlist():
    user_id = get_request_user_id()
    data = await request.get_json(silent=True) or {}
    name = (data.get("name") or "").strip()[:60]
    if not name:
        return jsonify({"error": "Playlist name is required"}), 400
    track_ids = data.get("trackIds") or []
    pl_id = f"pl_{uuid.uuid4().hex[:10]}"
    now = int(time.time() * 1000)
    with get_db() as conn:
        conn.execute(
            "INSERT INTO playlists (id, user_id, name, track_ids_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            (pl_id, user_id, name, json.dumps(track_ids), now, now),
        )
    return jsonify({"id": pl_id, "name": name, "trackIds": track_ids, "created_at": now, "updated_at": now}), 201


@bp.route("/api/music/playlists/<pl_id>", methods=["PATCH"])
async def update_playlist(pl_id: str):
    user_id = get_request_user_id()
    data = await request.get_json(silent=True) or {}
    now = int(time.time() * 1000)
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
    user_id = get_request_user_id()
    with get_db() as conn:
        cur = conn.execute("DELETE FROM playlists WHERE id = ? AND user_id = ?", (pl_id, user_id))
        if cur.rowcount == 0:
            return jsonify({"error": "Playlist not found"}), 404
    return jsonify({"deleted": True, "id": pl_id})


# ── Clear All User Data (for Settings) ────────────────────────────────────────
@bp.route("/api/user-data", methods=["DELETE"])
async def clear_user_data():
    user_id = get_request_user_id()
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


@bp.route("/chat/stream", methods=["POST"])
async def chat_stream():
    """Streaming NDJSON chat endpoint — same wire protocol as original app.py."""
    if not request.is_json:
        return jsonify({"error": "Request must be JSON"}), 415

    data = await request.get_json()
    messages: list[dict] = data.get("messages", [])

    if not messages:
        return jsonify({"error": "No messages provided"}), 400

    # Detect crisis in the latest user message
    last_user_msg = next(
        (m["content"] for m in reversed(messages) if m.get("role") == "user"), ""
    )
    crisis = detect_crisis(last_user_msg)

    async def generate():
        try:
            if AI_PROVIDER == "gemini":
                # Gemini streaming doesn't include context event, add it first
                context_event = {
                    "type": "response.context",
                    "context": {
                        "data_points": {"text": [], "images": [], "citations": []},
                        "thoughts": [],
                        "followup_questions": None,
                        "crisis_detected": crisis,
                    },
                    "session_state": None,
                }
                yield json.dumps(context_event) + "\n"
                try:
                    async for chunk in stream_gemini_response(messages, crisis):
                        yield chunk
                except Exception as ge:
                    logger.warning("Failing back to local response due to Gemini error: %s", ge)
                    fallback_text = get_local_fallback_response(messages)
                    words = fallback_text.split(" ")
                    for i, word in enumerate(words):
                        delta = word + (" " if i < len(words) - 1 else "")
                        event = {"type": "response.output_text.delta", "delta": delta}
                        yield json.dumps(event) + "\n"
                        await asyncio.sleep(0.05)
                    yield json.dumps({"type": "response.output_text.done"}) + "\n"
            else:
                async for chunk in stream_openai_response(messages, crisis):
                    yield chunk
        except Exception as e:
            logger.exception("Streaming error")
            yield json.dumps({"error": str(e)}) + "\n"

    response = await make_response(generate())
    response.timeout = None  # type: ignore
    response.mimetype = "application/json-lines"
    return response


# ── App Factory ───────────────────────────────────────────────────────────────
def create_app() -> Quart:
    init_db()
    app = Quart(__name__)
    app.register_blueprint(bp)

    # Enable CORS for local frontend dev server
    allowed_origins = [o.strip() for o in os.getenv("ALLOWED_ORIGIN", "http://localhost:5173").split(",")]
    if allowed_origins:
        logger.info("CORS enabled for: %s", allowed_origins)
        cors(
            app,
            allow_origin=allowed_origins,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Content-Type", "X-User-Id"],
        )

    logging.basicConfig(level=logging.WARNING)
    app.logger.setLevel(os.getenv("APP_LOG_LEVEL", "INFO"))
    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.getenv("PORT", 5000))
    logger.info("Starting MindEase backend on port %d with provider: %s", port, AI_PROVIDER)
    app.run(host="0.0.0.0", port=port, debug=False)
