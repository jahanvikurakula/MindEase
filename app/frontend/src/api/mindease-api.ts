/**
 * MindEase API – connects the React frontend to the local MindEase Flask/Ollama backend
 * and SQLite-backed persistence endpoints.
 */

const BACKEND_URI = "";
const USER_ID_KEY = "mindease_user_id";

export function getUserId(): string {
    let uid = localStorage.getItem(USER_ID_KEY);
    if (!uid) {
        uid = "u_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        localStorage.setItem(USER_ID_KEY, uid);
    }
    return uid;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
        "X-User-Id": getUserId(),
        ...(extra || {})
    };
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${BACKEND_URI}${url}`, {
        ...init,
        headers: authHeaders({
            ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
            ...(init?.headers as Record<string, string> | undefined)
        })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
        const msg = data?.error
            ? data.details
                ? `${data.error} (${data.details})`
                : data.error
            : `Request failed (${res.status})`;
        throw new Error(msg);
    }
    return data as T;
}

export type PersonalityMode = "student" | "professional" | "friend" | "companion" | "parent";

export interface ResponseMessage {
    content: string;
    role: "user" | "assistant" | "system";
}

export interface LocalChatRequest {
    message: string;
    mode: PersonalityMode;
    history: ResponseMessage[];
    conversation_id?: string;
}

export interface LocalChatResponse {
    reply: string;
    mode: string;
    language: string;
    conversation_id?: string;
    title?: string;
    updated_at?: number;
}

export interface ConversationSummary {
    id: string;
    title: string;
    mode: PersonalityMode;
    created_at: number;
    updated_at: number;
    message_count: number;
}

export interface SavedMessage {
    id: string;
    role: "user" | "assistant";
    content: string;
    mode: PersonalityMode;
    language: string;
    timestamp: number;
}

export interface ConversationDetail extends ConversationSummary {
    messages: SavedMessage[];
}

export interface WellnessTip {
    tip: string;
    category: string;
}

export interface AppConfig {
    aiProvider: string;
    streamingEnabled: boolean;
    showChatHistoryBrowser: boolean;
}

export interface MoodRecord {
    id: string;
    date: string;
    timestamp: number;
    score: number;
    emoji: string;
    label: string;
    category?: "student" | "professional";
    factors?: Record<string, number>;
    note?: string;
}

export interface JournalRecord {
    id: string;
    date: string;
    timestamp: number;
    updatedAt?: number;
    title: string;
    content: string;
    moodScore?: number;
    moodEmoji?: string;
    tags?: string[];
}

export type MusicCategory =
    | "Relaxation"
    | "Meditation"
    | "Focus"
    | "Study"
    | "Sleep"
    | "Nature Sounds"
    | "Stress Relief";

export interface MusicTrack {
    id: string;
    title: string;
    category: MusicCategory | string;
    duration: number;
    url: string;
    source: "builtin" | "uploaded";
    artist?: string;
    license?: string;
    mimeType?: string;
    createdAt?: number;
}

export interface PlaylistRecord {
    id: string;
    name: string;
    trackIds: string[];
    created_at: number;
    updated_at: number;
}

/** Fetch the backend configuration flags. */
export async function configApi(): Promise<AppConfig> {
    return apiJson<AppConfig>("/config");
}

/** Send a chat message to the local Flask/Ollama backend via POST /chat. */
export async function chatApi(
    request: LocalChatRequest,
    signal: AbortSignal
): Promise<LocalChatResponse> {
    const data = await apiJson<LocalChatResponse>("/chat", {
        method: "POST",
        body: JSON.stringify(request),
        signal
    });
    if (!data || typeof data.reply !== "string") {
        throw new Error("Invalid response received from MindEase AI backend.");
    }
    return data;
}

/** Fetch today's wellness tip. */
export async function getWellnessTip(): Promise<WellnessTip> {
    try {
        const res = await fetch(`${BACKEND_URI}/wellness-tip`);
        return await res.json();
    } catch {
        return {
            tip: "Take a moment to breathe deeply. Inhale peace, exhale tension.",
            category: "Mindfulness"
        };
    }
}

// ── Chat History API ──────────────────────────────────────────────────────────
export const conversationsApi = {
    list: () => apiJson<ConversationSummary[]>("/api/conversations"),
    create: (mode: PersonalityMode, title = "New Chat") =>
        apiJson<ConversationSummary>("/api/conversations", {
            method: "POST",
            body: JSON.stringify({ mode, title })
        }),
    get: (id: string) => apiJson<ConversationDetail>(`/api/conversations/${id}`),
    update: (id: string, updates: { title?: string; mode?: PersonalityMode }) =>
        apiJson<ConversationSummary>(`/api/conversations/${id}`, {
            method: "PATCH",
            body: JSON.stringify(updates)
        }),
    remove: (id: string) => apiJson<{ deleted: boolean }>(`/api/conversations/${id}`, { method: "DELETE" }),
    clearAll: () => apiJson<{ deleted_all: boolean }>("/api/conversations", { method: "DELETE" })
};

// ── Mood Tracker API ──────────────────────────────────────────────────────────
export const moodsApi = {
    list: () => apiJson<MoodRecord[]>("/api/moods"),
    create: (entry: MoodRecord) =>
        apiJson<MoodRecord>("/api/moods", {
            method: "POST",
            body: JSON.stringify(entry)
        }),
    remove: (id: string) => apiJson<{ deleted: boolean }>(`/api/moods/${id}`, { method: "DELETE" })
};

// ── Journal API ───────────────────────────────────────────────────────────────
export const journalApi = {
    list: () => apiJson<JournalRecord[]>("/api/journal"),
    create: (entry: JournalRecord) =>
        apiJson<JournalRecord>("/api/journal", {
            method: "POST",
            body: JSON.stringify(entry)
        }),
    update: (id: string, updates: Partial<JournalRecord>) =>
        apiJson<JournalRecord>(`/api/journal/${id}`, {
            method: "PUT",
            body: JSON.stringify(updates)
        }),
    remove: (id: string) => apiJson<{ deleted: boolean }>(`/api/journal/${id}`, { method: "DELETE" })
};

// ── Your Music API ────────────────────────────────────────────────────────────
export const musicApi = {
    listTracks: () => apiJson<{ uploaded: MusicTrack[]; favorites: string[] }>("/api/music/tracks"),
    uploadTrack: (file: File, title: string, category: string, duration: number) => {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("title", title);
        fd.append("category", category);
        fd.append("duration", String(duration));
        return apiJson<MusicTrack>("/api/music/tracks", { method: "POST", body: fd });
    },
    deleteTrack: (id: string) => apiJson<{ deleted: boolean }>(`/api/music/tracks/${id}`, { method: "DELETE" }),
    toggleFavorite: (id: string) => apiJson<{ track_id: string; favorite: boolean }>(`/api/music/favorites/${id}`, { method: "POST" }),
    listPlaylists: () => apiJson<PlaylistRecord[]>("/api/music/playlists"),
    createPlaylist: (name: string, trackIds: string[] = []) =>
        apiJson<PlaylistRecord>("/api/music/playlists", {
            method: "POST",
            body: JSON.stringify({ name, trackIds })
        }),
    updatePlaylist: (id: string, updates: { name?: string; trackIds?: string[] }) =>
        apiJson<PlaylistRecord>(`/api/music/playlists/${id}`, {
            method: "PATCH",
            body: JSON.stringify(updates)
        }),
    deletePlaylist: (id: string) => apiJson<{ deleted: boolean }>(`/api/music/playlists/${id}`, { method: "DELETE" })
};

export async function clearBackendUserData(): Promise<void> {
    await apiJson<{ cleared: boolean }>("/api/user-data", { method: "DELETE" });
}
