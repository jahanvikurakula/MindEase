-- =============================================================================
-- MindEase Hosted Database & Private Storage Schema (Supabase Free Tier)
-- Run this once in your Supabase Dashboard -> SQL Editor.
-- Enforces strict per-user Row-Level Security (RLS) via auth.uid() = user_id.
-- =============================================================================

-- 1. Conversations
CREATE TABLE IF NOT EXISTS public.conversations (
    id TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'New Chat',
    mode TEXT NOT NULL DEFAULT 'friend',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_conv_user_updated ON public.conversations(user_id, updated_at DESC);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own conversations" ON public.conversations;
CREATE POLICY "Users manage own conversations" ON public.conversations
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 2. Chat Messages
CREATE TABLE IF NOT EXISTS public.messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'friend',
    language TEXT NOT NULL DEFAULT 'English',
    timestamp BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_conv_ts ON public.messages(conversation_id, timestamp ASC);

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own messages" ON public.messages;
CREATE POLICY "Users manage own messages" ON public.messages
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 3. Mood Entries (Student & Professional)
CREATE TABLE IF NOT EXISTS public.mood_entries (
    id TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    timestamp BIGINT NOT NULL,
    score INTEGER NOT NULL,
    emoji TEXT NOT NULL,
    label TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'student',
    factors_json TEXT NOT NULL DEFAULT '{}',
    note TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_mood_user_ts ON public.mood_entries(user_id, timestamp DESC);

ALTER TABLE public.mood_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own moods" ON public.mood_entries;
CREATE POLICY "Users manage own moods" ON public.mood_entries
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 4. Journal Entries
CREATE TABLE IF NOT EXISTS public.journal_entries (
    id TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    timestamp BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    mood_score INTEGER,
    mood_emoji TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_journal_user_ts ON public.journal_entries(user_id, timestamp DESC);

ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own journals" ON public.journal_entries;
CREATE POLICY "Users manage own journals" ON public.journal_entries
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 5. Uploaded Music Metadata
CREATE TABLE IF NOT EXISTS public.music_tracks (
    id TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Relaxation',
    duration DOUBLE PRECISION NOT NULL DEFAULT 0,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_music_user_ts ON public.music_tracks(user_id, created_at DESC);

ALTER TABLE public.music_tracks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own music tracks" ON public.music_tracks;
CREATE POLICY "Users manage own music tracks" ON public.music_tracks
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 6. Music Favorites
CREATE TABLE IF NOT EXISTS public.music_favorites (
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    track_id TEXT NOT NULL,
    PRIMARY KEY (user_id, track_id)
);

ALTER TABLE public.music_favorites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own favorites" ON public.music_favorites;
CREATE POLICY "Users manage own favorites" ON public.music_favorites
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 7. Playlists
CREATE TABLE IF NOT EXISTS public.playlists (
    id TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    track_ids_json TEXT NOT NULL DEFAULT '[]',
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
);

ALTER TABLE public.playlists ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own playlists" ON public.playlists;
CREATE POLICY "Users manage own playlists" ON public.playlists
    FOR ALL
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- 8. Private Storage Bucket for Personal Audio Uploads
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'mindease-music',
    'mindease-music',
    false,
    26214400,
    ARRAY['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Users read own music files" ON storage.objects;
CREATE POLICY "Users read own music files" ON storage.objects
    FOR SELECT
    USING (
        bucket_id = 'mindease-music'
        AND auth.uid()::text = (storage.foldername(name))[1]
    );

DROP POLICY IF EXISTS "Users upload own music files" ON storage.objects;
CREATE POLICY "Users upload own music files" ON storage.objects
    FOR INSERT
    WITH CHECK (
        bucket_id = 'mindease-music'
        AND auth.uid()::text = (storage.foldername(name))[1]
    );

DROP POLICY IF EXISTS "Users delete own music files" ON storage.objects;
CREATE POLICY "Users delete own music files" ON storage.objects
    FOR DELETE
    USING (
        bucket_id = 'mindease-music'
        AND auth.uid()::text = (storage.foldername(name))[1]
    );
