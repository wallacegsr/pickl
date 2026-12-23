import assert from "node:assert/strict";
import { beforeEach, it, mock } from "node:test";
import {
  codeBlocked,
  codeFailed,
  FAILURES_PER_ACCOUNT,
  FAILURES_PER_ACCOUNT_AND_ADDRESS,
  FAILURES_PER_ADDRESS,
  LOGIN_WINDOW_MS,
  loginBlocked,
  loginFailed,
  loginForgiven,
  loginSucceeded,
  WRONG_CODES_PER_ACCOUNT,
} from "@/lib/loginLimits";

const OWNER = "owner@example.test";
const HOME = "192.0.2.1";
const STRANGER = "198.51.100.1";

function fail(times: number, email: string, address: string | ((i: number) => string)) {
  for (let i = 0; i < times; i++) loginFailed(email, typeof address === "string" ? address : address(i));
}

beforeEach(() => globalThis.__picklRateWindows?.clear());

it("stops a stranger's guesses without locking the owner out", () => {
  fail(FAILURES_PER_ACCOUNT_AND_ADDRESS, OWNER, STRANGER);
  assert.equal(loginBlocked(OWNER, STRANGER), true);
  assert.equal(loginBlocked(OWNER, HOME), false);
});

it("stops one address working through a list of people", () => {
  for (let i = 0; i < FAILURES_PER_ADDRESS; i++) loginFailed(`person${i}@example.test`, STRANGER);
  assert.equal(loginBlocked("someone-new@example.test", STRANGER), true);
  assert.equal(loginBlocked("someone-new@example.test", HOME), false);
});

it("stops guesses at one account spread over many addresses", () => {
  fail(FAILURES_PER_ACCOUNT, OWNER, (i) => `203.0.113.${i}`);
  assert.equal(loginBlocked(OWNER, HOME), true);
});

it("forgets someone's own typos once they get in, but not anyone else's guesses", () => {
  fail(FAILURES_PER_ACCOUNT_AND_ADDRESS - 1, OWNER, HOME);
  fail(FAILURES_PER_ACCOUNT_AND_ADDRESS, OWNER, STRANGER);
  loginSucceeded(OWNER, HOME);
  loginFailed(OWNER, HOME);
  assert.equal(loginBlocked(OWNER, HOME), false);
  assert.equal(loginBlocked(OWNER, STRANGER), true);
});

it("lets the owner of the inbox back in after a password reset", () => {
  fail(FAILURES_PER_ACCOUNT, OWNER, (i) => `203.0.113.${i}`);
  loginForgiven(OWNER, HOME);
  assert.equal(loginBlocked(OWNER, HOME), false);
});

it("opens again when the window has passed", () => {
  mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  try {
    fail(FAILURES_PER_ACCOUNT_AND_ADDRESS, OWNER, STRANGER);
    mock.timers.tick(LOGIN_WINDOW_MS - 1);
    assert.equal(loginBlocked(OWNER, STRANGER), true);
    mock.timers.tick(1);
    assert.equal(loginBlocked(OWNER, STRANGER), false);
  } finally {
    mock.timers.reset();
  }
});

it("limits wrong two-factor codes for each account", () => {
  for (let i = 0; i < WRONG_CODES_PER_ACCOUNT; i++) codeFailed("a");
  assert.equal(codeBlocked("a"), true);
  assert.equal(codeBlocked("b"), false);
});
