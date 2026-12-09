/**
 * AppDataContext – central store for mood entries, journal entries,
 * streaks, and wellness goals.
 * Moods and journal entries persist in SQLite via the backend API and migrate/preserve
 * any existing localStorage records automatically.
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { moodsApi, journalApi, clearBackendUserData } from "../api/mindease-api";
import { useAuth } from "./AuthContext";

// ── Types ─────────────────────────────────────────────────────────────────────
export type MoodCategory = "student" | "professional";

export interface MoodEntry {
    id: string;
    date: string; // Local date string YYYY-MM-DD
    timestamp: number;
    score: number; // 1–5
    emoji: string;
    label: string;
    category?: MoodCategory;
    factors?: Record<string, number>;
    note?: string;
}

export interface JournalEntry {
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

export interface WellnessGoal {
    id: string;
    text: string;
    completed: boolean;
    createdAt: number;
}

export interface UserProfile {
    name: string;
    goals: WellnessGoal[];
    currentStreak: number;
    longestStreak: number;
    lastActiveDate: string;
    totalSessions: number;
}

interface AppDataContextValue {
    // Mood
    moodEntries: MoodEntry[];
    addMoodEntry: (entry: Omit<MoodEntry, "id" | "timestamp">) => void;
    deleteMoodEntry: (id: string) => void;

    // Journal
    journalEntries: JournalEntry[];
    addJournalEntry: (entry: Omit<JournalEntry, "id" | "timestamp">) => JournalEntry;
    updateJournalEntry: (id: string, updates: Partial<JournalEntry>) => void;
    deleteJournalEntry: (id: string) => void;

    // Profile
    profile: UserProfile;
    updateProfile: (updates: Partial<UserProfile>) => void;
    addGoal: (text: string) => void;
    toggleGoal: (id: string) => void;
    deleteGoal: (id: string) => void;
    recordSession: () => void;

    // Status & Utilities
    dataSyncError: string | null;
    clearAllData: () => void;
    exportData: () => void;
}

const defaultProfile: UserProfile = {
    name: "",
    goals: [],
    currentStreak: 0,
    longestStreak: 0,
    lastActiveDate: "",
    totalSessions: 0
};

const AppDataContext = createContext<AppDataContextValue>({} as AppDataContextValue);

function load<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
}

function save<T>(key: string, value: T): void {
    localStorage.setItem(key, JSON.stringify(value));
}

export function getLocalDateStr(d = new Date()): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function uid(): string {
    return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// ── Provider ──────────────────────────────────────────────────────────────────
export const AppDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { authReady, authRequired, user } = useAuth();
    const [moodEntries, setMoodEntries] = useState<MoodEntry[]>(() => load("me_moods", []));
    const [journalEntries, setJournalEntries] = useState<JournalEntry[]>(() => load("me_journal", []));
    const [profile, setProfile] = useState<UserProfile>(() => load("me_profile", defaultProfile));
    const [dataSyncError, setDataSyncError] = useState<string | null>(null);

    // Keep localStorage cache synchronized ONLY in Local Mode (never cache hosted user data in shared localStorage)
    useEffect(() => {
        if (!authRequired) save("me_moods", moodEntries);
    }, [moodEntries, authRequired]);
    useEffect(() => {
        if (!authRequired) save("me_journal", journalEntries);
    }, [journalEntries, authRequired]);
    useEffect(() => {
        save("me_profile", profile);
    }, [profile]);

    // Hydrate from backend; migrate localStorage ONLY in Local Mode
    useEffect(() => {
        if (!authReady) return;
        if (authRequired && !user) {
            setMoodEntries([]);
            setJournalEntries([]);
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const [remoteMoods, remoteJournal] = await Promise.all([moodsApi.list(), journalApi.list()]);
                if (cancelled) return;

                if (!authRequired) {
                    const localMoods = load<MoodEntry[]>("me_moods", []);
                    const remoteMoodIds = new Set(remoteMoods.map(m => m.id));
                    const missingMoods = localMoods.filter(m => !remoteMoodIds.has(m.id));
                    if (missingMoods.length > 0) {
                        await Promise.all(
                            missingMoods.map(m =>
                                moodsApi.create({
                                    ...m,
                                    category: m.category || "student",
                                    factors: m.factors || {}
                                })
                            )
                        );
                    }

                    const localJournal = load<JournalEntry[]>("me_journal", []);
                    const remoteJournalIds = new Set(remoteJournal.map(j => j.id));
                    const missingJournal = localJournal.filter(j => !remoteJournalIds.has(j.id));
                    if (missingJournal.length > 0) {
                        await Promise.all(missingJournal.map(j => journalApi.create(j)));
                    }

                    const [finalMoods, finalJournal] =
                        missingMoods.length > 0 || missingJournal.length > 0
                            ? await Promise.all([moodsApi.list(), journalApi.list()])
                            : [remoteMoods, remoteJournal];

                    if (!cancelled) {
                        setMoodEntries(finalMoods as MoodEntry[]);
                        setJournalEntries(finalJournal as JournalEntry[]);
                        setDataSyncError(null);
                    }
                } else {
                    setMoodEntries(remoteMoods as MoodEntry[]);
                    setJournalEntries(remoteJournal as JournalEntry[]);
                    setDataSyncError(null);
                }
            } catch (err: any) {
                if (!cancelled) {
                    console.warn("Backend data sync unavailable:", err?.message);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [authReady, authRequired, user?.id]);

    // ── Mood ─────────────────────────────────────────────────────────────────
    const addMoodEntry = useCallback((entry: Omit<MoodEntry, "id" | "timestamp">) => {
        const newEntry: MoodEntry = {
            ...entry,
            category: entry.category || "student",
            factors: entry.factors || {},
            id: uid(),
            timestamp: Date.now()
        };
        setMoodEntries(prev => [newEntry, ...prev]);
        moodsApi.create(newEntry).catch(err => {
            setDataSyncError(`Failed to save mood entry: ${err.message}`);
        });
    }, []);

    const deleteMoodEntry = useCallback((id: string) => {
        setMoodEntries(prev => prev.filter(e => e.id !== id));
        moodsApi.remove(id).catch(err => {
            setDataSyncError(`Failed to delete mood entry: ${err.message}`);
        });
    }, []);

    // ── Journal ───────────────────────────────────────────────────────────────
    const addJournalEntry = useCallback((entry: Omit<JournalEntry, "id" | "timestamp">): JournalEntry => {
        const now = Date.now();
        const newEntry: JournalEntry = { ...entry, id: uid(), timestamp: now, updatedAt: now };
        setJournalEntries(prev => [newEntry, ...prev]);
        journalApi.create(newEntry).catch(err => {
            setDataSyncError(`Failed to save journal entry: ${err.message}`);
        });
        return newEntry;
    }, []);

    const updateJournalEntry = useCallback((id: string, updates: Partial<JournalEntry>) => {
        const now = Date.now();
        setJournalEntries(prev => prev.map(e => (e.id === id ? { ...e, ...updates, updatedAt: now } : e)));
        journalApi.update(id, updates).catch(err => {
            setDataSyncError(`Failed to update journal entry: ${err.message}`);
        });
    }, []);

    const deleteJournalEntry = useCallback((id: string) => {
        setJournalEntries(prev => prev.filter(e => e.id !== id));
        journalApi.remove(id).catch(err => {
            setDataSyncError(`Failed to delete journal entry: ${err.message}`);
        });
    }, []);

    // ── Profile & Streak ──────────────────────────────────────────────────────
    const updateProfile = useCallback((updates: Partial<UserProfile>) => {
        setProfile(prev => ({ ...prev, ...updates }));
    }, []);

    const addGoal = useCallback((text: string) => {
        const goal: WellnessGoal = { id: uid(), text, completed: false, createdAt: Date.now() };
        setProfile(prev => ({ ...prev, goals: [...prev.goals, goal] }));
    }, []);

    const toggleGoal = useCallback((id: string) => {
        setProfile(prev => ({
            ...prev,
            goals: prev.goals.map(g => (g.id === id ? { ...g, completed: !g.completed } : g))
        }));
    }, []);

    const deleteGoal = useCallback((id: string) => {
        setProfile(prev => ({ ...prev, goals: prev.goals.filter(g => g.id !== id) }));
    }, []);

    const recordSession = useCallback(() => {
        const today = getLocalDateStr();
        setProfile(prev => {
            if (prev.lastActiveDate === today) return prev;
            const yesterdayDate = new Date();
            yesterdayDate.setDate(yesterdayDate.getDate() - 1);
            const yesterday = getLocalDateStr(yesterdayDate);
            const newStreak = prev.lastActiveDate === yesterday ? prev.currentStreak + 1 : 1;
            return {
                ...prev,
                lastActiveDate: today,
                currentStreak: newStreak,
                longestStreak: Math.max(prev.longestStreak, newStreak),
                totalSessions: prev.totalSessions + 1
            };
        });
    }, []);

    // ── Utilities ─────────────────────────────────────────────────────────────
    const clearAllData = useCallback(() => {
        setMoodEntries([]);
        setJournalEntries([]);
        setProfile(defaultProfile);
        ["me_moods", "me_journal", "me_profile"].forEach(k => localStorage.removeItem(k));
        clearBackendUserData().catch(err => console.warn("Failed to clear backend data:", err));
    }, []);

    const exportData = useCallback(() => {
        const data = { moodEntries, journalEntries, profile, exportedAt: new Date().toISOString() };
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `mindease_data_${getLocalDateStr()}.json`;
        a.click();
        URL.revokeObjectURL(url);
    }, [moodEntries, journalEntries, profile]);

    return (
        <AppDataContext.Provider
            value={{
                moodEntries,
                addMoodEntry,
                deleteMoodEntry,
                journalEntries,
                addJournalEntry,
                updateJournalEntry,
                deleteJournalEntry,
                profile,
                updateProfile,
                addGoal,
                toggleGoal,
                deleteGoal,
                recordSession,
                dataSyncError,
                clearAllData,
                exportData
            }}
        >
            {children}
        </AppDataContext.Provider>
    );
};

export const useAppData = () => useContext(AppDataContext);
export const useMoodData = () => {
    const { moodEntries, addMoodEntry, deleteMoodEntry } = useAppData();
    return { moodEntries, addMoodEntry, deleteMoodEntry };
};
export const useJournal = () => {
    const { journalEntries, addJournalEntry, updateJournalEntry, deleteJournalEntry } = useAppData();
    return { journalEntries, addJournalEntry, updateJournalEntry, deleteJournalEntry };
};
