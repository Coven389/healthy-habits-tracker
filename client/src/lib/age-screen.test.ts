import { test } from "node:test";
import assert from "node:assert/strict";
import { isAtLeast13 } from "./age-screen.ts";

const now = new Date(2026, 11, 13); // Dec 13, 2026

test("age screen: clearly over 13 eligible", () => {
  assert.equal(isAtLeast13(6, 2000, now), true);
  assert.equal(isAtLeast13(12, 2012, now), true); // 14 by year
});

test("age screen: under 13 not eligible", () => {
  assert.equal(isAtLeast13(10, 2015, now), false); // 11
  assert.equal(isAtLeast13(1, 2014, now), false); // 12
});

test("age screen: exactly-13 boundary is conservative in birth month", () => {
  assert.equal(isAtLeast13(11, 2013, now), true); // birth month passed
  assert.equal(isAtLeast13(12, 2013, now), false); // birth month, day unknown
});

test("age screen: invalid input not eligible", () => {
  assert.equal(isAtLeast13(0, 2000, now), false);
  assert.equal(isAtLeast13(13, 2000, now), false);
  assert.equal(isAtLeast13(6, 2030, now), false);
});

import {
  loadAgeScreenResult,
  requiresAgeEligibility,
  saveAgeScreenResult,
  socialRequestSignUp,
} from "./age-screen.ts";

test("RC-10: only account-creation paths require age eligibility", () => {
  assert.equal(requiresAgeEligibility("email-sign-up"), true);
  assert.equal(requiresAgeEligibility("social-sign-up"), true);
  // Existing-account sign-in is not age-gated.
  assert.equal(requiresAgeEligibility("email-sign-in"), false);
  assert.equal(requiresAgeEligibility("social-sign-in"), false);
  assert.equal(requiresAgeEligibility("magic-link-sign-in"), false);
  assert.equal(requiresAgeEligibility("link-social-account"), false);
});

test("RC-10: social sign-up requested only from create intent", () => {
  assert.equal(socialRequestSignUp("create"), true);
  assert.equal(socialRequestSignUp("sign-in"), false);
});

test("RC-10: eligible is never persisted; forged eligible ignored", () => {
  const backing = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    sessionStorage: {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => void backing.set(k, v),
      removeItem: (k: string) => void backing.delete(k),
    },
  };
  try {
    saveAgeScreenResult("eligible");
    assert.equal(backing.size, 0);
    assert.equal(loadAgeScreenResult(), null);
    // Forged/legacy stored value must not grant eligibility.
    backing.set("hht-age-screen-result", "eligible");
    assert.equal(loadAgeScreenResult(), null);
    // Under-13 persists for retry friction within the tab.
    saveAgeScreenResult("under-13");
    assert.equal(loadAgeScreenResult(), "under-13");
  } finally {
    delete (globalThis as { window?: unknown }).window;
  }
});
