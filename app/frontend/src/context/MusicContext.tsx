/**
 * MusicContext – manages built-in royalty-free ambient tracks, personal uploads,
 * favorites, playlists, and persistent HTML5 audio playback across all MindEase pages.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { musicApi, MusicCategory, MusicTrack, PlaylistRecord } from "../api/mindease-api";
import { useAuth } from "./AuthContext";

export const MUSIC_CATEGORIES: MusicCategory[] = [
    "Relaxation",
    "Meditation",
    "Focus",
    "Study",
    "Sleep",
    "Nature Sounds",
    "Stress Relief"
];

export const BUILTIN_TRACKS: MusicTrack[] = [
    {
        id: "builtin_relaxation",
        title: "Calm Horizon",
        category: "Relaxation",
        duration: 16,
        url: "/music/relaxing-horizon.wav",
        source: "builtin",
        artist: "MindEase Ambient (CC0 Public Domain)"
    },
    {
        id: "builtin_meditation",
        title: "Inner Stillness (432 Hz)",
        category: "Meditation",
        duration: 16,
        url: "/music/meditation-stillness.wav",
        source: "builtin",
        artist: "MindEase Ambient (CC0 Public Domain)"
    },
    {
        id: "builtin_focus",
        title: "Deep Flow",
        category: "Focus",
        duration: 16,
        url: "/music/focus-flow.wav",
        source: "builtin",
        artist: "MindEase Ambient (CC0 Public Domain)"
    },
    {
        id: "builtin_study",
        title: "Library Dusk",
        category: "Study",
        duration: 16,
        url: "/music/study-dusk.wav",
        source: "builtin",
        artist: "MindEase Ambient (CC0 Public Domain)"
    },
    {
        id: "builtin_sleep",
        title: "Midnight Drift",
        category: "Sleep",
        duration: 16,
        url: "/music/sleep-drift.wav",
        source: "builtin",
        artist: "MindEase Ambient (CC0 Public Domain)"
    },
    {
        id: "builtin_nature",
        title: "Gentle Rain & Waves",
        category: "Nature Sounds",
        duration: 16,
        url: "/music/nature-rain.wav",
        source: "builtin",
        artist: "MindEase Ambient (CC0 Public Domain)"
    },
    {
        id: "builtin_stress",
        title: "Breathe Easy Swell",
        category: "Stress Relief",
        duration: 16,
        url: "/music/stress-relief.wav",
        source: "builtin",
        artist: "MindEase Ambient (CC0 Public Domain)"
    }
];

interface MusicContextValue {
    tracks: MusicTrack[];
    uploadedTracks: MusicTrack[];
    favorites: string[];
    playlists: PlaylistRecord[];
    currentTrack: MusicTrack | null;
    queue: MusicTrack[];
    isPlaying: boolean;
    currentTime: number;
    duration: number;
    volume: number;
    isLooping: boolean;
    loading: boolean;
    musicError: string | null;
    playTrack: (track: MusicTrack, customQueue?: MusicTrack[]) => void;
    togglePlayPause: () => void;
    playNext: () => void;
    playPrev: () => void;
    seekTo: (timeSec: number) => void;
    setVolume: (vol: number) => void;
    toggleLoop: () => void;
    uploadTrack: (file: File, title: string, category: MusicCategory) => Promise<void>;
    deleteUploadedTrack: (trackId: string) => Promise<void>;
    toggleFavorite: (trackId: string) => Promise<void>;
    createPlaylist: (name: string, trackIds?: string[]) => Promise<void>;
    updatePlaylist: (id: string, updates: { name?: string; trackIds?: string[] }) => Promise<void>;
    deletePlaylist: (id: string) => Promise<void>;
    clearError: () => void;
}

const MusicContext = createContext<MusicContextValue>({} as MusicContextValue);

function probeAudioDuration(file: File): Promise<number> {
    return new Promise(resolve => {
        const objUrl = URL.createObjectURL(file);
        const audio = new Audio();
        const done = (val: number) => {
            URL.revokeObjectURL(objUrl);
            resolve(Number.isFinite(val) ? val : 0);
        };
        audio.addEventListener("loadedmetadata", () => done(audio.duration));
        audio.addEventListener("error", () => done(0));
        audio.src = objUrl;
    });
}

export const MusicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { authReady, authRequired, user } = useAuth();
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const [uploadedTracks, setUploadedTracks] = useState<MusicTrack[]>([]);
    const [favorites, setFavorites] = useState<string[]>([]);
    const [playlists, setPlaylists] = useState<PlaylistRecord[]>([]);
    const [currentTrack, setCurrentTrack] = useState<MusicTrack | null>(null);
    const [queue, setQueue] = useState<MusicTrack[]>(BUILTIN_TRACKS);
    const [isPlaying, setIsPlaying] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [volume, setVolumeState] = useState(() => {
        const saved = Number(localStorage.getItem("mindease_volume"));
        return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0.75;
    });
    const [isLooping, setIsLooping] = useState(true);
    const [loading, setLoading] = useState(true);
    const [musicError, setMusicError] = useState<string | null>(null);

    const tracks = useMemo(() => [...uploadedTracks, ...BUILTIN_TRACKS], [uploadedTracks]);

    // Initialize audio element once
    useEffect(() => {
        const audio = new Audio();
        audio.volume = volume;
        audio.loop = isLooping;
        audioRef.current = audio;

        const onTime = () => setCurrentTime(audio.currentTime || 0);
        const onMeta = () => setDuration(audio.duration || 0);
        const onPlay = () => setIsPlaying(true);
        const onPause = () => setIsPlaying(false);
        const onError = () => {
            setIsPlaying(false);
            setMusicError("Could not play this audio track.");
        };

        audio.addEventListener("timeupdate", onTime);
        audio.addEventListener("loadedmetadata", onMeta);
        audio.addEventListener("play", onPlay);
        audio.addEventListener("pause", onPause);
        audio.addEventListener("error", onError);

        return () => {
            audio.pause();
            audio.removeEventListener("timeupdate", onTime);
            audio.removeEventListener("loadedmetadata", onMeta);
            audio.removeEventListener("play", onPlay);
            audio.removeEventListener("pause", onPause);
            audio.removeEventListener("error", onError);
        };
    }, []);

    useEffect(() => {
        if (audioRef.current) {
            audioRef.current.loop = isLooping;
        }
    }, [isLooping]);

    // Load user tracks, favorites, and playlists from backend
    useEffect(() => {
        if (!authReady) return;
        if (authRequired && !user) {
            setUploadedTracks([]);
            setFavorites([]);
            setPlaylists([]);
            setLoading(false);
            return;
        }
        let cancelled = false;
        setLoading(true);
        (async () => {
            try {
                const [trackRes, plRes] = await Promise.all([musicApi.listTracks(), musicApi.listPlaylists()]);
                if (!cancelled) {
                    setUploadedTracks(trackRes.uploaded || []);
                    setFavorites(trackRes.favorites || []);
                    setPlaylists(plRes || []);
                }
            } catch (err: any) {
                if (!cancelled) {
                    console.warn("Could not load music library:", err?.message);
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [authReady, authRequired, user?.id]);

    const playTrack = useCallback(
        (track: MusicTrack, customQueue?: MusicTrack[]) => {
            const audio = audioRef.current;
            if (!audio) return;
            setMusicError(null);
            if (customQueue && customQueue.length > 0) {
                setQueue(customQueue);
            } else {
                setQueue(tracks);
            }
            if (currentTrack?.id !== track.id) {
                audio.src = track.url;
                setCurrentTrack(track);
                setCurrentTime(0);
                setDuration(track.duration || 0);
            }
            audio.play().catch(err => {
                setMusicError(`Playback failed: ${err?.message || "Blocked by browser"}`);
            });
        },
        [currentTrack, tracks]
    );

    const playNext = useCallback(() => {
        const list = queue.length > 0 ? queue : tracks;
        if (list.length === 0) return;
        const idx = currentTrack ? list.findIndex(t => t.id === currentTrack.id) : -1;
        const next = list[(idx + 1) % list.length];
        playTrack(next, list);
    }, [queue, tracks, currentTrack, playTrack]);

    const playPrev = useCallback(() => {
        const list = queue.length > 0 ? queue : tracks;
        if (list.length === 0) return;
        const idx = currentTrack ? list.findIndex(t => t.id === currentTrack.id) : 0;
        const prevIdx = idx <= 0 ? list.length - 1 : idx - 1;
        playTrack(list[prevIdx], list);
    }, [queue, tracks, currentTrack, playTrack]);

    // Auto-advance when loop is disabled
    useEffect(() => {
        const audio = audioRef.current;
        if (!audio) return;
        const onEnded = () => {
            if (!isLooping) playNext();
        };
        audio.addEventListener("ended", onEnded);
        return () => audio.removeEventListener("ended", onEnded);
    }, [isLooping, playNext]);

    const togglePlayPause = useCallback(() => {
        const audio = audioRef.current;
        if (!audio) return;
        if (!currentTrack) {
            if (tracks.length > 0) playTrack(tracks[0]);
            return;
        }
        if (audio.paused) {
            audio.play().catch(err => setMusicError(`Playback failed: ${err?.message}`));
        } else {
            audio.pause();
        }
    }, [currentTrack, tracks, playTrack]);

    const seekTo = useCallback((timeSec: number) => {
        const audio = audioRef.current;
        if (!audio) return;
        audio.currentTime = timeSec;
        setCurrentTime(timeSec);
    }, []);

    const setVolume = useCallback((vol: number) => {
        const clamped = Math.max(0, Math.min(1, vol));
        setVolumeState(clamped);
        localStorage.setItem("mindease_volume", String(clamped));
        if (audioRef.current) {
            audioRef.current.volume = clamped;
        }
    }, []);

    const toggleLoop = useCallback(() => setIsLooping(prev => !prev), []);

    const uploadTrack = useCallback(async (file: File, title: string, category: MusicCategory) => {
        setMusicError(null);
        const dur = await probeAudioDuration(file);
        const created = await musicApi.uploadTrack(file, title, category, dur);
        setUploadedTracks(prev => [created, ...prev]);
    }, []);

    const deleteUploadedTrack = useCallback(
        async (trackId: string) => {
            setMusicError(null);
            await musicApi.deleteTrack(trackId);
            setUploadedTracks(prev => prev.filter(t => t.id !== trackId));
            setFavorites(prev => prev.filter(id => id !== trackId));
            if (currentTrack?.id === trackId && audioRef.current) {
                audioRef.current.pause();
                audioRef.current.src = "";
                setCurrentTrack(null);
            }
        },
        [currentTrack]
    );

    const toggleFavorite = useCallback(async (trackId: string) => {
        const res = await musicApi.toggleFavorite(trackId);
        setFavorites(prev => (res.favorite ? Array.from(new Set([...prev, trackId])) : prev.filter(id => id !== trackId)));
    }, []);

    const createPlaylist = useCallback(async (name: string, trackIds: string[] = []) => {
        const created = await musicApi.createPlaylist(name, trackIds);
        setPlaylists(prev => [created, ...prev]);
    }, []);

    const updatePlaylist = useCallback(async (id: string, updates: { name?: string; trackIds?: string[] }) => {
        const updated = await musicApi.updatePlaylist(id, updates);
        setPlaylists(prev => prev.map(p => (p.id === id ? updated : p)));
    }, []);

    const deletePlaylist = useCallback(async (id: string) => {
        await musicApi.deletePlaylist(id);
        setPlaylists(prev => prev.filter(p => p.id !== id));
    }, []);

    const clearError = useCallback(() => setMusicError(null), []);

    return (
        <MusicContext.Provider
            value={{
                tracks,
                uploadedTracks,
                favorites,
                playlists,
                currentTrack,
                queue,
                isPlaying,
                currentTime,
                duration,
                volume,
                isLooping,
                loading,
                musicError,
                playTrack,
                togglePlayPause,
                playNext,
                playPrev,
                seekTo,
                setVolume,
                toggleLoop,
                uploadTrack,
                deleteUploadedTrack,
                toggleFavorite,
                createPlaylist,
                updatePlaylist,
                deletePlaylist,
                clearError
            }}
        >
            {children}
        </MusicContext.Provider>
    );
};

export const useMusic = () => useContext(MusicContext);
