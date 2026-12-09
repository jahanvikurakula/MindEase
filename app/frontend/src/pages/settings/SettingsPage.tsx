/**
 * Settings Page – user profile editing, wellness goals,
 * AI configuration display, theme toggles, and data backup/reset.
 */
import React, { useState, useEffect } from "react";
import { Helmet } from "react-helmet-async";
import { useAppData } from "../../context/AppDataContext";
import { useTheme } from "../../context/ThemeContext";
import { configApi, AppConfig } from "../../api/mindease-api";
import styles from "./SettingsPage.module.css";

export default function SettingsPage() {
    const {
        profile,
        updateProfile,
        addGoal,
        toggleGoal,
        deleteGoal,
        clearAllData,
        exportData
    } = useAppData();

    const { theme, toggleTheme } = useTheme();

    const [userName, setUserName] = useState(profile.name || "");
    const [newGoalText, setNewGoalText] = useState("");
    const [aiConfig, setAiConfig] = useState<AppConfig | null>(null);
    const [showClearedMsg, setShowClearedMsg] = useState(false);

    // Save user profile name on change only when it differs
    useEffect(() => {
        if (userName === profile.name) return;
        const timer = setTimeout(() => {
            updateProfile({ name: userName });
        }, 600);
        return () => clearTimeout(timer);
    }, [userName, profile.name, updateProfile]);

    // Fetch AI config information from the backend
    useEffect(() => {
        configApi()
            .then(cfg => setAiConfig(cfg))
            .catch(err => console.error("Could not load AI configuration:", err));
    }, []);

    const handleAddGoal = (e: React.FormEvent) => {
        e.preventDefault();
        if (newGoalText.trim()) {
            addGoal(newGoalText.trim());
            setNewGoalText("");
        }
    };

    const handleClearData = () => {
        if (window.confirm("WARNING: This will permanently delete all your logged moods, journal entries, streaks, and settings. This cannot be undone. Proceed?")) {
            clearAllData();
            setUserName("");
            setShowClearedMsg(true);
            setTimeout(() => setShowClearedMsg(false), 3000);
        }
    };

    return (
        <div className={styles.page}>
            <Helmet>
                <title>MindEase - Settings</title>
            </Helmet>

            <div className={styles.pageHeader}>
                <h1 className={styles.title}>Settings</h1>
                <p className={styles.subtitle}>Customize your wellness companion profile and manage your personal data.</p>
            </div>

            <div className={styles.grid}>
                {/* ── Section: User Profile & Goals ────────────── */}
                <section className={`glass-card ${styles.section}`}>
                    <h2 className={styles.sectionTitle}>👤 Personal Profile</h2>

                    <div className={styles.fieldGroup}>
                        <label htmlFor="name-input" className={styles.label}>Your Name</label>
                        <input
                            id="name-input"
                            type="text"
                            value={userName}
                            onChange={e => setUserName(e.target.value)}
                            placeholder="Introduce yourself..."
                            className="me-input"
                        />
                        <span className={styles.helpText}>MindEase uses this name to personalize greeting cards.</span>
                    </div>

                    <div className={styles.divider} />

                    <h3 className={styles.subsectionTitle}>🎯 Active Wellness Goals</h3>
                    <form onSubmit={handleAddGoal} className={styles.goalForm}>
                        <input
                            type="text"
                            value={newGoalText}
                            onChange={e => setNewGoalText(e.target.value)}
                            placeholder="Add a goal (e.g. Meditate for 10 mins)..."
                            className="me-input"
                        />
                        <button type="submit" className="btn btn-primary btn-sm">
                            Add
                        </button>
                    </form>

                    <div className={styles.goalList}>
                        {profile.goals.length === 0 ? (
                            <p className={styles.noGoals}>No active goals. Add some above to start tracking!</p>
                        ) : (
                            profile.goals.map(goal => (
                                <div key={goal.id} className={styles.goalItem}>
                                    <label className={styles.goalLabel}>
                                        <input
                                            type="checkbox"
                                            checked={goal.completed}
                                            onChange={() => toggleGoal(goal.id)}
                                            className={styles.checkbox}
                                        />
                                        <span className={goal.completed ? styles.goalCompleted : ""}>
                                            {goal.text}
                                        </span>
                                    </label>
                                    <button
                                        type="button"
                                        onClick={() => deleteGoal(goal.id)}
                                        className={styles.deleteGoalBtn}
                                        title="Delete goal"
                                        aria-label="Delete goal"
                                    >
                                        ❌
                                    </button>
                                </div>
                            ))
                        )}
                    </div>
                </section>

                {/* ── Section: App Preferences & Info ─────────── */}
                <div className={styles.verticalGroup}>
                    <section className={`glass-card ${styles.section}`}>
                        <h2 className={styles.sectionTitle}>🎨 Look & Feel</h2>

                        <div className={styles.settingRow}>
                            <div>
                                <h4 className={styles.settingName}>App Theme</h4>
                                <p className={styles.settingDesc}>Toggle between dark mode and light mode.</p>
                            </div>
                            <button
                                type="button"
                                onClick={toggleTheme}
                                className="btn btn-secondary"
                                style={{ textTransform: "capitalize" }}
                            >
                                {theme === "light" ? "🌙 Dark Mode" : "☀️ Light Mode"}
                            </button>
                        </div>
                    </section>

                    <section className={`glass-card ${styles.section}`}>
                        <h2 className={styles.sectionTitle}>⚙️ AI Configuration</h2>
                        <div className={styles.aiConfigBox}>
                            <div className={styles.configItem}>
                                <span className={styles.configLabel}>Status:</span>
                                <span className={styles.configValueOnline}>🟢 Connected</span>
                            </div>
                            <div className={styles.configItem}>
                                <span className={styles.configLabel}>Active AI Provider:</span>
                                <span className={styles.configValue} style={{ textTransform: "capitalize" }}>
                                    {aiConfig?.aiProvider || "Loading..."}
                                </span>
                            </div>
                            <p className={styles.aiConfigDisclaimer}>
                                The chatbot is equipped with a custom system prompt focused on supportive, empathetic mental health coaching.
                            </p>
                        </div>
                    </section>

                    <section className={`glass-card ${styles.section}`}>
                        <h2 className={styles.sectionTitle}>💾 Data & Privacy</h2>
                        <p className={styles.dataIntro}>
                            All your mood logs, journal entries, and progress are stored entirely in your local browser storage. We never upload your personal reflections to any server.
                        </p>

                        <div className={styles.dataButtons}>
                            <button onClick={exportData} className="btn btn-secondary btn-sm" style={{ flex: 1 }}>
                                📤 Export Data (JSON)
                            </button>
                            <button onClick={handleClearData} className="btn btn-danger btn-sm" style={{ flex: 1 }}>
                                🗑️ Clear All Data
                            </button>
                        </div>

                        {showClearedMsg && (
                            <div className={styles.clearedAlert}>
                                ✅ All local data has been successfully wiped.
                            </div>
                        )}
                    </section>
                </div>
            </div>

            <footer className={styles.disclaimerSection}>
                <h4>⚕️ Medical Disclaimer</h4>
                <p>
                    MindEase is an AI-powered conversational agent designed to support emotional well-being and personal growth. It is not a licensed therapist, clinical tool, or medical diagnosis device. If you are experiencing a mental health crisis or need professional medical attention, please consult a primary care physician or contact emergency support services.
                </p>
            </footer>
        </div>
    );
}

