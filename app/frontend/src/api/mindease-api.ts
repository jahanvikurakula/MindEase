/**
 * MindEase API – connects the React frontend to either Local MindEase or Hosted MindEase (Render + Supabase + Groq).
 */

const RAW_BASE = (import.meta.env.VITE_API_BASE_URL || "").trim();
export const BACKEND_URI = RAW_BASE.replace(/\/+$/, "");

const USER_ID_KEY = "mindease_user_id";
const AUTH_SESSION_KEY = "mindease_supabase_session";

export interface AuthUser {
    id: string;
    email: string;
}

export interface AuthSession {
    access_token: string;
    refresh_token: string;
    expires_at?: number;
    user: AuthUser;
}

let runtimeAuthConfig = {
    authRequired: false,
    supabaseUrl: (import.meta.env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, ""),
    supabaseAnonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim()
};

let onAuthExpiredHandler: (() => void) | null = null;

export function setRuntimeAuthConfig(cfg: {
    authRequired?: boolean;
    supabaseUrl?: string;
    supabaseAnonKey?: string;
}) {
    runtimeAuthConfig = {
        authRequired: Boolean(cfg.authRequired),
        supabaseUrl: (cfg.supabaseUrl || runtimeAuthConfig.supabaseUrl || "").replace(/\/+$/, ""),
        supabaseAnonKey: cfg.supabaseAnonKey || runtimeAuthConfig.supabaseAnonKey || ""
    };
}

export function setOnAuthExpired(handler: (() => void) | null) {
    onAuthExpiredHandler = handler;
}

export function getStoredSession(): AuthSession | null {
    try {
        const raw = localStorage.getItem(AUTH_SESSION_KEY);
        return raw ? (JSON.parse(raw) as AuthSession) : null;
    } catch {
        return null;
    }
}

export function storeSession(session: AuthSession | null) {
    if (!session) {
        localStorage.removeItem(AUTH_SESSION_KEY);
    } else {
        localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    }
}

export function getUserId(): string {
    let uid = localStorage.getItem(USER_ID_KEY);
    if (!uid) {
        uid = "u_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        localStorage.setItem(USER_ID_KEY, uid);
    }
    return uid;
}

export function resolveBackendUrl(pathOrUrl: string): string {
    if (!pathOrUrl) return pathOrUrl;
    if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
    if (pathOrUrl.startsWith("/api/") && BACKEND_URI) {
        return `${BACKEND_URI}${pathOrUrl}`;
    }
    return pathOrUrl;
}

function buildHeaders(extra?: Record<string, string>, isFormData = false): Record<string, string> {
    const headers: Record<string, string> = {};
    if (!isFormData) {
        headers["Content-Type"] = "application/json";
    }
    if (runtimeAuthConfig.authRequired) {
        const session = getStoredSession();
        if (session?.access_token) {
            headers["Authorization"] = `Bearer ${session.access_token}`;
        }
    } else {
        headers["X-User-Id"] = getUserId();
    }
    if (extra) {
        Object.assign(headers, extra);
    }
    return headers;
}

export const supabaseAuthApi = {
    async signIn(email: string, password: string): Promise<AuthSession> {
        const { supabaseUrl, supabaseAnonKey } = runtimeAuthConfig;
        if (!supabaseUrl || !supabaseAnonKey) {
            throw new Error("Supabase authentication is not configured.");
        }
        const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
            method: "POST",
            headers: { "Content-Type": "application/json", apikey: supabaseAnonKey },
            body: JSON.stringify({ email, password })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.access_token) {
            throw new Error(data?.error_description || data?.msg || data?.error || "Invalid email or password.");
        }
        const session: AuthSession = {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expires_at: data.expires_at,
            user: { id: data.user.id, email: data.user.email }
        };
        storeSession(session);
        return session;
    },

    async signUp(email: string, password: string): Promise<{ session: AuthSession | null; needsConfirmation: boolean }> {
        const { supabaseUrl, supabaseAnonKey } = runtimeAuthConfig;
        if (!supabaseUrl || !supabaseAnonKey) {
            throw new Error("Supabase authentication is not configured.");
        }
        const res = await fetch(`${supabaseUrl}/auth/v1/signup`, {
            method: "POST",
            headers: { "Content-Type": "application/json", apikey: supabaseAnonKey },
            body: JSON.stringify({ email, password })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
            throw new Error(data?.msg || data?.error_description || data?.error || "Could not create account.");
        }
        if (data?.access_token && data?.user) {
            const session: AuthSession = {
                access_token: data.access_token,
                refresh_token: data.refresh_token,
                expires_at: data.expires_at,
                user: { id: data.user.id, email: data.user.email }
            };
            storeSession(session);
            return { session, needsConfirmation: false };
        }
        return { session: null, needsConfirmation: true };
    },

    async refreshSession(): Promise<AuthSession | null> {
        const current = getStoredSession();
        const { supabaseUrl, supabaseAnonKey } = runtimeAuthConfig;
        if (!current?.refresh_token || !supabaseUrl || !supabaseAnonKey) {
            return null;
        }
        const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
            method: "POST",
            headers: { "Content-Type": "application/json", apikey: supabaseAnonKey },
            body: JSON.stringify({ refresh_token: current.refresh_token })
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.access_token) {
            storeSession(null);
            return null;
        }
        const next: AuthSession = {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expires_at: data.expires_at,
            user: { id: data.user.id, email: data.user.email }
        };
        storeSession(next);
        return next;
    },

    async signOut(): Promise<void> {
        const current = getStoredSession();
        const { supabaseUrl, supabaseAnonKey } = runtimeAuthConfig;
        if (current?.access_token && supabaseUrl && supabaseAnonKey) {
            await fetch(`${supabaseUrl}/auth/v1/logout`, {
                method: "POST",
                headers: {
                    apikey: supabaseAnonKey,
                    Authorization: `Bearer ${current.access_token}`
                }
            }).catch(() => {});
        }
        storeSession(null);
    }
};

async function apiJson<T>(url: string, init?: RequestInit, allowRefresh = true): Promise<T> {
    const isFormData = init?.body instanceof FormData;
    const res = await fetch(`${BACKEND_URI}${url}`, {
        ...init,
        headers: buildHeaders(init?.headers as Record<string, string> | undefined, isFormData)
    });

    if (res.status === 401 && runtimeAuthConfig.authRequired && allowRefresh) {
        const refreshed = await supabaseAuthApi.refreshSession();
        if (refreshed) {
            return apiJson<T>(url, init, false);
        }
        storeSession(null);
        onAuthExpiredHandler?.();
    }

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
    authRequired?: boolean;
    supabaseUrl?: string;
    supabaseAnonKey?: string;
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

export async function configApi(): Promise<AppConfig> {
    const res = await fetch(`${BACKEND_URI}/config`);
    if (!res.ok) {
        throw new Error(`Failed to fetch config (${res.status})`);
    }
    return (await res.json()) as AppConfig;
}

export async function chatApi(request: LocalChatRequest, signal: AbortSignal): Promise<LocalChatResponse> {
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

export const moodsApi = {
    list: () => apiJson<MoodRecord[]>("/api/moods"),
    create: (entry: MoodRecord) =>
        apiJson<MoodRecord>("/api/moods", {
            method: "POST",
            body: JSON.stringify(entry)
        }),
    remove: (id: string) => apiJson<{ deleted: boolean }>(`/api/moods/${id}`, { method: "DELETE" })
};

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

export const musicApi = {
    listTracks: async () => {
        const data = await apiJson<{ uploaded: MusicTrack[]; favorites: string[] }>("/api/music/tracks");
        return {
            uploaded: (data.uploaded || []).map(t => ({ ...t, url: resolveBackendUrl(t.url) })),
            favorites: data.favorites || []
        };
    },
    uploadTrack: async (file: File, title: string, category: string, duration: number) => {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("title", title);
        fd.append("category", category);
        fd.append("duration", String(duration));
        const track = await apiJson<MusicTrack>("/api/music/tracks", { method: "POST", body: fd });
        return { ...track, url: resolveBackendUrl(track.url) };
    },
    deleteTrack: (id: string) => apiJson<{ deleted: boolean }>(`/api/music/tracks/${id}`, { method: "DELETE" }),
    toggleFavorite: (id: string) =>
        apiJson<{ track_id: string; favorite: boolean }>(`/api/music/favorites/${id}`, { method: "POST" }),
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
