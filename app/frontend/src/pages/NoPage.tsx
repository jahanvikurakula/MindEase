import { type JSX } from "react";
import { Link } from "react-router-dom";

export function Component(): JSX.Element {
    return (
        <div
            style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                minHeight: "60vh",
                textAlign: "center",
                gap: "1rem",
                padding: "2rem"
            }}
        >
            <div style={{ fontSize: "3.5rem" }}>🌿</div>
            <h1>Page not found</h1>
            <p>The page you are looking for doesn&apos;t exist or was moved.</p>
            <Link to="/" className="btn btn-primary">
                Back to MindEase Home
            </Link>
        </div>
    );
}

Component.displayName = "NoPage";
