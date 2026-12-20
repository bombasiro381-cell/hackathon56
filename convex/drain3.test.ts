import test from "node:test";
import assert from "node:assert/strict";
import {
  RARITY_THRESHOLD,
  computeRarityScore,
  matchCluster,
  tokenizeAndMask,
  type TemplateCluster,
} from "./drain3";

const cluster = (msg: string, count = 1): TemplateCluster => ({
  _id: msg,
  tokens: tokenizeAndMask(msg),
  count,
});

test("variable ids and numbers are masked into one template", () => {
  const a = tokenizeAndMask("Cache miss: cold key prefs_1637 served from origin (edge 33)");
  const b = tokenizeAndMask("Cache miss: cold key prefs_9021 served from origin (edge 7)");
  assert.deepEqual(a, b);
});

test("repeats of the same template match; first occurrence is rare, repeats are not", () => {
  const existing = cluster("Cache miss: cold key prefs_1 served from origin (edge 2)");
  const hit = matchCluster(
    tokenizeAndMask("Cache miss: cold key prefs_55 served from origin (edge 9)"),
    [existing]
  );
  assert.ok(hit);
  assert.ok(computeRarityScore(1) >= RARITY_THRESHOLD);
  assert.ok(computeRarityScore(2) < RARITY_THRESHOLD);
});

test("a different property in the same TypeError class is NOT silenced as noise", () => {
  const known = cluster("Cannot read properties of undefined (reading 'discountCents')");
  const other = tokenizeAndMask("Cannot read properties of undefined (reading 'items')");
  assert.equal(matchCluster(other, [known]), null);
});

test("completely different messages of equal length never merge", () => {
  const known = cluster("Payment gateway timed out after retries exhausted");
  const other = tokenizeAndMask("Database connection pool fully saturated right now");
  assert.equal(matchCluster(other, [known]), null);
});
