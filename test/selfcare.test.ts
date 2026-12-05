import { test } from "node:test";
import assert from "node:assert/strict";
import { inQuietHours, NORMAL_CONFIG, pauseUntil, Scheduler, SELF_CARE, TEST_CONFIG, type SelfCare } from "../src/main/selfcare";

const MIN = 60_000;
const here = { away: false, busy: false, paused: false };
/** rand() always returns this: 0 = shortest gap (20 min), first type in the pool. */
const fixed = (v: number) => () => v;

test("one card after a random 20-40 min of PC time", () => {
  const s = new Scheduler(NORMAL_CONFIG, fixed(0.5)); // 30 min
  assert.equal(s.tick(29 * MIN, 29 * MIN, here), null);
  assert.ok(s.tick(1 * MIN, 30 * MIN, here));
  const lo = new Scheduler(NORMAL_CONFIG, fixed(0));
  assert.equal(lo.timeLeft, 20 * MIN);
  const hi = new Scheduler(NORMAL_CONFIG, fixed(0.9999));
  assert.ok(hi.timeLeft < 40 * MIN && hi.timeLeft > 39 * MIN);
});

test("rotates: never the same type twice in a row, and every type comes up", () => {
  const s = new Scheduler(NORMAL_CONFIG);
  const seen = new Set<SelfCare>();
  let prev: SelfCare | null = null;
  let now = 0;
  for (let i = 0; i < 200; i++) {
    now += 41 * MIN;
    const r = s.tick(41 * MIN, now, here)!;
    assert.ok(r, `card ${i}`);
    assert.notEqual(r.type, prev);
    prev = r.type;
    seen.add(r.type);
    s.resolve(r.id, "completed", now);
  }
  assert.equal(seen.size, SELF_CARE.length);
});

test("away, paused and busy hold cards; away and paused also stop the clock", () => {
  const s = new Scheduler(NORMAL_CONFIG, fixed(0)); // 20 min
  assert.equal(s.tick(60 * MIN, 60 * MIN, { ...here, away: true }), null);
  assert.equal(s.tick(60 * MIN, 120 * MIN, { ...here, paused: true }), null);
  assert.equal(s.timeLeft, 20 * MIN);
  assert.equal(s.tick(20 * MIN, 140 * MIN, { ...here, busy: true }), null);
  assert.ok(s.tick(0, 141 * MIN, here));
});

test("types switched off never show", () => {
  const s = new Scheduler(NORMAL_CONFIG, fixed(0));
  s.setOff((t) => t !== "breathe");
  assert.equal(s.tick(20 * MIN, 20 * MIN, here)?.type, "breathe");
});

test("snooze brings the same card back after the snooze time", () => {
  const s = new Scheduler(TEST_CONFIG, fixed(0));
  const r = s.tick(MIN, MIN, here)!;
  s.resolve(r.id, "snoozed", MIN, 30_000);
  assert.equal(s.timeLeft, 30_000);
  assert.equal(s.tick(30_000, 2 * MIN, here)?.type, r.type);
});

test("after any card pops (a task reminder too), self-care waits 20 min", () => {
  const s = new Scheduler(NORMAL_CONFIG, fixed(0)); // due at 20 min
  s.notePop(10 * MIN); // a task reminder popped at 10 min
  assert.equal(s.tick(20 * MIN, 20 * MIN, here), null);
  assert.equal(s.tick(MIN, 29 * MIN, here), null);
  assert.ok(s.tick(MIN, 30 * MIN, here));
});

test("remind me now shows right away, even inside the gap", () => {
  const s = new Scheduler(NORMAL_CONFIG);
  s.notePop(0);
  s.triggerNow("water");
  assert.equal(s.tick(0, MIN, here)?.type, "water");
});

test("test mode keeps fast timers", () => {
  assert.ok(TEST_CONFIG.maxGapMs <= MIN && TEST_CONFIG.popGapMs < MIN);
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

