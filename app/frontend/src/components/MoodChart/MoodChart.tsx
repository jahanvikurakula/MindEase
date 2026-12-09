/**
 * MoodChart – Pure SVG line chart for mood history.
 * No third-party chart library required.
 */
import React, { useMemo } from "react";
import { MoodEntry, getLocalDateStr } from "../../context/AppDataContext";
import styles from "./MoodChart.module.css";

interface Props {
    entries: MoodEntry[];
    days?: number;
}

const MOOD_COLORS: Record<number, string> = {
    1: "#FF6B6B",
    2: "#FFA94D",
    3: "#FFE66D",
    4: "#A8D8B9",
    5: "#6EC6C6"
};

export const MoodChart: React.FC<Props> = ({ entries, days = 14 }) => {
    const W = 560, H = 180, PAD = { top: 20, right: 16, bottom: 36, left: 32 };
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;

    const chartData = useMemo(() => {
        const today = new Date();
        const datePoints: { date: string; score: number | null }[] = [];

        for (let i = days - 1; i >= 0; i--) {
            const d = new Date(today);
            d.setDate(today.getDate() - i);
            const dateStr = getLocalDateStr(d);
            const entry = entries.find(e => e.date === dateStr);
            datePoints.push({ date: dateStr, score: entry ? entry.score : null });
        }
        return datePoints;
    }, [entries, days]);

    // Filter only points that have data
    const dataPoints = chartData.filter(p => p.score !== null);

    if (dataPoints.length === 0) {
        return (
            <div className={styles.empty}>
                <span>📊</span>
                <p>No mood data yet. Log your first mood to see your chart!</p>
            </div>
        );
    }

    // Scale helpers
    const xScale = (idx: number) => PAD.left + (idx / (chartData.length - 1)) * plotW;
    const yScale = (score: number) => PAD.top + plotH - ((score - 1) / 4) * plotH;

    // Build SVG path from data with scores
    const pathPoints = chartData
        .map((p, i) => (p.score !== null ? `${xScale(i)},${yScale(p.score)}` : null))
        .filter(Boolean) as string[];

    const linePath = pathPoints.length > 1
        ? "M " + pathPoints.join(" L ")
        : "";

    // Area path (for gradient fill)
    const areaPath = pathPoints.length > 1
        ? `M ${pathPoints[0]} L ${pathPoints.join(" L ")} L ${pathPoints[pathPoints.length - 1].split(",")[0]},${PAD.top + plotH} L ${pathPoints[0].split(",")[0]},${PAD.top + plotH} Z`
        : "";

    // X-axis labels (show every ~3 days)
    const xLabels = chartData.filter((_, i) => i % Math.ceil(days / 7) === 0 || i === chartData.length - 1);

    return (
        <div className={styles.chart}>
            <svg viewBox={`0 0 ${W} ${H}`} className={styles.svg} aria-label="Mood history chart" role="img">
                <defs>
                    <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--me-teal)" stopOpacity="0.25" />
                        <stop offset="100%" stopColor="var(--me-teal)" stopOpacity="0.01" />
                    </linearGradient>
                    <linearGradient id="lineGrad" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="var(--me-blue)" />
                        <stop offset="100%" stopColor="var(--me-teal)" />
                    </linearGradient>
                </defs>

                {/* Y-axis grid lines + labels */}
                {[1, 2, 3, 4, 5].map(score => (
                    <g key={score}>
                        <line
                            x1={PAD.left} y1={yScale(score)}
                            x2={W - PAD.right} y2={yScale(score)}
                            stroke="var(--border-light)" strokeWidth="1" strokeDasharray="4 4"
                        />
                        <text x={PAD.left - 8} y={yScale(score) + 4} textAnchor="end"
                            fontSize="10" fill="var(--text-muted)">
                            {score}
                        </text>
                    </g>
                ))}

                {/* Area fill */}
                {areaPath && <path d={areaPath} fill="url(#areaGrad)" />}

                {/* Line */}
                {linePath && (
                    <path d={linePath} fill="none" stroke="url(#lineGrad)" strokeWidth="2.5"
                        strokeLinecap="round" strokeLinejoin="round" />
                )}

                {/* Data points */}
                {chartData.map((p, i) => {
                    if (p.score === null) return null;
                    return (
                        <g key={i}>
                            <circle
                                cx={xScale(i)} cy={yScale(p.score)}
                                r="5" fill={MOOD_COLORS[p.score]}
                                stroke="var(--bg-secondary)" strokeWidth="2"
                            />
                            <title>{p.date}: {p.score}/5</title>
                        </g>
                    );
                })}

                {/* X-axis labels */}
                {xLabels.map((p, i) => {
                    const idx = chartData.indexOf(p);
                    const [year, month, day] = p.date.split("-").map(Number);
                    const d = new Date(year, month - 1, day);
                    const label = d.toLocaleDateString("en", { month: "short", day: "numeric" });
                    return (
                        <text key={i} x={xScale(idx)} y={H - 6} textAnchor="middle"
                            fontSize="9" fill="var(--text-muted)">
                            {label}
                        </text>
                    );
                })}
            </svg>

            {/* Legend */}
            <div className={styles.legend}>
                {Object.entries(MOOD_COLORS).map(([score, color]) => (
                    <div key={score} className={styles.legendItem}>
                        <div className={styles.legendDot} style={{ background: color }} />
                        <span>{score}</span>
                    </div>
                ))}
            </div>
        </div>
    );
};
