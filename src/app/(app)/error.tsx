"use client";

import { useEffect } from "react";
import { Button } from "react-bootstrap";

/** A page that failed to load, shown inside the app so the menu still works. */
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  // Next's reference for the matching line in the server's log.
  const digest = (error as { digest?: string } | null)?.digest;
  return (
    <div className="pickl-message">
      <h1 className="h3">This page didn&apos;t load</h1>
      <p className="text-body-secondary">
        Something went wrong on Pickl&apos;s side. Nothing you saved is lost.
      </p>
      <Button onClick={() => retry()}>Try again</Button>
      {digest && <p className="small text-body-secondary mt-3 mb-0">Reference for the server log: {digest}</p>}
    </div>
  );
}
