/**
 * AuthContext – manages optional Supabase authentication in Hosted Mode.
 * In Local Mode (authRequired === false), bypasses login completely so local usage is seamless.
 */
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
    AppConfig,
    AuthUser,
    BACKEND_URI,
    configApi,
    getStoredSession,
    setOnAuthExpired,
    setRuntimeAuthConfig,
    storeSession,
    supabaseAuthApi
} from "../api/mindease-api";

interface AuthContextValue {
    authReady: boolean;
    authRequired: boolean;
    configError: string | null;
    user: AuthUser | null;
    appConfig: AppConfig | null;
    retryConfig: () => void;
    signIn: (email: string, password: string) => Promise<void>;
    signUp: (email: string, password: string) => Promise<{ needsConfirmation: boolean }>;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({} as AuthContextValue);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [authReady, setAuthReady] = useState(false);
    const [authRequired, setAuthRequired] = useState(false);
    const [configError, setConfigError] = useState<string | null>(null);
    const [user, setUser] = useState<AuthUser | null>(null);
    const [appConfig, setAppConfig] = useState<AppConfig | null>(null);
    const [reloadTick, setReloadTick] = useState(0);

    const retryConfig = useCallback(() => {
        setAuthReady(false);
        setConfigError(null);
        setReloadTick(t => t + 1);
    }, []);

    useEffect(() => {
        setOnAuthExpired(() => setUser(null));
        return () => setOnAuthExpired(null);
    }, []);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const cfg = await configApi();
                if (cancelled) return;
                setConfigError(null);
                setAppConfig(cfg);
                setRuntimeAuthConfig({
                    authRequired: cfg.authRequired,
                    supabaseUrl: cfg.supabaseUrl,
                    supabaseAnonKey: cfg.supabaseAnonKey
                });
                const isHostedAuth = Boolean(cfg.authRequired);
                setAuthRequired(isHostedAuth);

                if (isHostedAuth) {
                    const existing = getStoredSession();
                    if (existing?.user) {
                        const nowSec = Math.floor(Date.now() / 1000);
                        if (existing.expires_at && existing.expires_at <= nowSec + 30) {
                            const refreshed = await supabaseAuthApi.refreshSession();
                            if (!cancelled) setUser(refreshed?.user || null);
                        } else {
                            setUser(existing.user);
                        }
                    }
                }
            } catch {
                if (BACKEND_URI) {
                    // Fail closed in hosted mode (e.g. Render free tier cold start)
                    setAuthRequired(true);
                    setConfigError("Waking up the MindEase server... Free hosting can take 20-30s on first visit.");
                } else {
                    // Local fallback when config endpoint is briefly unavailable
                    setAuthRequired(false);
                }
            } finally {
                if (!cancelled) setAuthReady(true);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [reloadTick]);

    const signIn = useCallback(async (email: string, password: string) => {
        const session = await supabaseAuthApi.signIn(email, password);
        setUser(session.user);
    }, []);

    const signUp = useCallback(async (email: string, password: string) => {
        const res = await supabaseAuthApi.signUp(email, password);
        if (res.session?.user) {
            setUser(res.session.user);
        }
        return { needsConfirmation: res.needsConfirmation };
    }, []);

    const signOut = useCallback(async () => {
        await supabaseAuthApi.signOut();
        storeSession(null);
        setUser(null);
    }, []);

    return (
        <AuthContext.Provider value={{ authReady, authRequired, configError, user, appConfig, retryConfig, signIn, signUp, signOut }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => useContext(AuthContext);
