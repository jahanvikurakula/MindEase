/**
 * Resources page – curated list of reputable mental health guides,
 * articles, helplines, and digital tools.
 */
import React, { useState } from "react";
import { Helmet } from "react-helmet-async";
import styles from "./Resources.module.css";

interface Resource {
    title: string;
    description: string;
    link: string;
    icon: string;
    tag: string;
    recommended?: boolean;
}

const CATEGORIES = [
    { id: "all", label: "All Resources", icon: "🌱" },
    { id: "anxiety", label: "Anxiety & Stress", icon: "🍃" },
    { id: "mindfulness", label: "Mindfulness", icon: "🧘" },
    { id: "sleep", label: "Sleep & Rest", icon: "🌙" },
    { id: "crisis", label: "Crisis Support", icon: "🆘" }
];

const RESOURCES_DATA: Resource[] = [
    {
        title: "988 Suicide & Crisis Lifeline",
        description: "Free, confidential, 24/7 support for anyone in suicidal crisis or emotional distress. Call or text 988 (USA/Canada).",
        link: "https://988lifeline.org/",
        icon: "📞",
        tag: "crisis",
        recommended: true
    },
    {
        title: "Crisis Text Line",
        description: "Text HOME to 741741 to connect with a crisis counselor 24/7 via text messages (USA, UK, Canada).",
        link: "https://www.crisistextline.org/",
        icon: "💬",
        tag: "crisis",
        recommended: true
    },
    {
        title: "Befrienders Worldwide",
        description: "Find support hotlines, crisis centers, and suicide prevention resources in countries outside North America.",
        link: "https://www.befrienders.org/",
        icon: "🌍",
        tag: "crisis"
    },
    {
        title: "Mindfulness for Beginners – Headspace Guide",
        description: "A complete introductory guide to start meditating, learning how to breathe, and building daily mindfulness.",
        link: "https://www.headspace.com/mindfulness",
        icon: "🧠",
        tag: "mindfulness",
        recommended: true
    },
    {
        title: "Calm: Breathing exercises & Meditation",
        description: "Guided meditations, breathing exercises, and soothing soundscapes to lower stress and help sleep.",
        link: "https://www.calm.com/",
        icon: "🌊",
        tag: "mindfulness"
    },
    {
        title: "Box Breathing Guide – Healthline",
        description: "Learn how box breathing (4-4-4-4 technique) can calm your nervous system and relieve acute stress.",
        link: "https://www.healthline.com/health/box-breathing",
        icon: "⏹️",
        tag: "anxiety"
    },
    {
        title: "Anxiety and Depression Association of America",
        description: "Find helpful educational articles, treatment locators, statistics, and support communities.",
        link: "https://adaa.org/",
        icon: "🏫",
        tag: "anxiety"
    },
    {
        title: "Sleep Foundation – Healthy Sleep Habits",
        description: "Expert advice on sleep hygiene, creating an ideal bedtime environment, and improving sleep quality.",
        link: "https://www.sleepfoundation.org/sleep-hygiene",
        icon: "🛏️",
        tag: "sleep",
        recommended: true
    },
    {
        title: "Relaxing Sleep Music & Rain Sounds",
        description: "A selection of curated ambient tracks, white noise, and gentle rain loops to help ease an overactive mind.",
        link: "https://www.youtube.com/results?search_query=sleep+music+rain+sounds",
        icon: "🎵",
        tag: "sleep"
    },
    {
        title: "Self-Help Strategies for Panic Attacks",
        description: "Practical step-by-step methods from NHS to cope with sudden, intense anxiety or panic episodes.",
        link: "https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/feelings-and-symptoms/panic-attacks/",
        icon: "🛡️",
        tag: "anxiety"
    }
];

export default function Resources() {
    const [activeTab, setActiveTab] = useState("all");

    const filteredResources = RESOURCES_DATA.filter(
        res => activeTab === "all" || res.tag === activeTab
    );

    return (
        <div className={styles.page}>
            <Helmet>
                <title>MindEase - Wellness Resources</title>
            </Helmet>

            <div className={styles.pageHeader}>
                <h1 className={styles.title}>Wellness Center</h1>
                <p className={styles.subtitle}>
                    A curated collection of trusted mental health resources, support services, and exercises.
                </p>
            </div>

            {/* ── Tabs Navigation ───────────────────────────── */}
            <div className={styles.tabsContainer}>
                {CATEGORIES.map(cat => {
                    const isActive = activeTab === cat.id;
                    return (
                        <button
                            key={cat.id}
                            className={`${styles.tabBtn} ${isActive ? styles.activeTabBtn : ""}`}
                            onClick={() => setActiveTab(cat.id)}
                        >
                            <span className={styles.tabIcon}>{cat.icon}</span>
                            <span className={styles.tabLabel}>{cat.label}</span>
                        </button>
                    );
                })}
            </div>

            {/* ── Resource Cards Grid ──────────────────────── */}
            <div className={styles.grid}>
                {filteredResources.map((res, idx) => (
                    <div
                        key={idx}
                        className={`glass-card ${styles.card} ${res.recommended ? styles.recommendedCard : ""}`}
                    >
                        {res.recommended && (
                            <span className={styles.recommendedBadge}>⭐ Recommended</span>
                        )}
                        <div className={styles.cardHeader}>
                            <span className={styles.cardIcon}>{res.icon}</span>
                            <span className={`${styles.badge} ${styles[`badge_${res.tag}`]}`}>
                                {res.tag === "crisis" ? "Crisis Line" : res.tag}
                            </span>
                        </div>
                        <h3 className={styles.cardTitle}>{res.title}</h3>
                        <p className={styles.cardDesc}>{res.description}</p>
                        <a
                            href={res.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary btn-sm"
                            id={`resource-link-${idx}`}
                        >
                            Open Resource ↗
                        </a>
                    </div>
                ))}
            </div>

            <footer className={styles.crisisCallout}>
                <div className={styles.crisisInner}>
                    <span className={styles.crisisIcon}>🆘</span>
                    <div>
                        <h4>In immediate danger?</h4>
                        <p>
                            If you or someone you know is in severe distress or thinking of self-harm, please contact 988 or go to the nearest emergency room. You are not alone.
                        </p>
                    </div>
                </div>
            </footer>
        </div>
    );
}

