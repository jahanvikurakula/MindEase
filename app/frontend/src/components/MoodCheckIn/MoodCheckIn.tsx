/**
 * MoodCheckIn component – a modal check-in prompting the user to
 * log their current mood (1–5 emoji) and a short text note.
 */
import React, { useState } from "react";
import { useMoodData } from "../../context/AppDataContext";
import styles from "./MoodCheckIn.module.css";

interface MoodCheckInProps {
    onClose: () => void;
}

const MOOD_OPTIONS = [
    { score: 5, emoji: "😊", label: "Great" },
    { score: 4, emoji: "😌", label: "Calm" },
    { score: 3, emoji: "😐", label: "Okay" },
    { score: 2, emoji: "😟", label: "Down" },
    { score: 1, emoji: "😰", label: "Anxious" }
];

function getLocalDateStr(d = new Date()): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const MoodCheckIn: React.FC<MoodCheckInProps> = ({ onClose }) => {
    const { addMoodEntry } = useMoodData();
    const [selectedScore, setSelectedScore] = useState<number | null>(null);
    const [note, setNote] = useState("");

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (selectedScore === null) return;

        const selectedMood = MOOD_OPTIONS.find(m => m.score === selectedScore);
        if (!selectedMood) return;

        addMoodEntry({
            date: getLocalDateStr(),
            score: selectedScore,
            emoji: selectedMood.emoji,
            label: selectedMood.label,
            note: note.trim() || undefined
        });

        onClose();
    };

    return (
        <div className={styles.overlay} onClick={onClose}>
            <div className={`glass-card ${styles.modal}`} onClick={e => e.stopPropagation()}>
                <button className={styles.closeButton} onClick={onClose} aria-label="Close modal">
                    ❌
                </button>

                <div className={styles.header}>
                    <span className={styles.icon}>🌿</span>
                    <h2>Daily Check-in</h2>
                    <p>How are you feeling at this moment?</p>
                </div>

                <form onSubmit={handleSubmit} className={styles.form}>
                    <div className={styles.emojiGrid}>
                        {MOOD_OPTIONS.map(m => {
                            const isSelected = selectedScore === m.score;
                            return (
                                <button
                                    key={m.score}
                                    type="button"
                                    className={`${styles.emojiBtn} ${isSelected ? styles.selectedEmojiBtn : ""}`}
                                    onClick={() => setSelectedScore(m.score)}
                                >
                                    <span className={styles.emoji}>{m.emoji}</span>
                                    <span className={styles.label}>{m.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    <div className={styles.noteField}>
                        <label htmlFor="mood-note" className={styles.fieldLabel}>
                            Any reflections or reasons? (Optional)
                        </label>
                        <textarea
                            id="mood-note"
                            placeholder="I'm feeling a bit..."
                            value={note}
                            onChange={e => setNote(e.target.value)}
                            className="me-input"
                            rows={3}
                        />
                    </div>

                    <div className={styles.actions}>
                        <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={onClose}
                        >
                            Skip
                        </button>
                        <button
                            type="submit"
                            className="btn btn-primary"
                            disabled={selectedScore === null}
                        >
                            Log Feeling
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
export default MoodCheckIn;

