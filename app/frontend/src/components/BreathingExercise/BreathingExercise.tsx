/**
 * BreathingExercise – Guided breathing modal with animated circle.
 * Implements the 4-7-8 breathing pattern.
 */
import React, { useEffect, useRef, useState } from "react";
import styles from "./BreathingExercise.module.css";

interface Props {
    onClose: () => void;
}

type Phase = "inhale" | "hold" | "exhale" | "rest";

const PHASES: { phase: Phase; label: string; duration: number; instruction: string }[] = [
    { phase: "inhale", label: "Breathe In", duration: 4, instruction: "Slowly inhale through your nose..." },
    { phase: "hold", label: "Hold", duration: 7, instruction: "Hold your breath gently..." },
    { phase: "exhale", label: "Breathe Out", duration: 8, instruction: "Exhale slowly through your mouth..." },
    { phase: "rest", label: "Rest", duration: 2, instruction: "Relax and prepare..." }
];

export const BreathingExercise: React.FC<Props> = ({ onClose }) => {
    const [state, setState] = useState({
        phaseIdx: 0,
        count: PHASES[0].duration,
        cycles: 0
    });
    const [isActive, setIsActive] = useState(false);
    const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const currentPhase = PHASES[state.phaseIdx];
    const { count, cycles } = state;

    const start = () => setIsActive(true);
    const stop = () => {
        setIsActive(false);
        setState({ phaseIdx: 0, count: PHASES[0].duration, cycles: 0 });
    };

    useEffect(() => {
        if (!isActive) {
            if (intervalRef.current) clearInterval(intervalRef.current);
            return;
        }

        intervalRef.current = setInterval(() => {
            setState(prev => {
                if (prev.count <= 1) {
                    const nextPhaseIdx = (prev.phaseIdx + 1) % PHASES.length;
                    return {
                        phaseIdx: nextPhaseIdx,
                        count: PHASES[nextPhaseIdx].duration,
                        cycles: nextPhaseIdx === 0 ? prev.cycles + 1 : prev.cycles
                    };
                }
                return { ...prev, count: prev.count - 1 };
            });
        }, 1000);

        return () => {
            if (intervalRef.current) clearInterval(intervalRef.current);
        };
    }, [isActive]);

    return (
        <div className={styles.overlay} onClick={e => e.target === e.currentTarget && onClose()} id="breathing-modal">
            <div className={`${styles.modal} glass-card fade-in-scale`}>
                <button className={styles.closeBtn} onClick={onClose} aria-label="Close breathing exercise">✕</button>

                <div className={styles.header}>
                    <h2>Guided Breathing</h2>
                    <p>4-7-8 Breathing Technique</p>
                    {cycles > 0 && <span className="badge badge-teal">🌿 {cycles} cycle{cycles > 1 ? "s" : ""} complete</span>}
                </div>

                {/* Animated breathing circle */}
                <div className={styles.circleContainer}>
                    <div className={`${styles.circle} ${isActive ? styles[`circle_${currentPhase.phase}`] : ""}`}>
                        <div className={styles.circleInner}>
                            <span className={styles.phaseCount}>{isActive ? count : "🌬️"}</span>
                            <span className={styles.phaseLabel}>{isActive ? currentPhase.label : "Ready"}</span>
                        </div>
                    </div>
                    <div className={styles.circleRing} />
                </div>

                <p className={styles.instruction}>
                    {isActive ? currentPhase.instruction : "Find a comfortable position. Click Start when ready."}
                </p>

                {/* Phase indicators */}
                <div className={styles.phases}>
                    {PHASES.filter(p => p.phase !== "rest").map((p, i) => (
                        <div key={i} className={`${styles.phaseIndicator} ${isActive && currentPhase.phase === p.phase ? styles.phaseIndicatorActive : ""}`}>
                            <span className={styles.phaseIndicatorCount}>{p.duration}s</span>
                            <span className={styles.phaseIndicatorLabel}>{p.label}</span>
                        </div>
                    ))}
                </div>

                <div className={styles.controls}>
                    {!isActive ? (
                        <button className="btn btn-primary btn-lg" onClick={start} id="breathing-start-btn">
                            🌬️ Start Breathing
                        </button>
                    ) : (
                        <button className="btn btn-secondary" onClick={stop} id="breathing-stop-btn">
                            ⏹ Stop
                        </button>
                    )}
                    <button className="btn btn-ghost" onClick={onClose}>Done</button>
                </div>

                <p className={styles.tip}>
                    💡 Tip: Practice this 4 times in a row for maximum calming effect.
                </p>
            </div>
        </div>
    );
};
