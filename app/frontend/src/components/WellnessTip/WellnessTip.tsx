/**
 * WellnessTip – card component that fetches and displays a daily wellness tip.
 */
import React, { useEffect, useState } from "react";
import { getWellnessTip, WellnessTip as TipType } from "../../api/mindease-api";
import styles from "./WellnessTip.module.css";

export const WellnessTip: React.FC = () => {
    const [tipData, setTipData] = useState<TipType | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        getWellnessTip()
            .then(data => {
                setTipData(data);
                setLoading(false);
            })
            .catch(err => {
                console.error("Failed to load daily wellness tip:", err);
                setLoading(false);
            });
    }, []);

    if (loading) {
        return (
            <div className={`glass-card ${styles.card} ${styles.loading}`}>
                <div className="loading-dots">
                    <span /><span /><span />
                </div>
                <p>Receiving daily affirmation...</p>
            </div>
        );
    }

    if (!tipData) {
        return null;
    }

    // Map categories to CSS badge styles
    const getBadgeStyle = (category: string) => {
        const cat = category.toLowerCase();
        if (cat.includes("mind") || cat.includes("medit")) return "badge-blue";
        if (cat.includes("anx") || cat.includes("stress")) return "badge-rose";
        if (cat.includes("breath")) return "badge-teal";
        if (cat.includes("sleep")) return "badge-lavender";
        return "badge-mint";
    };

    return (
        <div className={`glass-card ${styles.card} fade-in-scale`}>
            <div className={styles.cardHeader}>
                <span className={styles.sparkle}>✨</span>
                <span className={`badge ${getBadgeStyle(tipData.category)}`}>
                    {tipData.category}
                </span>
            </div>
            <p className={styles.tipText}>"{tipData.tip}"</p>
            <div className={styles.cardFooter}>
                <span>Daily Affirmation & Tip</span>
            </div>
        </div>
    );
};
export default WellnessTip;

