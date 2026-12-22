"use client";

import { useEffect } from "react";

// Last resort, when even the root layout fails to render. It replaces the root
// layout, so it brings its own <html>/<body> and plain inline styles (the app's
// stylesheet may not have loaded).
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          fontFamily: "system-ui, -apple-system, 'Segoe UI', 'Noto Sans Myanmar', sans-serif",
          color: "#52525b",
          background: "#fafafa",
          textAlign: "center",
          padding: 24,
        }}
      >
        <p style={{ fontWeight: 600, color: "#18181b", margin: 0 }}>Mindmap hit a problem</p>
        <p style={{ margin: 0, fontSize: 14 }}>Your maps are safe. Try again, or reopen the app.</p>
        <button
          type="button"
          onClick={reset}
          style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #d4d4d8", background: "#fff", cursor: "pointer" }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
