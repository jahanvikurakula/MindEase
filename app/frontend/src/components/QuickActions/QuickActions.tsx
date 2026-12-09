/**
 * QuickActions – Horizontal strip of quick action buttons
 * that pre-fill the chat input or open modals.
 */
import React from "react";
import styles from "./QuickActions.module.css";

export interface QuickAction {
    id: string;
    icon: string;
    label: string;
    prompt?: string; // prefills chat if set
    action?: "breathe"; // opens special modal
}

export const QUICK_ACTIONS: QuickAction[] = [
    { id: "anxious", icon: "😰", label: "I'm feeling anxious", prompt: "I'm feeling really anxious right now. Can you help me calm down?" },
    { id: "motivation", icon: "💪", label: "I need motivation", prompt: "I'm struggling to stay motivated. Can you give me some encouragement?" },
    { id: "relax", icon: "🌊", label: "Help me relax", prompt: "I need help relaxing. Can you guide me through some relaxation techniques?" },
    { id: "breathe", icon: "🌬️", label: "Breathing exercise", action: "breathe" },
    { id: "sleep", icon: "😴", label: "Sleep tips", prompt: "I'm having trouble sleeping. Can you give me some effective sleep tips?" },
    { id: "journal", icon: "📝", label: "Journal my thoughts", prompt: "I want to journal my thoughts. Can you give me some prompts to help me reflect?" }
];

interface Props {
    onActionClick: (action: QuickAction) => void;
}

export const QuickActions: React.FC<Props> = ({ onActionClick }) => {
    return (
        <div className={styles.strip} role="group" aria-label="Quick actions">
            {QUICK_ACTIONS.map(action => (
                <button
                    key={action.id}
                    className={styles.pill}
                    onClick={() => onActionClick(action)}
                    id={`quick-action-${action.id}`}
                    aria-label={action.label}
                >
                    <span className={styles.pillIcon}>{action.icon}</span>
                    <span className={styles.pillLabel}>{action.label}</span>
                </button>
            ))}
        </div>
    );
};
