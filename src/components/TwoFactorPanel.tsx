"use client";

import { useState } from "react";
import { Alert, Button, Form, Spinner } from "react-bootstrap";
import { apiFetch, errorFrom } from "@/lib/apiFetch";
import { showToast } from "@/lib/toast";

interface Setup {
  secret: string;
  qr: { size: number; path: string };
}

type Asking = "on" | "off" | "codes";

const ASKS: Record<Asking, { method: string; url: string; button: string; variant: string }> = {
  on: { method: "POST", url: "/api/preferences/two-factor/setup", button: "Continue", variant: "primary" },
  off: { method: "DELETE", url: "/api/preferences/two-factor", button: "Turn off", variant: "danger" },
  codes: {
    method: "POST",
    url: "/api/preferences/two-factor/recovery-codes",
    button: "Make new codes",
    variant: "primary",
  },
};

/**
 * Turning two-factor sign-in on and off, under Preferences.
 *
 * One thing on screen at a time: the state and what can be done about it,
 * then the password, then the QR code, then the recovery codes, which are
 * shown this once and so stay until they are dismissed.
 */
export default function TwoFactorPanel({
  initialOn,
  initialCodesLeft,
}: {
  initialOn: boolean;
  initialCodesLeft: number;
}) {
  const [on, setOn] = useState(initialOn);
  const [codesLeft, setCodesLeft] = useState(initialCodesLeft);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setAsking(null);
    setSetup(null);
    setPassword("");
    setCode("");
    setError(null);
  }

  async function send(method: string, url: string, body: object) {
    setBusy(true);
    setError(null);
    const res = await apiFetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (res.ok) return res.json();
    setError(await errorFrom(res, "That didn't work. Try again."));
    return null;
  }

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!asking) return;
    const { method, url } = ASKS[asking];
    const data = await send(method, url, { currentPassword: password });
    if (!data) return;
    reset();
    if (asking === "on") {
      setSetup(data);
    } else if (asking === "off") {
      setOn(false);
      showToast("success", "Two-factor sign-in is off.");
    } else {
      setNewCodes(data.recoveryCodes);
      setCodesLeft(data.recoveryCodes.length);
    }
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    const data = await send("PUT", "/api/preferences/two-factor", { code });
    if (!data) {
      setCode("");
      return;
    }
    reset();
    setOn(true);
    setNewCodes(data.recoveryCodes);
    setCodesLeft(data.recoveryCodes.length);
  }

  async function copyCodes() {
    try {
      await navigator.clipboard.writeText((newCodes ?? []).join("\n"));
      showToast("success", "Recovery codes copied.");
    } catch {
      showToast("error", "Couldn't copy them. Select the codes and copy them yourself.");
    }
  }

  return (
    <section className="pickl-settings-section" aria-labelledby="two-factor-heading">
      <h3 className="h5" id="two-factor-heading">
        Two-factor sign-in
      </h3>

      {newCodes ? (
        <>
          <p>
            Two-factor sign-in is on. <strong>Save these recovery codes</strong> somewhere other than your phone.
            Each one signs you in once if you lose it. They won&apos;t be shown again.
          </p>
          <ul className="pickl-recovery-codes">
            {newCodes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <div className="d-flex flex-wrap gap-2">
            <Button onClick={() => setNewCodes(null)}>I&apos;ve saved them</Button>
            <Button variant="outline-secondary" onClick={copyCodes}>
              Copy
            </Button>
          </div>
        </>
      ) : setup ? (
        <Form onSubmit={submitCode}>
          <p>
            Scan this with an authenticator app, such as the one in your password manager, then type the six-digit
            code it shows.
          </p>
          <svg
            className="pickl-qr"
            viewBox={`-4 -4 ${setup.qr.size + 8} ${setup.qr.size + 8}`}
            role="img"
            aria-label="QR code for your authenticator app"
          >
            <path d={setup.qr.path} />
          </svg>
          <p className="small text-muted">
            Can&apos;t scan it? Type this key into the app instead:{" "}
            <code className="user-select-all text-break">{setup.secret.match(/.{1,4}/g)!.join(" ")}</code>
          </p>
          {error && <Alert variant="danger">{error}</Alert>}
          <Form.Group className="mb-3" controlId="two-factor-setup-code">
            <Form.Label>Six-digit code</Form.Label>
            <Form.Control
              required
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Form.Group>
          <div className="d-flex gap-2">
            <Button type="submit" disabled={busy}>
              {busy ? <Spinner animation="border" size="sm" /> : "Turn on"}
            </Button>
            <Button variant="outline-secondary" onClick={reset} disabled={busy}>
              Cancel
            </Button>
          </div>
        </Form>
      ) : asking ? (
        <Form onSubmit={submitPassword}>
          <p className="text-muted small">
            {asking === "off"
              ? "Your password alone will be enough to sign in again."
              : asking === "codes"
                ? "The codes you have now will stop working."
                : "You'll need an authenticator app on your phone."}
          </p>
          {error && <Alert variant="danger">{error}</Alert>}
          <Form.Group className="mb-3" controlId="two-factor-password">
            <Form.Label>Your password</Form.Label>
            <Form.Control
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Form.Group>
          <div className="d-flex gap-2">
            <Button type="submit" variant={ASKS[asking].variant} disabled={busy}>
              {busy ? <Spinner animation="border" size="sm" /> : ASKS[asking].button}
            </Button>
            <Button variant="outline-secondary" onClick={reset} disabled={busy}>
              Cancel
            </Button>
          </div>
        </Form>
      ) : on ? (
        <>
          <p>
            On. Signing in takes your password and a code from your authenticator app.{" "}
            <span className={codesLeft <= 2 ? "text-danger" : "text-muted"}>
              {codesLeft === 1 ? "1 recovery code" : `${codesLeft} recovery codes`} left.
            </span>
          </p>
          <div className="d-flex flex-wrap gap-2">
            <Button variant="outline-secondary" onClick={() => setAsking("codes")}>
              New recovery codes
            </Button>
            <Button variant="outline-danger" onClick={() => setAsking("off")}>
              Turn off
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-muted small">
            Off. When it&apos;s on, signing in also takes a code from an app on your phone, so a stolen password
            isn&apos;t enough.
          </p>
          <Button onClick={() => setAsking("on")}>Set up</Button>
        </>
      )}
    </section>
  );
}
