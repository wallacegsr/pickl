"use client";

import { useEffect } from "react";

/**
 * The last resort, for when the root layout itself fails. It replaces that
 * layout, so none of Pickl's styles are here: everything it needs is inline.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html lang="en" style={{ colorScheme: "light dark" }}>
      <body
        style={{
          minHeight: "100dvh",
          margin: 0,
          padding: "2rem",
          boxSizing: "border-box",
          display: "grid",
          placeContent: "center",
          textAlign: "center",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <title>Pickl couldn&apos;t start</title>
        <h1 style={{ fontSize: "1.5rem" }}>Pickl couldn&apos;t start</h1>
        <p>Something went wrong on the server. If it keeps happening, its log says why.</p>
        <p>
          <button type="button" onClick={() => retry()} style={{ font: "inherit", padding: "0.5rem 1rem" }}>
            Try again
          </button>
        </p>
      </body>
    </html>
  );
}
