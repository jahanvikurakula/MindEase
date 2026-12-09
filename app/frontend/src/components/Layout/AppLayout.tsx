/**
 * AppLayout – wraps every page with the sidebar, animated background, and persistent mini-player.
 */
import React from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "../Sidebar/Sidebar";
import { useMusic } from "../../context/MusicContext";
import styles from "./AppLayout.module.css";

export const AppLayout: React.FC = () => {
    const location = useLocation();
    const { currentTrack, isPlaying, togglePlayPause, playNext, playPrev } = useMusic();
    const showMiniPlayer = Boolean(currentTrack) && location.pathname !== "/music";

    return (
        <div className={styles.layout}>
            {/* Animated background blobs */}
            <div className={`bg-blob bg-blob-1`} />
            <div className={`bg-blob bg-blob-2`} />
            <div className={`bg-blob bg-blob-3`} />

            <Sidebar />

            <main className={styles.main}>
                <div className={styles.content}>
                    <Outlet />
                </div>

                {showMiniPlayer && currentTrack && (
                    <div className={styles.miniPlayer} role="region" aria-label="Mini music player">
                        <Link to="/music" className={styles.miniInfo}>
                            <span className={styles.miniDisc}>{isPlaying ? "🎵" : "🎧"}</span>
                            <div className={styles.miniText}>
                                <span className={styles.miniTitle}>{currentTrack.title}</span>
                                <span className={styles.miniCategory}>{currentTrack.category}</span>
                            </div>
                        </Link>
                        <div className={styles.miniControls}>
                            <button type="button" className={styles.miniBtn} onClick={playPrev} aria-label="Previous track">
                                ⏮
                            </button>
                            <button type="button" className={styles.miniPlayBtn} onClick={togglePlayPause} aria-label={isPlaying ? "Pause" : "Play"}>
                                {isPlaying ? "⏸" : "▶"}
                            </button>
                            <button type="button" className={styles.miniBtn} onClick={playNext} aria-label="Next track">
                                ⏭
                            </button>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
};
