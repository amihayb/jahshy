import { test } from "node:test";
import assert from "node:assert/strict";
import { inQuietHours, pauseUntil, Scheduler, TEST_CONFIG } from "../src/main/selfcare";

const here = { away: false, busy: false, paused: false };

test("first reminder after its delay, highest priority first, spacing between cards", () => {
  const s = new Scheduler(TEST_CONFIG);
  assert.equal(s.tick(10_000, 10_000, here), null);
  const r = s.tick(10_000, 20_000, here);
  assert.equal(r?.type, "water");
  s.resolve(r!.id, "completed", 20_000);
  // move is due at 45 s, but cards need 15 s between them
  assert.equal(s.tick(30_000, 50_000, here)?.type, "move");
});

test("away, paused and busy hold cards; away and paused also stop the clock", () => {
  const s = new Scheduler(TEST_CONFIG);
  assert.equal(s.tick(60_000, 60_000, { ...here, away: true }), null);
  assert.equal(s.tick(60_000, 120_000, { ...here, paused: true }), null);
  assert.equal(s.timers.water, 15_000);
  assert.equal(s.tick(20_000, 140_000, { ...here, busy: true }), null);
  assert.equal(s.tick(0, 141_000, here)?.type, "water");
});

test("types switched off never show", () => {
  const s = new Scheduler(TEST_CONFIG);
  s.setOff((t) => t === "water");
  assert.equal(s.tick(50_000, 50_000, here)?.type, "move");
});

test("snooze comes back after the snooze time", () => {
  const s = new Scheduler(TEST_CONFIG);
  const r = s.tick(20_000, 20_000, here)!;
  s.resolve(r.id, "snoozed", 20_000, 30_000);
  assert.equal(s.timers.water, 30_000);
});

test("quiet hours, also across midnight", () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 2, h, m).getTime();
  assert.equal(inQuietHours("22:00", "08:00", at(23)), true);
  assert.equal(inQuietHours("22:00", "08:00", at(7, 59)), true);
  assert.equal(inQuietHours("22:00", "08:00", at(8)), false);
  assert.equal(inQuietHours("13:00", "14:00", at(13, 30)), true);
  assert.equal(inQuietHours("09:00", "09:00", at(9)), false);
});

test("pause until tomorrow morning", () => {
  const now = new Date(2026, 11, 2, 18, 30).getTime();
  assert.equal(pauseUntil("1h", now), now + 3600_000);
  const t = new Date(pauseUntil("tomorrow", now, "07:30"));
  assert.deepEqual([t.getDate(), t.getHours(), t.getMinutes()], [3, 7, 30]);
});
