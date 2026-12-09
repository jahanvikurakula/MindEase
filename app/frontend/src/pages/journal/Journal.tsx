/**
 * Journal page – write down thoughts, associate them with moods,
 * and browse past entries. Stored in localStorage.
 */
import React, { useState, useEffect, useRef } from "react";
import { Helmet } from "react-helmet-async";
import { useJournal } from "../../context/AppDataContext";
import styles from "./Journal.module.css";

const MOODS = [
    { score: 5, emoji: "😊", label: "Great" },
    { score: 4, emoji: "😌", label: "Calm" },
    { score: 3, emoji: "😐", label: "Okay" },
    { score: 2, emoji: "😟", label: "Down" },
    { score: 1, emoji: "😰", label: "Anxious" }
];

function getLocalDateStr(d = new Date()): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function Journal() {
    const { journalEntries, addJournalEntry, updateJournalEntry, deleteJournalEntry } = useJournal();
    const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [moodFilter, setMoodFilter] = useState<number | "all">("all");
    const [editingTitle, setEditingTitle] = useState("");
    const [editingContent, setEditingContent] = useState("");
    const [editingMood, setEditingMood] = useState<{ score: number; emoji: string } | undefined>(undefined);
    const syncedEntryIdRef = useRef<string | null>(null);

    // Get active entry
    const activeEntry = journalEntries.find(e => e.id === selectedEntryId) || null;

    // Select first entry on load if available
    useEffect(() => {
        if (journalEntries.length > 0 && !selectedEntryId) {
            setSelectedEntryId(journalEntries[0].id);
        }
    }, [journalEntries, selectedEntryId]);

    // Sync editing state only when the selected entry ID changes
    useEffect(() => {
        const currentId = activeEntry?.id ?? null;
        if (currentId === syncedEntryIdRef.current) return;
        syncedEntryIdRef.current = currentId;

        if (activeEntry) {
            setEditingTitle(activeEntry.title);
            setEditingContent(activeEntry.content);
            if (activeEntry.moodScore && activeEntry.moodEmoji) {
                setEditingMood({ score: activeEntry.moodScore, emoji: activeEntry.moodEmoji });
            } else {
                setEditingMood(undefined);
            }
        } else {
            setEditingTitle("");
            setEditingContent("");
            setEditingMood(undefined);
        }
    }, [activeEntry]);

    const handleCreateNew = () => {
        const todayStr = new Date().toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric"
        });
        const newEntry = addJournalEntry({
            title: `Journal - ${todayStr}`,
            content: "",
            date: getLocalDateStr(),
            tags: []
        });
        syncedEntryIdRef.current = newEntry.id;
        setSelectedEntryId(newEntry.id);
        setEditingTitle(newEntry.title);
        setEditingContent("");
        setEditingMood(undefined);
    };

    // Auto-save after a brief delay when editor fields actually differ from stored entry
    useEffect(() => {
        if (!selectedEntryId || !activeEntry || syncedEntryIdRef.current !== selectedEntryId) return;
        const nextTitle = editingTitle || "Untitled Entry";
        const hasChanges =
            nextTitle !== activeEntry.title ||
            editingContent !== activeEntry.content ||
            editingMood?.score !== activeEntry.moodScore ||
            editingMood?.emoji !== activeEntry.moodEmoji;
        if (!hasChanges) return;

        const timer = setTimeout(() => {
            updateJournalEntry(selectedEntryId, {
                title: nextTitle,
                content: editingContent,
                moodScore: editingMood?.score,
                moodEmoji: editingMood?.emoji
            });
        }, 600);
        return () => clearTimeout(timer);
    }, [editingTitle, editingContent, editingMood, selectedEntryId, activeEntry, updateJournalEntry]);

    const handleDelete = (id: string, e: React.MouseEvent) => {
        e.stopPropagation();
        if (window.confirm("Are you sure you want to delete this journal entry?")) {
            deleteJournalEntry(id);
            if (selectedEntryId === id) {
                syncedEntryIdRef.current = null;
                setSelectedEntryId(journalEntries.find(entry => entry.id !== id)?.id || null);
            }
        }
    };

    // Filtered entries
    const filteredEntries = journalEntries.filter(entry => {
        const query = searchQuery.toLowerCase();
        const matchesQuery =
            entry.title.toLowerCase().includes(query) || entry.content.toLowerCase().includes(query);
        const matchesMood = moodFilter === "all" || entry.moodScore === moodFilter;
        return matchesQuery && matchesMood;
    });

    const formatDate = (timestamp: number) => {
        return new Date(timestamp).toLocaleString(undefined, {
            weekday: "short",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit"
        });
    };

    return (
        <div className={styles.page}>
            <Helmet>
                <title>MindEase - Journal</title>
            </Helmet>

            <div className={styles.pageHeader}>
                <div>
                    <h1 className={styles.title}>Reflections Journal</h1>
                    <p className={styles.subtitle}>Write down your thoughts, capture moments, and discover patterns over time.</p>
                </div>
                <button className="btn btn-primary" onClick={handleCreateNew} id="new-journal-entry-btn">
                    <span>✍️</span> New Entry
                </button>
            </div>

            <div className={styles.container}>
                {/* ── Left Sidebar (List) ──────────────────────── */}
                <aside className={`glass-card ${styles.sidebar}`}>
                    <div className={styles.searchBox}>
                        <input
                            type="text"
                            placeholder="Search journal entries..."
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            className="me-input"
                            aria-label="Search journal entries"
                        />
                        <div className={styles.filterPills}>
                            <button
                                type="button"
                                className={`${styles.filterPill} ${moodFilter === "all" ? styles.filterPillActive : ""}`}
                                onClick={() => setMoodFilter("all")}
                            >
                                All
                            </button>
                            {MOODS.map(m => (
                                <button
                                    key={m.score}
                                    type="button"
                                    className={`${styles.filterPill} ${moodFilter === m.score ? styles.filterPillActive : ""}`}
                                    onClick={() => setMoodFilter(m.score)}
                                    title={`Filter by ${m.label}`}
                                >
                                    {m.emoji}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className={styles.entryList}>
                        {filteredEntries.length === 0 ? (
                            <div className={styles.emptyList}>
                                <span className={styles.emptyIcon}>📖</span>
                                <p>No entries found</p>
                            </div>
                        ) : (
                            filteredEntries.map(entry => {
                                const isActive = entry.id === selectedEntryId;
                                return (
                                    <div
                                        key={entry.id}
                                        className={`${styles.entryCard} ${isActive ? styles.activeEntryCard : ""}`}
                                        onClick={() => setSelectedEntryId(entry.id)}
                                    >
                                        <div className={styles.entryCardHeader}>
                                            <span className={styles.entryDate}>{formatDate(entry.timestamp)}</span>
                                            {entry.moodEmoji && (
                                                <span className={styles.entryMoodBadge} title={`Felt ${entry.moodScore}/5`}>
                                                    {entry.moodEmoji}
                                                </span>
                                            )}
                                        </div>
                                        <h4 className={styles.entryCardTitle}>{entry.title || "Untitled"}</h4>
                                        <p className={styles.entryCardSnippet}>
                                            {entry.content ? entry.content.slice(0, 80) + (entry.content.length > 80 ? "..." : "") : "Start writing..."}
                                        </p>
                                        <button
                                            className={styles.deleteBtn}
                                            onClick={e => handleDelete(entry.id, e)}
                                            title="Delete entry"
                                            aria-label="Delete entry"
                                        >
                                            🗑️
                                        </button>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </aside>

                {/* ── Right Content (Editor) ───────────────────── */}
                <section className={`glass-card ${styles.editorArea}`}>
                    {selectedEntryId && activeEntry ? (
                        <div className={styles.editor}>
                            <div className={styles.editorHeader}>
                                <input
                                    type="text"
                                    value={editingTitle}
                                    onChange={e => setEditingTitle(e.target.value)}
                                    placeholder="Give your reflection a title..."
                                    className={styles.titleInput}
                                    aria-label="Journal entry title"
                                />
                                <span className={styles.saveIndicator}>Autosaved</span>
                            </div>

                            <div className={styles.moodSelectorSection}>
                                <span className={styles.moodLabel}>How did you feel when writing this?</span>
                                <div className={styles.moodOptions}>
                                    {MOODS.map(m => {
                                        const isSelected = editingMood?.score === m.score;
                                        return (
                                            <button
                                                key={m.score}
                                                type="button"
                                                onClick={() =>
                                                    setEditingMood(isSelected ? undefined : { score: m.score, emoji: m.emoji })
                                                }
                                                className={`${styles.moodBtn} ${isSelected ? styles.selectedMoodBtn : ""}`}
                                                title={m.label}
                                            >
                                                <span className={styles.moodEmoji}>{m.emoji}</span>
                                                <span className={styles.moodText}>{m.label}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <textarea
                                value={editingContent}
                                onChange={e => setEditingContent(e.target.value)}
                                placeholder="Pour your thoughts onto this page... MindEase is a safe place to share."
                                className={styles.contentInput}
                                aria-label="Journal entry content"
                            />
                        </div>
                    ) : (
                        <div className={styles.noActiveEditor}>
                            <div className={styles.welcomeIllustration}>🌿</div>
                            <h3>Your safe journaling space</h3>
                            <p>Reflecting on your feelings helps you process thoughts, reduce stress, and track personal growth.</p>
                            <button className="btn btn-primary" onClick={handleCreateNew}>
                                Write Your First Entry
                            </button>
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}

