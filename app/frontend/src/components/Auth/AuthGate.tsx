/**
 * AuthGate – renders the clean MindEase sign-in/sign-up screen ONLY in Hosted Mode when logged out.
 * Preserves the exact MindEase dark/light theme, gradients, and card styling.
 */
import React, { useState } from "react";
import { useAuth } from "../../context/AuthContext";
import styles from "./AuthGate.module.css";

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const { authReady, authRequired, configError, retryConfig, user, signIn, signUp } = useAuth();
    const [isRegister, setIsRegister] = useState(false);
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [info, setInfo] = useState<string | null>(null);

    if (!authReady) {
        return (
            <div className={styles.centerScreen}>
                <div className={styles.loaderIcon}>🌿</div>
                <div className="loading-dots">
                    <span /><span /><span />
                </div>
            </div>
        );
    }

    if (!authRequired || user) {
        return <>{children}</>;
    }

    if (configError) {
        return (
            <div className={styles.authPage}>
                <div className={`bg-blob bg-blob-1`} />
                <div className={`bg-blob bg-blob-2`} />
                <div className={`glass-card ${styles.authCard}`}>
                    <div className={styles.brand}>
                        <div className={styles.logoIcon}>🌿</div>
                        <h1 className={styles.title}>MindEase</h1>
                        <p className={styles.subtitle}>{configError}</p>
                    </div>
                    <button type="button" className={`btn btn-primary ${styles.submitBtn}`} onClick={retryConfig}>
                        Retry Connection
                    </button>
                </div>
            </div>
        );
    }

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);
        setInfo(null);
        setSubmitting(true);
        try {
            if (isRegister) {
                const res = await signUp(email.trim(), password);
                if (res.needsConfirmation) {
                    setInfo("Account created! Please check your email to confirm, then sign in.");
                    setIsRegister(false);
                }
            } else {
                await signIn(email.trim(), password);
            }
        } catch (err: any) {
            setError(err?.message || "Authentication failed.");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className={styles.authPage}>
            <div className={`bg-blob bg-blob-1`} />
            <div className={`bg-blob bg-blob-2`} />

            <div className={`glass-card ${styles.authCard}`}>
                <div className={styles.brand}>
                    <div className={styles.logoIcon}>🌿</div>
                    <h1 className={styles.title}>MindEase</h1>
                    <p className={styles.subtitle}>
                        {isRegister ? "Create your private wellness space" : "Sign in to your private wellness space"}
                    </p>
                </div>

                {error && <div className={styles.errorBox}>{error}</div>}
                {info && <div className={styles.infoBox}>{info}</div>}

                <form onSubmit={handleSubmit} className={styles.form}>
                    <div className={styles.field}>
                        <label htmlFor="auth-email" className={styles.label}>Email</label>
                        <input
                            id="auth-email"
                            type="email"
                            required
                            value={email}
                            onChange={e => setEmail(e.target.value)}
                            placeholder="you@example.com"
                            className="me-input"
                        />
                    </div>
                    <div className={styles.field}>
                        <label htmlFor="auth-password" className={styles.label}>Password</label>
                        <input
                            id="auth-password"
                            type="password"
                            required
                            minLength={6}
                            value={password}
                            onChange={e => setPassword(e.target.value)}
                            placeholder="At least 6 characters"
                            className="me-input"
                        />
                    </div>

                    <button type="submit" className={`btn btn-primary ${styles.submitBtn}`} disabled={submitting}>
                        {submitting ? "Please wait..." : isRegister ? "Create Account" : "Sign In"}
                    </button>
                </form>

                <button
                    type="button"
                    className={styles.switchBtn}
                    onClick={() => {
                        setIsRegister(prev => !prev);
                        setError(null);
                        setInfo(null);
                    }}
                >
                    {isRegister ? "Already have an account? Sign in" : "New to MindEase? Create an account"}
                </button>
            </div>
        </div>
    );
};
