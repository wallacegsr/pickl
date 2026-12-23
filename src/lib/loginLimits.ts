import { clear, hit, isLimited } from "@/lib/rateLimit";

/**
 * How many wrong guesses a sign-in tolerates before it has to wait.
 *
 * Three counts, because each alone has a hole:
 *
 *  - Per account from one address. The one that normally bites: enough for
 *    someone trying the passwords they half remember.
 *  - Per address, whatever the account, for one machine working through a list
 *    of people.
 *  - Per account from anywhere, for guesses spread over many addresses.
 *
 * The first used to be per account from anywhere, which meant eight wrong
 * guesses by a stranger who knew an email address locked its owner out. The
 * third still has to exist, but is set where a household never meets it and a
 * stranger needs a dozen connections to reach it.
 *
 * Only failures are counted.
 */
export const FAILURES_PER_ACCOUNT_AND_ADDRESS = 8;
export const FAILURES_PER_ADDRESS = 30;
export const FAILURES_PER_ACCOUNT = 100;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/**
 * Wrong two-factor codes for one account. Reaching the code at all takes the
 * right password, so a stranger can't use this one to keep the owner out.
 */
export const WRONG_CODES_PER_ACCOUNT = 10;

function keys(email: string, address: string) {
  return {
    pair: `login:pair:${address}|${email}`,
    address: `login:ip:${address}`,
    account: `login:email:${email}`,
  };
}

export function loginBlocked(email: string, address: string): boolean {
  const k = keys(email, address);
  return (
    isLimited(k.pair, FAILURES_PER_ACCOUNT_AND_ADDRESS) ||
    isLimited(k.address, FAILURES_PER_ADDRESS) ||
    isLimited(k.account, FAILURES_PER_ACCOUNT)
  );
}

export function loginFailed(email: string, address: string): void {
  const k = keys(email, address);
  hit(k.pair, FAILURES_PER_ACCOUNT_AND_ADDRESS, LOGIN_WINDOW_MS);
  hit(k.address, FAILURES_PER_ADDRESS, LOGIN_WINDOW_MS);
  hit(k.account, FAILURES_PER_ACCOUNT, LOGIN_WINDOW_MS);
}

/** The right password forgives this person's own earlier typos, nobody else's guesses. */
export function loginSucceeded(email: string, address: string): void {
  clear(keys(email, address).pair);
}

/**
 * Whoever proved they own the inbox shouldn't stay locked out by the failed
 * guesses that may have prompted the password reset.
 */
export function loginForgiven(email: string, address: string): void {
  const k = keys(email, address);
  clear(k.pair);
  clear(k.account);
}

const codeKey = (userId: string) => `login:code:${userId}`;

export function codeBlocked(userId: string): boolean {
  return isLimited(codeKey(userId), WRONG_CODES_PER_ACCOUNT);
}

export function codeFailed(userId: string): void {
  hit(codeKey(userId), WRONG_CODES_PER_ACCOUNT, LOGIN_WINDOW_MS);
}

export function codeSucceeded(userId: string): void {
  clear(codeKey(userId));
}
