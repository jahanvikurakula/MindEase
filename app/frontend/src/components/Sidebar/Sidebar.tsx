/**
 * Sidebar – clean text navigation for MindEase.
 * Collapses into a sleek mobile header + slide-out navigation drawer on small screens.
 */
import React, { useState } from "react";
import { NavLink } from "react-router-dom";
import { useTheme } from "../../context/ThemeContext";
import { useAppData } from "../../context/AppDataContext";
import { useAuth } from "../../context/AuthContext";
import styles from "./Sidebar.module.css";

const NAV_ITEMS = [
    { to: "/", label: "Home", end: true },
    { to: "/chat", label: "Chat", end: false },
    { to: "/mood", label: "Mood", end: false },
    { to: "/journal", label: "Journal", end: false },
    { to: "/resources", label: "Resources", end: false },
    { to: "/music", label: "Your Music", end: false },
    { to: "/settings", label: "Settings", end: false }
];

export const Sidebar: React.FC = () => {
    const { toggleTheme, isDark } = useTheme();
    const { profile } = useAppData();
    const { authRequired, user, signOut } = useAuth();
    const [mobileOpen, setMobileOpen] = useState(false);

    const closeDrawer = () => setMobileOpen(false);

    return (
        <>
            {/* ── Mobile Top Header ── */}
            <header className={styles.mobileHeader}>
                <button
                    type="button"
                    className={styles.menuBtn}
                    onClick={() => setMobileOpen(prev => !prev)}
                    aria-label="Open navigation menu"
                    aria-expanded={mobileOpen}
                    id="mobile-nav-toggle"
                >
                    ☰
                </button>
                <div className={styles.mobileBrand}>
                    <span className={styles.mobileBrandIcon}>🌿</span>
                    <span className={styles.logoName}>MindEase</span>
                </div>
                <button
                    type="button"
                    className={styles.mobileThemeBtn}
                    onClick={toggleTheme}
                    aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
                >
                    {isDark ? "☀️" : "🌙"}
                </button>
            </header>

            {mobileOpen && (
                <div
                    className={styles.drawerBackdrop}
                    onClick={closeDrawer}
                    aria-hidden="true"
                />
            )}

            {/* ── Sidebar / Mobile Drawer ── */}
            <aside
                className={`${styles.sidebar} ${mobileOpen ? styles.sidebarMobileOpen : ""}`}
                aria-label="Main navigation"
            >
                {/* Logo */}
                <div className={styles.logo}>
                    <div className={styles.logoIcon}>🌿</div>
                    <div className={styles.logoText}>
                        <span className={styles.logoName}>MindEase</span>
                        <span className={styles.logoTagline}>Wellness Companion</span>
                    </div>
                    <button
                        type="button"
                        className={styles.drawerCloseBtn}
                        onClick={closeDrawer}
                        aria-label="Close navigation menu"
                    >
                        ✕
                    </button>
                </div>

                {/* User greeting */}
                {profile.name && (
                    <div className={styles.userGreeting}>
                        <div className={styles.userAvatar}>{profile.name.charAt(0).toUpperCase()}</div>
                        <div className={styles.userInfo}>
                            <span className={styles.userName}>Hi, {profile.name}!</span>
                            {profile.currentStreak > 0 && (
                                <span className={styles.userStreak}>🔥 {profile.currentStreak} day streak</span>
                            )}
                        </div>
                    </div>
                )}

                {/* Navigation (clean text labels without emojis) */}
                <nav className={styles.nav}>
                    {NAV_ITEMS.map(item => (
                        <NavLink
                            key={item.to}
                            to={item.to}
                            end={item.end}
                            onClick={closeDrawer}
                            className={({ isActive }) =>
                                `${styles.navItem} ${isActive ? styles.navItemActive : ""}`
                            }
                        >
                            <span className={styles.navLabel}>{item.label}</span>
                            <span className={styles.navIndicator} />
                        </NavLink>
                    ))}
                </nav>

                {/* Bottom controls */}
                <div className={styles.sidebarBottom}>
                    {authRequired && user && (
                        <div className={styles.accountRow}>
                            <span className={styles.accountEmail} title={user.email}>
                                {user.email}
                            </span>
                            <button
                                type="button"
                                className={styles.signOutBtn}
                                onClick={() => {
                                    closeDrawer();
                                    signOut();
                                }}
                                id="sign-out-btn"
                            >
                                Sign Out
                            </button>
                        </div>
                    )}
                    <button
                        className={styles.themeToggle}
                        onClick={toggleTheme}
                        aria-label={`Switch to ${isDark ? "light" : "dark"} mode`}
                    >
                        <span>{isDark ? "☀️" : "🌙"}</span>
                        <span className={styles.themeLabel}>{isDark ? "Light mode" : "Dark mode"}</span>
                    </button>
                    <div className={styles.disclaimer}>
                        Not a substitute for professional help
                    </div>
                </div>
            </aside>
        </>
    );
};
