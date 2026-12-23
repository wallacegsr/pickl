"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Button, Form, Spinner } from "react-bootstrap";
import Link from "next/link";
import { apiFetch } from "@/lib/apiFetch";
import { passwordSignIn } from "@/lib/passwordSignIn";

/** Errors that arrive in the address, from a link in an email. */
function errorMessageFor(code: string | null): string | null {
  switch (code) {
    case null:
    case "":
      return null;
    case "invalid_token":
      return "That verification link is invalid.";
    case "expired_token":
      return "That verification link has expired. Log in to have a new one sent.";
    case "missing_token":
      return "Missing verification token.";
    default:
      return "Something went wrong. Please try again.";
  }
}

/**
 * Where to go after signing in, from `?next=` (set by /share, so a recipe
 * shared while signed out still gets imported). Only a path on this site is
 * accepted: "//evil.example" and "/\evil.example" are other sites to a
 * browser, and anything with a scheme is too, so following them would make
 * the login page an open redirect.
 */
function safeNext(next: string | null): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  try {
    const resolved = new URL(next, "http://pickl.invalid");
    return resolved.origin === "http://pickl.invalid" ? resolved.pathname + resolved.search : null;
  } catch {
    return null;
  }
}

/** What just happened, for someone sent here by another page or an email. */
const NOTICES: Record<string, string> = {
  verified: "Your email has been verified. You can log in now.",
  email_changed: "Your email address has been updated. Please log in with your new address.",
  reset: "Your password has been changed. Log in with the new one.",
  invited: "Your account is ready. You can log in now.",
};

export default function LoginForm({ signupOpen }: { signupOpen: boolean }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Null until the password was right and the account wants a second factor.
  const [code, setCode] = useState<string | null>(null);
  const [recovery, setRecovery] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(errorMessageFor(searchParams.get("error")));
  const [resendStatus, setResendStatus] = useState<string | null>(null);
  const [showResend, setShowResend] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setShowResend(false);
    setResendStatus(null);

    const result = await passwordSignIn({ email, password, code: code ?? undefined });
    if (result.ok) {
      // The button keeps its spinner until the next page takes over.
      router.push(safeNext(searchParams.get("next")) ?? "/plan");
      router.refresh();
      return;
    }

    setLoading(false);
    if (result.code === "TwoFactorRequired") {
      setCode("");
      return;
    }
    if (result.code === "WrongCode") setCode("");
    setShowResend(result.code === "EmailNotVerified");
    setError(
      result.code === "WrongCode" && recovery
        ? "That recovery code isn't right, or has been used already."
        : result.message
    );
  }

  async function handleResend() {
    setResendStatus("Sending...");
    const res = await apiFetch("/api/auth/resend-verification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    setResendStatus(
      res.ok
        ? "Verification email sent (if the account exists)."
        : "Could not resend right now. Try again later."
    );
  }

  function startOver() {
    setCode(null);
    setRecovery(false);
    setPassword("");
    setError(null);
  }

  const submit = (label: string) => (
    <div className="d-grid">
      <Button type="submit" disabled={loading}>
        {loading ? <Spinner animation="border" size="sm" role="status" aria-label="Logging in" /> : label}
      </Button>
    </div>
  );

  return (
    <>
      {code === null &&
        Object.entries(NOTICES).map(
          ([key, text]) =>
            searchParams.get(key) && (
              <Alert key={key} variant="success">
                {text}
              </Alert>
            )
        )}
      {error && (
        <Alert variant="danger">
          {error}
          {showResend && (
            <div className="mt-2">
              <Button size="sm" variant="outline-danger" onClick={handleResend}>
                Resend verification email
              </Button>
              {resendStatus && <div className="small mt-2">{resendStatus}</div>}
            </div>
          )}
        </Alert>
      )}

      {code === null ? (
        <Form onSubmit={handleSubmit}>
          <Form.Group className="mb-3" controlId="email">
            <Form.Label>Email</Form.Label>
            <Form.Control
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Form.Group>
          <Form.Group className="mb-3" controlId="password">
            <Form.Label>Password</Form.Label>
            <Form.Control
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Form.Group>
          {submit("Log In")}
          <div className="text-center mt-3 small">
            {signupOpen && (
              <>
                <Link href="/signup">Need an account? Sign up</Link>
                <br />
              </>
            )}
            <Link href="/forgot-password" className="text-muted">
              Forgot password?
            </Link>
          </div>
        </Form>
      ) : (
        <Form onSubmit={handleSubmit}>
          <Form.Group className="mb-3" controlId="two-factor-code">
            <Form.Label>{recovery ? "Recovery code" : "Code from your authenticator app"}</Form.Label>
            <Form.Control
              // A new input for each kind, so a phone swaps its keyboard.
              key={recovery ? "recovery" : "app"}
              type="text"
              required
              autoFocus
              autoComplete={recovery ? "off" : "one-time-code"}
              inputMode={recovery ? "text" : "numeric"}
              autoCapitalize="none"
              spellCheck={false}
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
            {recovery && (
              <Form.Text>One of the codes you saved when you turned on two-factor sign-in. Each works once.</Form.Text>
            )}
          </Form.Group>
          {submit("Continue")}
          <div className="text-center mt-3 small">
            <Button
              variant="link"
              size="sm"
              className="p-0"
              onClick={() => {
                setRecovery(!recovery);
                setCode("");
                setError(null);
              }}
            >
              {recovery ? "Use the app instead" : "Lost your phone? Use a recovery code"}
            </Button>
            <br />
            <Button variant="link" size="sm" className="p-0 text-muted" onClick={startOver}>
              Log in as someone else
            </Button>
          </div>
        </Form>
      )}
    </>
  );
}
