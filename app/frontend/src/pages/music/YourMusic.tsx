/**
 * YourMusic page – royalty-free ambient soundscapes, personal MP3/WAV/OGG uploads,
 * favorites, playlists, and full audio player controls.
 */
import React, { useMemo, useRef, useState } from "react";
import { Helmet } from "react-helmet-async";
import { MUSIC_CATEGORIES, useMusic } from "../../context/MusicContext";
import { MusicCategory, MusicTrack } from "../../api/mindease-api";
import styles from "./YourMusic.module.css";

function formatSec(sec: number): string {
    if (!Number.isFinite(sec) || sec <= 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, "0")}`;
}

const YourMusic: React.FC = () => {
    const {
        tracks,
        favorites,
        playlists,
        currentTrack,
        isPlaying,
        currentTime,
        duration,
        volume,
        isLooping,
        loading,
        musicError,
        playTrack,
        togglePlayPause,
        playNext,
        playPrev,
        seekTo,
        setVolume,
        toggleLoop,
        uploadTrack,
        deleteUploadedTrack,
        toggleFavorite,
        createPlaylist,
        updatePlaylist,
        deletePlaylist,
        clearError
    } = useMusic();

    const [filterTab, setFilterTab] = useState<string>("All");
    const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
    const [newPlaylistName, setNewPlaylistName] = useState("");
    const [uploadCategory, setUploadCategory] = useState<MusicCategory>("Relaxation");
    const [isDragging, setIsDragging] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [localError, setLocalError] = useState<string | null>(null);
    const [playlistPickerTrack, setPlaylistPickerTrack] = useState<string | null>(null);

    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const activePlaylist = useMemo(
        () => playlists.find(p => p.id === activePlaylistId) || null,
        [playlists, activePlaylistId]
    );

    const visibleTracks = useMemo(() => {
        if (activePlaylist) {
            const idSet = new Set(activePlaylist.trackIds);
            return tracks.filter(t => idSet.has(t.id));
        }
        if (filterTab === "All") return tracks;
        if (filterTab === "Favorites") return tracks.filter(t => favorites.includes(t.id));
        if (filterTab === "My Uploads") return tracks.filter(t => t.source === "uploaded");
        return tracks.filter(t => t.category === filterTab);
    }, [tracks, favorites, filterTab, activePlaylist]);

    const handleFiles = async (fileList: FileList | null) => {
        if (!fileList || fileList.length === 0) return;
        setLocalError(null);
        clearError();
        setUploading(true);
        try {
            for (const file of Array.from(fileList)) {
                const ext = file.name.split(".").pop()?.toLowerCase() || "";
                if (!["mp3", "wav", "ogg"].includes(ext)) {
                    throw new Error(`Unsupported file "${file.name}". Allowed: MP3, WAV, OGG.`);
                }
                if (file.size > 25 * 1024 * 1024) {
                    throw new Error(`"${file.name}" exceeds the 25 MB limit.`);
                }
                const cleanTitle = file.name.replace(/\.[^.]+$/, "");
                await uploadTrack(file, cleanTitle, uploadCategory);
            }
        } catch (err: any) {
            setLocalError(err?.message || "Upload failed.");
        } finally {
            setUploading(false);
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };

    const handleCreatePlaylist = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = newPlaylistName.trim();
        if (!trimmed) return;
        try {
            await createPlaylist(trimmed, []);
            setNewPlaylistName("");
        } catch (err: any) {
            setLocalError(err?.message || "Could not create playlist.");
        }
    };

    const handleToggleTrackInPlaylist = async (plId: string, trackId: string) => {
        const pl = playlists.find(p => p.id === plId);
        if (!pl) return;
        const exists = pl.trackIds.includes(trackId);
        const nextIds = exists ? pl.trackIds.filter(id => id !== trackId) : [...pl.trackIds, trackId];
        await updatePlaylist(plId, { trackIds: nextIds });
    };

    const handleDeleteTrack = async (track: MusicTrack, e: React.MouseEvent) => {
        e.stopPropagation();
        if (!window.confirm(`Remove "${track.title}" from your uploaded music?`)) return;
        try {
            await deleteUploadedTrack(track.id);
        } catch (err: any) {
            setLocalError(err?.message || "Failed to delete track.");
        }
    };

    const effectiveDuration = duration || currentTrack?.duration || 0;

    return (
        <>
            <Helmet>
                <title>Your Music – MindEase</title>
                <meta name="description" content="Listen to relaxing ambient music or upload your favorite calm audio tracks." />
            </Helmet>

            <div className={styles.page}>
                <div className={styles.pageHeader}>
                    <div>
                        <h1 className={styles.title}>Your Music</h1>
                        <p className={styles.subtitle}>
                            Royalty-free soundscapes and your personal calm audio library — keeps playing as you explore MindEase.
                        </p>
                    </div>
                </div>

                {(localError || musicError) && (
                    <div className={styles.errorBanner} role="alert">
                        <span>⚠️ {localError || musicError}</span>
                        <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                                setLocalError(null);
                                clearError();
                            }}
                        >
                            Dismiss
                        </button>
                    </div>
                )}

                {/* ── Audio Player Card ── */}
                <section className={`glass-card ${styles.playerCard}`} aria-label="Music player">
                    <div className={styles.playerTop}>
                        <div className={styles.nowPlayingInfo}>
                            <div className={styles.discIcon}>{isPlaying ? "🎵" : "🎧"}</div>
                            <div className={styles.trackMeta}>
                                <div className={styles.nowPlayingTitle}>
                                    {currentTrack ? currentTrack.title : "Select a track to begin"}
                                </div>
                                <div className={styles.nowPlayingSub}>
                                    {currentTrack
                                        ? `${currentTrack.category} • ${currentTrack.source === "uploaded" ? "Uploaded Track" : currentTrack.artist}`
                                        : "Built-in CC0 soundscapes & personal audio"}
                                </div>
                            </div>
                        </div>

                        <div className={styles.playerControls}>
                            <button type="button" className={styles.ctrlBtn} onClick={playPrev} aria-label="Previous track" title="Previous">
                                ⏮
                            </button>
                            <button
                                type="button"
                                className={`btn btn-primary ${styles.playBtn}`}
                                onClick={togglePlayPause}
                                aria-label={isPlaying ? "Pause" : "Play"}
                                id="music-play-pause-btn"
                            >
                                {isPlaying ? "⏸ Pause" : "▶ Play"}
                            </button>
                            <button type="button" className={styles.ctrlBtn} onClick={playNext} aria-label="Next track" title="Next">
                                ⏭
                            </button>
                            <button
                                type="button"
                                className={`${styles.ctrlBtn} ${isLooping ? styles.ctrlBtnActive : ""}`}
                                onClick={toggleLoop}
                                aria-label="Toggle loop"
                                title={isLooping ? "Looping track" : "Auto-advance"}
                            >
                                🔁
                            </button>
                        </div>
                    </div>

                    <div className={styles.playerBottom}>
                        <div className={styles.progressWrap}>
                            <span className={styles.timeLabel}>{formatSec(currentTime)}</span>
                            <input
                                type="range"
                                min={0}
                                max={effectiveDuration || 1}
                                step={0.25}
                                value={Math.min(currentTime, effectiveDuration || 1)}
                                onChange={e => seekTo(Number(e.target.value))}
                                disabled={!currentTrack}
                                className={styles.seekSlider}
                                aria-label="Playback progress"
                            />
                            <span className={styles.timeLabel}>{formatSec(effectiveDuration)}</span>
                        </div>

                        <div className={styles.volumeWrap}>
                            <span className={styles.volumeIcon}>🔊</span>
                            <input
                                type="range"
                                min={0}
                                max={1}
                                step={0.05}
                                value={volume}
                                onChange={e => setVolume(Number(e.target.value))}
                                className={styles.volumeSlider}
                                aria-label="Volume"
                            />
                        </div>
                    </div>
                </section>

                <div className={styles.mainGrid}>
                    {/* ── Left: Upload & Playlists ── */}
                    <div className={styles.leftCol}>
                        {/* Upload Personal Music */}
                        <section className={`glass-card ${styles.panel}`}>
                            <h2 className={styles.panelTitle}>Add Personal Music</h2>
                            <div className={styles.uploadRow}>
                                <label htmlFor="upload-category" className={styles.fieldLabel}>
                                    Category
                                </label>
                                <select
                                    id="upload-category"
                                    value={uploadCategory}
                                    onChange={e => setUploadCategory(e.target.value as MusicCategory)}
                                    className="me-input"
                                >
                                    {MUSIC_CATEGORIES.map(c => (
                                        <option key={c} value={c}>
                                            {c}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div
                                className={`${styles.dropZone} ${isDragging ? styles.dropZoneActive : ""}`}
                                onDragOver={e => {
                                    e.preventDefault();
                                    setIsDragging(true);
                                }}
                                onDragLeave={() => setIsDragging(false)}
                                onDrop={e => {
                                    e.preventDefault();
                                    setIsDragging(false);
                                    handleFiles(e.dataTransfer.files);
                                }}
                            >
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
                                    multiple
                                    onChange={e => handleFiles(e.target.files)}
                                    className={styles.hiddenInput}
                                    id="music-file-input"
                                />
                                <p className={styles.dropText}>
                                    {uploading ? "Uploading audio..." : "Drag & drop MP3, WAV, or OGG files here"}
                                </p>
                                <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    disabled={uploading}
                                    onClick={() => fileInputRef.current?.click()}
                                    id="choose-audio-btn"
                                >
                                    Choose Audio File
                                </button>
                                <span className={styles.dropHint}>Saved privately to your MindEase library (max 25 MB)</span>
                            </div>
                        </section>

                        {/* Playlists */}
                        <section className={`glass-card ${styles.panel}`}>
                            <h2 className={styles.panelTitle}>Playlists</h2>
                            <form onSubmit={handleCreatePlaylist} className={styles.playlistForm}>
                                <input
                                    type="text"
                                    value={newPlaylistName}
                                    onChange={e => setNewPlaylistName(e.target.value)}
                                    placeholder="New playlist name..."
                                    className="me-input"
                                    aria-label="New playlist name"
                                    id="new-playlist-input"
                                />
                                <button type="submit" className="btn btn-primary btn-sm" id="create-playlist-btn">
                                    Create
                                </button>
                            </form>

                            <div className={styles.playlistList}>
                                {playlists.length === 0 ? (
                                    <p className={styles.emptySmall}>No playlists yet. Create one above and add tracks with +.</p>
                                ) : (
                                    playlists.map(pl => {
                                        const isSelected = activePlaylistId === pl.id;
                                        return (
                                            <div
                                                key={pl.id}
                                                className={`${styles.playlistItem} ${isSelected ? styles.playlistItemActive : ""}`}
                                                onClick={() => setActivePlaylistId(isSelected ? null : pl.id)}
                                                role="button"
                                                tabIndex={0}
                                                onKeyDown={e => {
                                                    if (e.key === "Enter") setActivePlaylistId(isSelected ? null : pl.id);
                                                }}
                                            >
                                                <div className={styles.playlistMeta}>
                                                    <span className={styles.playlistName}>{pl.name}</span>
                                                    <span className={styles.playlistCount}>{pl.trackIds.length} tracks</span>
                                                </div>
                                                <button
                                                    type="button"
                                                    className={styles.iconBtn}
                                                    aria-label={`Delete playlist ${pl.name}`}
                                                    onClick={e => {
                                                        e.stopPropagation();
                                                        if (activePlaylistId === pl.id) setActivePlaylistId(null);
                                                        deletePlaylist(pl.id);
                                                    }}
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </section>
                    </div>

                    {/* ── Right: Categories & Track List ── */}
                    <section className={`glass-card ${styles.libraryPanel}`}>
                        <div className={styles.filterBar}>
                            {["All", "Favorites", "My Uploads", ...MUSIC_CATEGORIES].map(tab => (
                                <button
                                    key={tab}
                                    type="button"
                                    className={`${styles.filterTab} ${!activePlaylist && filterTab === tab ? styles.filterTabActive : ""}`}
                                    onClick={() => {
                                        setActivePlaylistId(null);
                                        setFilterTab(tab);
                                    }}
                                >
                                    {tab}
                                </button>
                            ))}
                        </div>

                        {activePlaylist && (
                            <div className={styles.activePlaylistBanner}>
                                <span>
                                    Viewing playlist: <strong>{activePlaylist.name}</strong>
                                </span>
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => setActivePlaylistId(null)}
                                >
                                    Show All Tracks
                                </button>
                            </div>
                        )}

                        <div className={styles.trackList}>
                            {loading ? (
                                <p className={styles.emptySmall}>Loading library...</p>
                            ) : visibleTracks.length === 0 ? (
                                <p className={styles.emptySmall}>
                                    {activePlaylist
                                        ? "This playlist has no tracks yet. Click + on any track to add it."
                                        : "No tracks in this category yet."}
                                </p>
                            ) : (
                                visibleTracks.map(track => {
                                    const active = currentTrack?.id === track.id;
                                    const isFav = favorites.includes(track.id);
                                    return (
                                        <div
                                            key={track.id}
                                            className={`${styles.trackRow} ${active ? styles.trackRowActive : ""}`}
                                            onClick={() => playTrack(track, visibleTracks)}
                                            role="button"
                                            tabIndex={0}
                                            onKeyDown={e => {
                                                if (e.key === "Enter") playTrack(track, visibleTracks);
                                            }}
                                        >
                                            <button
                                                type="button"
                                                className={styles.trackPlayBadge}
                                                onClick={e => {
                                                    e.stopPropagation();
                                                    if (active) togglePlayPause();
                                                    else playTrack(track, visibleTracks);
                                                }}
                                                aria-label={active && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                                            >
                                                {active && isPlaying ? "⏸" : "▶"}
                                            </button>

                                            <div className={styles.trackInfo}>
                                                <div className={styles.trackTitle}>{track.title}</div>
                                                <div className={styles.trackSub}>
                                                    <span className="badge badge-teal">{track.category}</span>
                                                    <span>{formatSec(track.duration)}</span>
                                                    <span>{track.source === "uploaded" ? "Uploaded" : "CC0 Built-in"}</span>
                                                </div>
                                            </div>

                                            <div className={styles.trackActions} onClick={e => e.stopPropagation()}>
                                                <button
                                                    type="button"
                                                    className={`${styles.iconBtn} ${isFav ? styles.favActive : ""}`}
                                                    onClick={() => toggleFavorite(track.id)}
                                                    aria-label={isFav ? "Remove from favorites" : "Add to favorites"}
                                                    title={isFav ? "Favorited" : "Favorite"}
                                                >
                                                    {isFav ? "♥" : "♡"}
                                                </button>

                                                {playlists.length > 0 && (
                                                    <div className={styles.pickerWrap}>
                                                        <button
                                                            type="button"
                                                            className={styles.iconBtn}
                                                            onClick={() =>
                                                                setPlaylistPickerTrack(
                                                                    playlistPickerTrack === track.id ? null : track.id
                                                                )
                                                            }
                                                            aria-label="Add to playlist"
                                                            title="Add to playlist"
                                                        >
                                                            +
                                                        </button>
                                                        {playlistPickerTrack === track.id && (
                                                            <div className={styles.pickerMenu}>
                                                                {playlists.map(pl => {
                                                                    const inPl = pl.trackIds.includes(track.id);
                                                                    return (
                                                                        <button
                                                                            key={pl.id}
                                                                            type="button"
                                                                            className={styles.pickerItem}
                                                                            onClick={() => handleToggleTrackInPlaylist(pl.id, track.id)}
                                                                        >
                                                                            <span>{inPl ? "✓" : "+"}</span>
                                                                            <span>{pl.name}</span>
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                {track.source === "uploaded" && (
                                                    <button
                                                        type="button"
                                                        className={styles.iconBtn}
                                                        onClick={e => handleDeleteTrack(track, e)}
                                                        aria-label={`Delete ${track.title}`}
                                                        title="Delete uploaded track"
                                                    >
                                                        ✕
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </section>
                </div>
            </div>
        </>
    );
};

export default YourMusic;
