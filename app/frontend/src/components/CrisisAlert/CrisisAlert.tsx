/**
 * CrisisAlert – Emergency resources banner.
 * Displayed when crisis keywords are detected in the user's message.
 */
import React, { useState } from "react";
import styles from "./CrisisAlert.module.css";

interface Props {
    onDismiss: () => void;
}

const RESOURCES = [
    { name: "988 Suicide & Crisis Lifeline", contact: "Call or text 988", link: "tel:988", icon: "📞" },
    { name: "Crisis Text Line", contact: "Text HOME to 741741", link: "sms:741741", icon: "💬" },
    { name: "iCall (India)", contact: "9152987821", link: "tel:9152987821", icon: "🇮🇳" },
    { name: "International Association", contact: "findahelpline.com", link: "https://findahelpline.com", icon: "🌍" }
];

export const CrisisAlert: React.FC<Props> = ({ onDismiss }) => {
    const [expanded, setExpanded] = useState(true);

    if (!expanded) {
        return (
            <button className={styles.minimized} onClick={() => setExpanded(true)} id="crisis-alert-minimized">
                🆘 Crisis Resources – tap to expand
            </button>
        );
    }

    return (
        <div className={`${styles.alert} fade-in-scale`} role="alert" aria-live="assertive" id="crisis-alert-banner">
            <div className={styles.alertHeader}>
                <div className={styles.alertTitle}>
                    <span className={styles.alertIcon}>🆘</span>
                    <div>
                        <h3>You're Not Alone</h3>
                        <p>Please reach out to a crisis professional right now.</p>
                    </div>
                </div>
                <button
                    className={styles.minimizeBtn}
                    onClick={() => setExpanded(false)}
                    aria-label="Minimize crisis resources"
                >
                    ─
                </button>
            </div>

            <div className={styles.resources}>
                {RESOURCES.map((r, i) => (
                    <a
                        key={i}
                        href={r.link}
                        target={r.link.startsWith("http") ? "_blank" : undefined}
                        rel="noopener noreferrer"
                        className={styles.resource}
                        id={`crisis-resource-${i}`}
                    >
                        <span className={styles.resourceIcon}>{r.icon}</span>
                        <div>
                            <div className={styles.resourceName}>{r.name}</div>
                            <div className={styles.resourceContact}>{r.contact}</div>
                        </div>
                        <span className={styles.resourceArrow}>→</span>
                    </a>
                ))}
            </div>

            <div className={styles.alertFooter}>
                <p>If you are in immediate danger, please call your local emergency services (911, 999, 112).</p>
                <button className={`btn btn-ghost btn-sm ${styles.dismissBtn}`} onClick={onDismiss} id="crisis-alert-dismiss">
                    I understand – continue to chat
                </button>
            </div>
        </div>
    );
};
