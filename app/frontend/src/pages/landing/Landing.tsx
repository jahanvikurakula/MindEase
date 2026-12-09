/**
 * Landing Page – MindEase home/welcome screen.
 * Features hero section, feature highlights, daily affirmation,
 * mood widget, and CTA button.
 */
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useAppData, getLocalDateStr } from "../../context/AppDataContext";
import { WellnessTip } from "../../components/WellnessTip/WellnessTip";
import styles from "./Landing.module.css";

const AFFIRMATIONS = [
    "You are stronger than you think, braver than you feel.",
    "Every day is a fresh start. You've got this.",
    "Your feelings are valid. You deserve care and compassion.",
    "Small steps forward are still progress. Be proud.",
    "You are not alone. Support is always here.",
    "It's okay to rest. Recovery is part of growth.",
    "You have survived every difficult day so far.",
    "Healing is not linear — and that's perfectly okay.",
    "Your mental health matters. You matter.",
    "Today, be gentle with yourself."
];

const FEATURES = [
    {
        icon: "💬",
        title: "Empathetic AI Chat",
        desc: "Share your thoughts with a compassionate AI that listens, supports, and guides without judgment."
    },
    {
        icon: "📊",
        title: "Mood Tracking",
        desc: "Track your emotional journey with beautiful charts and discover patterns in your well-being."
    },
    {
        icon: "📓",
        title: "Private Journal",
        desc: "Write freely in your personal journal — a safe space for reflection and self-discovery."
    },
    {
        icon: "🌬️",
        title: "Breathing Exercises",
        desc: "Guided breathing animations to calm anxiety and restore peace in minutes."
    },
    {
        icon: "📚",
        title: "Resource Library",
        desc: "Curated articles on stress, mindfulness, sleep, and mental wellness from trusted sources."
    },
    {
        icon: "🎯",
        title: "Wellness Goals",
        desc: "Set personal wellness intentions and build healthy streaks one day at a time."
    }
];

const MOOD_OPTIONS = [
    { score: 5, emoji: "😊", label: "Great" },
    { score: 4, emoji: "🙂", label: "Good" },
    { score: 3, emoji: "😐", label: "Okay" },
    { score: 2, emoji: "😟", label: "Low" },
    { score: 1, emoji: "😔", label: "Rough" }
];

const Landing: React.FC = () => {
    const { moodEntries, addMoodEntry, profile } = useAppData();
    const [affirmation] = useState(() => {
        const idx = new Date().getDate() % AFFIRMATIONS.length;
        return AFFIRMATIONS[idx];
    });
    const [todayMood, setTodayMood] = useState<number | null>(null);
    const [moodSaved, setMoodSaved] = useState(false);

    // Check if mood was already logged today
    useEffect(() => {
        const today = getLocalDateStr();
        const todayEntry = moodEntries.find(e => e.date === today);
        if (todayEntry) {
            setTodayMood(todayEntry.score);
            setMoodSaved(true);
        }
    }, [moodEntries]);

    const handleMoodSelect = (score: number, emoji: string, label: string) => {
        if (moodSaved) return;
        const today = getLocalDateStr();
        addMoodEntry({ date: today, score, emoji, label });
        setTodayMood(score);
        setMoodSaved(true);
    };

    const timeOfDay = (): string => {
        const h = new Date().getHours();
        if (h < 12) return "morning";
        if (h < 17) return "afternoon";
        return "evening";
    };

    return (
        <>
            <Helmet>
                <title>MindEase – Your AI Wellness Companion</title>
                <meta name="description" content="AI-powered mental health support for stress, anxiety, mindfulness, and emotional well-being." />
            </Helmet>

            <div className={styles.landing}>
                {/* ── Hero Section ── */}
                <section className={styles.hero}>
                    <div className={styles.heroContent}>
                        <div className={styles.heroBadge}>
                            <span>🌿</span>
                            <span>Your mental wellness starts here</span>
                        </div>

                        <h1 className={styles.heroTitle}>
                            Hello{profile.name ? `, ${profile.name}` : ""}! Good {timeOfDay()}.
                            <br />
                            <span className={styles.heroTitleAccent}>How are you feeling?</span>
                        </h1>

                        <p className={styles.heroSubtitle}>
                            MindEase is your compassionate AI companion — here to listen, support, and guide you through every emotion.
                        </p>

                        <div className={styles.heroActions}>
                            <Link to="/chat" className={`btn btn-primary btn-lg ${styles.ctaBtn}`} id="start-chat-btn">
                                💬 Start a Conversation
                            </Link>
                            <Link to="/mood" className={`btn btn-secondary btn-lg`} id="track-mood-btn">
                                📊 Track Your Mood
                            </Link>
                        </div>
                    </div>

                    <div className={styles.heroVisual}>
                        <div className={styles.heroOrb}>
                            <div className={styles.heroOrbInner}>🌿</div>
                        </div>
                        <div className={styles.heroOrbRing1} />
                        <div className={styles.heroOrbRing2} />
                    </div>
                </section>

                {/* ── Quick Mood Check-In ── */}
                <section className={`${styles.moodWidget} glass-card fade-in`}>
                    <div className={styles.moodWidgetHeader}>
                        <h3>Today's Mood Check-In</h3>
                        {moodSaved && <span className="badge badge-teal">✓ Logged</span>}
                    </div>
                    {moodSaved ? (
                        <div className={styles.moodSaved}>
                            <span className={styles.moodSavedEmoji}>
                                {MOOD_OPTIONS.find(m => m.score === todayMood)?.emoji}
                            </span>
                            <p>
                                Feeling <strong>{MOOD_OPTIONS.find(m => m.score === todayMood)?.label}</strong> today.
                                Keep going — you're doing great.
                            </p>
                        </div>
                    ) : (
                        <div className={styles.moodOptions}>
                            {MOOD_OPTIONS.map(m => (
                                <button
                                    key={m.score}
                                    className={`${styles.moodBtn} ${todayMood === m.score ? styles.moodBtnActive : ""}`}
                                    onClick={() => handleMoodSelect(m.score, m.emoji, m.label)}
                                    aria-label={`Mood: ${m.label}`}
                                    id={`mood-btn-${m.label.toLowerCase()}`}
                                >
                                    <span className={styles.moodBtnEmoji}>{m.emoji}</span>
                                    <span className={styles.moodBtnLabel}>{m.label}</span>
                                </button>
                            ))}
                        </div>
                    )}
                </section>

                {/* ── Daily Wellness Tip & Affirmation ── */}
                <section className="fade-in">
                    <WellnessTip />
                </section>

                <section className={`${styles.affirmation} fade-in`}>
                    <div className={styles.affirmationQuote}>
                        <span className={styles.affirmationIcon}>✨</span>
                        <p className={styles.affirmationText}>"{affirmation}"</p>
                    </div>
                    <span className={styles.affirmationLabel}>Today's Affirmation</span>
                </section>

                {/* ── Features Grid ── */}
                <section className={styles.features}>
                    <h2 className={styles.sectionTitle}>Everything you need to thrive</h2>
                    <div className={`${styles.featuresGrid} stagger-children`}>
                        {FEATURES.map((f, i) => (
                            <div key={i} className={`${styles.featureCard} glass-card`}>
                                <div className={styles.featureIcon}>{f.icon}</div>
                                <h4>{f.title}</h4>
                                <p>{f.desc}</p>
                            </div>
                        ))}
                    </div>
                </section>

                {/* ── Stats Row (if user has data) ── */}
                {profile.totalSessions > 0 && (
                    <section className={`${styles.statsRow} fade-in`}>
                        <div className={`${styles.statCard} glass-card`}>
                            <span className={styles.statValue}>🔥 {profile.currentStreak}</span>
                            <span className={styles.statLabel}>Day Streak</span>
                        </div>
                        <div className={`${styles.statCard} glass-card`}>
                            <span className={styles.statValue}>{profile.totalSessions}</span>
                            <span className={styles.statLabel}>Sessions</span>
                        </div>
                        <div className={`${styles.statCard} glass-card`}>
                            <span className={styles.statValue}>{moodEntries.length}</span>
                            <span className={styles.statLabel}>Mood Logs</span>
                        </div>
                    </section>
                )}

                {/* ── Disclaimer ── */}
                <div className={styles.disclaimer}>
                    ⚠️ MindEase is an AI companion and is <strong>not a substitute</strong> for professional mental health care.
                    If you are in crisis, please contact a qualified mental health professional or call a crisis helpline immediately.
                </div>
            </div>
        </>
    );
};

export default Landing;
