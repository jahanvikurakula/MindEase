/**
 * MoodTracker page – Student and Professional mood categories,
 * intensity selection, factor ratings, weekly/monthly trends, and SQLite persistence.
 */
import React, { useMemo, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Link } from "react-router-dom";
import { useMoodData, useAppData, getLocalDateStr, MoodCategory } from "../../context/AppDataContext";
import { MoodChart } from "../../components/MoodChart/MoodChart";
import styles from "./MoodTracker.module.css";

const MOODS = [
    { score: 5, emoji: "😊", label: "Great", color: "#6EC6C6" },
    { score: 4, emoji: "🙂", label: "Good", color: "#A8D8B9" },
    { score: 3, emoji: "😐", label: "Okay", color: "#FFE66D" },
    { score: 2, emoji: "😟", label: "Low", color: "#FFA94D" },
    { score: 1, emoji: "😔", label: "Rough", color: "#FF6B6B" }
];

const CATEGORY_FACTORS: Record<MoodCategory, string[]> = {
    student: ["Academic pressure", "Exam stress", "College life", "Personal feelings", "Study burnout"],
    professional: ["Workplace stress", "Work-life balance", "Productivity", "Career pressure", "Professional burnout"]
};

const defaultFactorRatings = (category: MoodCategory): Record<string, number> =>
    Object.fromEntries(CATEGORY_FACTORS[category].map(f => [f, 3]));

const MoodTracker: React.FC = () => {
    const { moodEntries, addMoodEntry, deleteMoodEntry } = useMoodData();
    const { profile } = useAppData();

    const [activeCategory, setActiveCategory] = useState<MoodCategory>("student");
    const [selectedScore, setSelectedScore] = useState<number | null>(null);
    const [factors, setFactors] = useState<Record<string, number>>(() => defaultFactorRatings("student"));
    const [note, setNote] = useState("");
    const [saved, setSaved] = useState(false);

    const [trendWindow, setTrendWindow] = useState<7 | 30>(7);
    const [historyFilter, setHistoryFilter] = useState<"all" | MoodCategory>("all");

    const today = getLocalDateStr();
    const todayEntry = moodEntries.find(e => e.date === today && (e.category || "student") === activeCategory);

    const handleCategorySwitch = (cat: MoodCategory) => {
        setActiveCategory(cat);
        setFactors(defaultFactorRatings(cat));
        setSelectedScore(null);
    };

    const handleFactorChange = (factor: string, val: number) => {
        setFactors(prev => ({ ...prev, [factor]: val }));
    };

    const handleLog = () => {
        if (!selectedScore) return;
        const mood = MOODS.find(m => m.score === selectedScore)!;
        addMoodEntry({
            date: today,
            score: selectedScore,
            emoji: mood.emoji,
            label: mood.label,
            category: activeCategory,
            factors,
            note: note.trim()
        });
        setSaved(true);
        setNote("");
        setSelectedScore(null);
        setTimeout(() => setSaved(false), 3000);
    };

    const filteredEntries = useMemo(() => {
        if (historyFilter === "all") return moodEntries;
        return moodEntries.filter(e => (e.category || "student") === historyFilter);
    }, [moodEntries, historyFilter]);

    const chartEntries = useMemo(() => {
        if (historyFilter === "all") return moodEntries;
        return filteredEntries;
    }, [moodEntries, filteredEntries, historyFilter]);

    const windowEntries = useMemo(() => {
        const cutoff = Date.now() - trendWindow * 86400000;
        return filteredEntries.filter(e => e.timestamp >= cutoff);
    }, [filteredEntries, trendWindow]);

    const avgMood = windowEntries.length
        ? (windowEntries.reduce((s, e) => s + e.score, 0) / windowEntries.length).toFixed(1)
        : null;

    const topFactorInsight = useMemo(() => {
        const totals: Record<string, { sum: number; count: number }> = {};
        for (const entry of windowEntries) {
            if (!entry.factors) continue;
            for (const [k, v] of Object.entries(entry.factors)) {
                if (typeof v !== "number") continue;
                totals[k] = totals[k] || { sum: 0, count: 0 };
                totals[k].sum += v;
                totals[k].count += 1;
            }
        }
        const ranked = Object.entries(totals)
            .map(([name, d]) => ({ name, avg: d.sum / d.count }))
            .sort((a, b) => b.avg - a.avg);
        return ranked[0] || null;
    }, [windowEntries]);

    return (
        <>
            <Helmet>
                <title>Mood Tracker – MindEase</title>
                <meta name="description" content="Track your daily Student or Professional mood patterns with MindEase." />
            </Helmet>

            <div className={styles.page}>
                <div className={styles.pageHeader}>
                    <div>
                        <h1>Mood Tracker</h1>
                        <p>Track how you feel each day across Student and Professional life.</p>
                    </div>
                    <div className={styles.statsRow}>
                        <div className={`${styles.statCard} glass-card`}>
                            <span className={styles.statVal}>🔥 {profile.currentStreak}</span>
                            <span className={styles.statLabel}>Day Streak</span>
                        </div>
                        <div className={`${styles.statCard} glass-card`}>
                            <span className={styles.statVal}>{moodEntries.length}</span>
                            <span className={styles.statLabel}>Total Logs</span>
                        </div>
                        {avgMood && (
                            <div className={`${styles.statCard} glass-card`}>
                                <span className={styles.statVal}>{avgMood}/5</span>
                                <span className={styles.statLabel}>{trendWindow}-Day Avg</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* ── Category Tabs ── */}
                <div className={styles.categoryBar} role="tablist" aria-label="Mood tracker category">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeCategory === "student"}
                        className={`${styles.categoryBtn} ${activeCategory === "student" ? styles.categoryBtnActive : ""}`}
                        onClick={() => handleCategorySwitch("student")}
                        id="mood-cat-student"
                    >
                        Student Mood Tracker
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeCategory === "professional"}
                        className={`${styles.categoryBtn} ${activeCategory === "professional" ? styles.categoryBtnActive : ""}`}
                        onClick={() => handleCategorySwitch("professional")}
                        id="mood-cat-professional"
                    >
                        Professional Mood Tracker
                    </button>
                </div>

                <div className={styles.grid}>
                    {/* ── Log Today's Mood ── */}
                    <div className={`${styles.logCard} glass-card`}>
                        <div className={styles.logHeader}>
                            <h3>
                                {activeCategory === "student" ? "Student Check-In" : "Professional Check-In"}
                            </h3>
                            {todayEntry && <span className="badge badge-teal">✓ Logged today</span>}
                        </div>

                        {todayEntry ? (
                            <div className={styles.alreadyLogged}>
                                <span className={styles.bigEmoji}>{todayEntry.emoji}</span>
                                <div className={styles.loggedInfo}>
                                    <p>
                                        <strong>Feeling {todayEntry.label}</strong> ({todayEntry.score}/5)
                                    </p>
                                    {todayEntry.note && <p className={styles.noteText}>"{todayEntry.note}"</p>}
                                    {todayEntry.factors && Object.keys(todayEntry.factors).length > 0 && (
                                        <div className={styles.factorChips}>
                                            {Object.entries(todayEntry.factors).map(([k, v]) => (
                                                <span key={k} className={styles.factorChip}>
                                                    {k}: {v}/5
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                    <button
                                        className="btn btn-ghost btn-sm"
                                        onClick={() => deleteMoodEntry(todayEntry.id)}
                                        style={{ marginTop: "0.5rem" }}
                                    >
                                        Re-log
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <>
                                <p className={styles.subLabel}>1. Select your overall mood intensity</p>
                                <div className={styles.moodSelector}>
                                    {MOODS.map(m => (
                                        <button
                                            key={m.score}
                                            className={`${styles.moodBtn} ${selectedScore === m.score ? styles.moodBtnActive : ""}`}
                                            onClick={() => setSelectedScore(m.score)}
                                            style={selectedScore === m.score ? { borderColor: m.color, boxShadow: `0 4px 15px ${m.color}40` } : {}}
                                            id={`mood-select-${m.label.toLowerCase()}`}
                                            aria-label={m.label}
                                        >
                                            <span className={styles.moodEmoji}>{m.emoji}</span>
                                            <span className={styles.moodLabel}>{m.label}</span>
                                        </button>
                                    ))}
                                </div>

                                <p className={styles.subLabel}>
                                    2. Rate today&apos;s {activeCategory === "student" ? "student" : "workplace"} factors (1 = low, 5 = high)
                                </p>
                                <div className={styles.factorsGrid}>
                                    {CATEGORY_FACTORS[activeCategory].map(factor => (
                                        <div key={factor} className={styles.factorRow}>
                                            <div className={styles.factorLabelRow}>
                                                <span>{factor}</span>
                                                <span className={styles.factorValue}>{factors[factor] ?? 3}/5</span>
                                            </div>
                                            <input
                                                type="range"
                                                min={1}
                                                max={5}
                                                step={1}
                                                value={factors[factor] ?? 3}
                                                onChange={e => handleFactorChange(factor, Number(e.target.value))}
                                                className={styles.factorSlider}
                                                aria-label={factor}
                                            />
                                        </div>
                                    ))}
                                </div>

                                <div className={`${styles.noteArea} fade-in`}>
                                    <textarea
                                        className="me-input"
                                        placeholder="Add an optional reflection or note..."
                                        value={note}
                                        onChange={e => setNote(e.target.value)}
                                        rows={2}
                                        id="mood-note-input"
                                    />
                                    <button
                                        className="btn btn-primary"
                                        onClick={handleLog}
                                        disabled={!selectedScore}
                                        id="log-mood-btn"
                                    >
                                        {saved ? "✓ Logged!" : "Log Mood"}
                                    </button>
                                </div>
                            </>
                        )}
                    </div>

                    {/* ── Trends & Chart ── */}
                    <div className={`${styles.chartCard} glass-card`}>
                        <div className={styles.chartHeader}>
                            <h3>{trendWindow === 7 ? "Weekly Trend (7 Days)" : "Monthly Trend (30 Days)"}</h3>
                            <div className={styles.toggleGroup}>
                                <button
                                    type="button"
                                    className={`${styles.miniBtn} ${trendWindow === 7 ? styles.miniBtnActive : ""}`}
                                    onClick={() => setTrendWindow(7)}
                                >
                                    Weekly
                                </button>
                                <button
                                    type="button"
                                    className={`${styles.miniBtn} ${trendWindow === 30 ? styles.miniBtnActive : ""}`}
                                    onClick={() => setTrendWindow(30)}
                                >
                                    Monthly
                                </button>
                            </div>
                        </div>
                        <MoodChart entries={chartEntries} days={trendWindow} />

                        {topFactorInsight && (
                            <div className={styles.insightBox}>
                                <strong>Trend Insight:</strong> Highest rated factor over the last {trendWindow} days is{" "}
                                <span>{topFactorInsight.name}</span> ({topFactorInsight.avg.toFixed(1)}/5).
                            </div>
                        )}
                    </div>
                </div>

                {/* ── Recent Entries ── */}
                <div className={`${styles.historyCard} glass-card`}>
                    <div className={styles.historyHeaderRow}>
                        <h3>Mood History</h3>
                        <div className={styles.toggleGroup}>
                            {(["all", "student", "professional"] as const).map(f => (
                                <button
                                    key={f}
                                    type="button"
                                    className={`${styles.miniBtn} ${historyFilter === f ? styles.miniBtnActive : ""}`}
                                    onClick={() => setHistoryFilter(f)}
                                >
                                    {f === "all" ? "All" : f === "student" ? "Student" : "Professional"}
                                </button>
                            ))}
                        </div>
                    </div>

                    {filteredEntries.length > 0 ? (
                        <div className={styles.historyList}>
                            {filteredEntries.slice(0, 20).map(entry => {
                                const mood = MOODS.find(m => m.score === entry.score);
                                const catLabel = (entry.category || "student") === "professional" ? "Professional" : "Student";
                                return (
                                    <div key={entry.id} className={styles.historyItem}>
                                        <span className={styles.historyEmoji}>{entry.emoji}</span>
                                        <div className={styles.historyInfo}>
                                            <div className={styles.historyTop}>
                                                <div className={styles.historyTitleGroup}>
                                                    <span className={styles.historyLabel} style={{ color: mood?.color }}>
                                                        {entry.label} ({entry.score}/5)
                                                    </span>
                                                    <span className="badge badge-blue">{catLabel}</span>
                                                </div>
                                                <span className={styles.historyDate}>
                                                    {new Date(entry.timestamp).toLocaleString(undefined, {
                                                        month: "short",
                                                        day: "numeric",
                                                        hour: "numeric",
                                                        minute: "2-digit"
                                                    })}
                                                </span>
                                            </div>
                                            {entry.note && <p className={styles.historyNote}>"{entry.note}"</p>}
                                            {entry.factors && Object.keys(entry.factors).length > 0 && (
                                                <div className={styles.factorChips}>
                                                    {Object.entries(entry.factors).map(([k, v]) => (
                                                        <span key={k} className={styles.factorChip}>
                                                            {k}: {v}/5
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                        <button
                                            className={styles.deleteBtn}
                                            onClick={() => deleteMoodEntry(entry.id)}
                                            aria-label="Delete entry"
                                        >
                                            ×
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div className={styles.emptyState}>
                            <p>No mood entries in this category yet. Log your mood above!</p>
                            <Link to="/chat" className="btn btn-secondary btn-sm">Talk to MindEase</Link>
                        </div>
                    )}
                </div>

                {profile.currentStreak >= 3 && (
                    <div className={`${styles.streakBanner} fade-in`}>
                        <span className={styles.streakIcon}>🏆</span>
                        <div>
                            <strong>{profile.currentStreak}-day streak!</strong>
                            <p>You&apos;re building a healthy habit. Keep it up!</p>
                        </div>
                    </div>
                )}
            </div>
        </>
    );
};

export default MoodTracker;
