import { test } from "node:test";
import assert from "node:assert/strict";
import { breakMinutes, nextRound, progress, remainingLabel, startFocus, toBreak } from "../src/main/focus";

test("focus round, break, next round keeps the task", () => {
  const s = startFocus("25/5", 0, { id: "t1", title: "Write report" });
  assert.equal(s.endsAt, 25 * 60_000);
  assert.equal(s.taskTitle, "Write report");
  const b = toBreak(s, s.endsAt);
  assert.equal(b.phase, "break");
  assert.equal(b.endsAt - b.startedAt, 5 * 60_000);
  const n = nextRound(b, b.endsAt);
  assert.equal(n.round, 2);
  assert.equal(n.phase, "focus");
  assert.equal(n.taskId, "t1");
});

test("every 4th break is long (25/5 only)", () => {
  assert.equal(breakMinutes({ ...startFocus("25/5", 0), round: 4 }), 15);
  assert.equal(breakMinutes({ ...startFocus("50/10", 0), round: 4 }), 10);
});

test("unknown preset falls back to 25/5; labels and progress", () => {
  const s = startFocus("nope", 0);
  assert.equal(s.preset, "25/5");
  assert.equal(remainingLabel(s, 60_000 * 24 + 1), "1:00");
  assert.equal(progress(s, s.endsAt / 2), 0.5);
});

test("test mode scale shortens rounds", () => {
  const s = startFocus("25/5", 0, null, 1, 1 / 30);
  assert.equal(s.endsAt, 50_000);
});
