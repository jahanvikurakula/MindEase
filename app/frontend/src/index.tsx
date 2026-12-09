/**
 * MindEase – App entry point.
 * Sets up routing, theme, and data providers.
 * MSAL/Azure AD auth removed — not required for MindEase.
 */
import React from "react";
import ReactDOM from "react-dom/client";
import { createHashRouter, RouterProvider } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";

import "./index.css";

import { ThemeProvider } from "./context/ThemeContext";
import { AuthProvider } from "./context/AuthContext";
import { AppDataProvider } from "./context/AppDataContext";
import { MusicProvider } from "./context/MusicContext";
import { AuthGate } from "./components/Auth/AuthGate";
import { AppLayout } from "./components/Layout/AppLayout";

// ── Lazy page imports with stale-chunk reload recovery ─────────────────────
function lazyWithRetry<T extends React.ComponentType<any>>(
    importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
    return React.lazy(async () => {
        const key = "mindease_chunk_reloaded";
        try {
            const mod = await importer();
            sessionStorage.removeItem(key);
            return mod;
        } catch (err) {
            if (!sessionStorage.getItem(key)) {
                sessionStorage.setItem(key, "1");
                window.location.reload();
                return new Promise<never>(() => {});
            }
            throw err;
        }
    });
}

const Landing = lazyWithRetry(() => import("./pages/landing/Landing"));
const Chat = lazyWithRetry(() => import("./pages/chat/Chat"));
const MoodTracker = lazyWithRetry(() => import("./pages/mood/MoodTracker"));
const Journal = lazyWithRetry(() => import("./pages/journal/Journal"));
const Resources = lazyWithRetry(() => import("./pages/resources/Resources"));
const YourMusic = lazyWithRetry(() => import("./pages/music/YourMusic"));
const SettingsPage = lazyWithRetry(() => import("./pages/settings/SettingsPage"));

const RouteErrorFallback = () => (
    <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100%",
        width: "100%",
        flexDirection: "column",
        gap: "1rem",
        padding: "2rem",
        textAlign: "center"
    }}>
        <div style={{ fontSize: "2.5rem" }}>🌿</div>
        <h2>Something went wrong loading this page</h2>
        <p>Please reload to fetch the latest version of MindEase.</p>
        <button className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload Page
        </button>
    </div>
);

// ── Loading fallback ───────────────────────────────────────────────────────
const PageLoader = () => (
    <div style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        height: "100%",
        flexDirection: "column",
        gap: "1rem"
    }}>
        <div style={{ fontSize: "2rem", animation: "pulse 2s ease-in-out infinite" }}>🌿</div>
        <div className="loading-dots">
            <span /><span /><span />
        </div>
    </div>
);

// ── Router ─────────────────────────────────────────────────────────────────
const router = createHashRouter([
    {
        path: "/",
        element: <AppLayout />,
        errorElement: <RouteErrorFallback />,
        children: [
            {
                index: true,
                element: (
                    <React.Suspense fallback={<PageLoader />}>
                        <Landing />
                    </React.Suspense>
                )
            },
            {
                path: "chat",
                element: (
                    <React.Suspense fallback={<PageLoader />}>
                        <Chat />
                    </React.Suspense>
                )
            },
            {
                path: "mood",
                element: (
                    <React.Suspense fallback={<PageLoader />}>
                        <MoodTracker />
                    </React.Suspense>
                )
            },
            {
                path: "journal",
                element: (
                    <React.Suspense fallback={<PageLoader />}>
                        <Journal />
                    </React.Suspense>
                )
            },
            {
                path: "resources",
                element: (
                    <React.Suspense fallback={<PageLoader />}>
                        <Resources />
                    </React.Suspense>
                )
            },
            {
                path: "music",
                element: (
                    <React.Suspense fallback={<PageLoader />}>
                        <YourMusic />
                    </React.Suspense>
                )
            },
            {
                path: "settings",
                element: (
                    <React.Suspense fallback={<PageLoader />}>
                        <SettingsPage />
                    </React.Suspense>
                )
            },
            {
                path: "*",
                lazy: () => import("./pages/NoPage")
            }
        ]
    }
]);

// ── Render ─────────────────────────────────────────────────────────────────
const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);
root.render(
    <React.StrictMode>
        <HelmetProvider>
            <ThemeProvider>
                <AuthProvider>
                    <AuthGate>
                        <AppDataProvider>
                            <MusicProvider>
                                <RouterProvider router={router} />
                            </MusicProvider>
                        </AppDataProvider>
                    </AuthGate>
                </AuthProvider>
            </ThemeProvider>
        </HelmetProvider>
    </React.StrictMode>
);
