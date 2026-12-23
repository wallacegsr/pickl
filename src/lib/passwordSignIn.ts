import { apiFetch, wasUnreachable } from "@/lib/apiFetch";

export type SignInResult = { ok: true } | { ok: false; code: string; message: string };

const MESSAGES: Record<string, string> = {
  EmailNotVerified: "Your email address has not been verified yet. Please check your inbox.",
  TooManyAttempts: "Too many failed attempts. Wait fifteen minutes and try again.",
  AccountDeactivated: "This account has been deactivated. Contact an administrator.",
  TwoFactorRequired: "Enter the code from your authenticator app.",
  WrongCode: "That code isn't right, or has been used already. Wait for the next one and try again.",
  Unreachable: "Couldn't reach Pickl. Check your connection and try again.",
  Failed: "Something went wrong. Please try again.",
};

function failed(code: string): SignInResult {
  return { ok: false, code, message: MESSAGES[code] ?? "Invalid email or password." };
}

/**
 * Signs in with a password, and a second factor when the account has one.
 *
 * Speaks to Auth.js's endpoints itself rather than through next-auth's
 * `signIn`, which has no failure path for a dropped connection: it either
 * throws, leaving the button spinning, or sends the browser to an error page.
 * Here every outcome comes back as a result to show.
 */
export async function passwordSignIn(fields: {
  email: string;
  password: string;
  /** From the authenticator app, or a recovery code. */
  code?: string;
  /** See issueReturnPass in src/lib/twoFactor.ts. */
  returnPass?: string;
}): Promise<SignInResult> {
  const csrf = await apiFetch("/api/auth/csrf");
  if (!csrf.ok) return failed(wasUnreachable(csrf) ? "Unreachable" : "Failed");
  const { csrfToken } = (await csrf.json().catch(() => ({}))) as { csrfToken?: string };
  if (!csrfToken) return failed("Failed");

  const body = new URLSearchParams({ csrfToken, callbackUrl: window.location.origin });
  for (const [key, value] of Object.entries(fields)) if (value) body.set(key, value);
  const res = await apiFetch("/api/auth/callback/credentials", {
    method: "POST",
    headers: { "X-Auth-Return-Redirect": "1" },
    body,
  });
  if (wasUnreachable(res)) return failed("Unreachable");
  const data = (await res.json().catch(() => ({}))) as { url?: string };
  if (!data.url) return failed("Failed");
  const query = new URL(data.url, window.location.origin).searchParams;
  if (query.get("error")) return failed(query.get("code") || "InvalidCredentials");
  return res.ok ? { ok: true } : failed("Failed");
}
