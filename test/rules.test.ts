import { test } from "node:test";
import assert from "node:assert/strict";
import { autoUncheckPatch, checkPatch, duePatch, newItem, nextDue, tagColorFor, uncheckPatch, PALETTE } from "../src/main/rules";

const NOW = new Date(2026, 11, 2, 12, 0).getTime(); // Wed 2026-12-02
const T = "2026-12-02";

test("nextDue", () => {
  assert.equal(nextDue({ kind: "day" }, T, T), "2026-12-03");
  assert.equal(nextDue({ kind: "every", n: 3 }, "2026-11-01", T), "2026-12-05");
  assert.equal(nextDue({ kind: "weekdays" }, "2026-12-03", T), "2026-12-06"); // Thu → Sun
  assert.equal(nextDue({ kind: "week", days: [1] }, T, T), "2026-12-07"); // next Monday
  assert.equal(nextDue({ kind: "month", dom: 31 }, "2026-11-30", T), "2026-12-31");
  assert.equal(nextDue(null, T, T), null);
});

test("check a plain item", () => {
  assert.deepEqual(checkPatch({ title: "x" }, NOW, "Tuti"), { checked: true, checkedAt: NOW, checkedBy: "Tuti" });
  assert.deepEqual(checkPatch({ title: "x", remindDue: 5 }, NOW, "T"), { checked: true, checkedAt: NOW, checkedBy: "T", remindDue: null, remindNag: null });
});

test("check a repeating item moves due and reminder", () => {
  const at = new Date(2026, 11, 2, 9, 0).getTime();
  const p = checkPatch({ title: "x", repeat: { kind: "day" }, due: T, remindAt: at }, NOW, "T");
  assert.equal(p.due, "2026-12-03");
  assert.equal(p.uncheckOn, "2026-12-03");
  assert.equal(p.prevDue, T);
  assert.equal(p.remindAt, new Date(2026, 11, 3, 9, 0).getTime());
  assert.equal(p.remindDue, p.remindAt);
});

test("uncheck by hand restores the old due date and a future reminder", () => {
  const at = new Date(2026, 11, 3, 9, 0).getTime();
  const p = uncheckPatch({ title: "x", checked: true, due: "2026-12-03", prevDue: T, uncheckOn: "2026-12-03", remindAt: at }, NOW, 10);
  assert.equal(p.due, T);
  assert.equal(p.order, 10);
  assert.equal(p.uncheckOn, null);
  assert.equal(p.remindAt, new Date(2026, 11, 2, 9, 0).getTime()); // back a day, already past
  assert.equal(p.remindDue, undefined);
});

test("auto uncheck only when the day has come", () => {
  assert.equal(autoUncheckPatch({ title: "x", checked: true, uncheckOn: "2026-12-03" }, NOW), null);
  assert.deepEqual(autoUncheckPatch({ title: "x", checked: true, uncheckOn: T }, NOW), { checked: false, checkedAt: null, uncheckOn: null, prevDue: null });
});

test("new item goes on top", () => {
  const i = newItem("Milk", ["dairy"], NOW, "Tuti");
  assert.equal(i.order, -NOW);
  assert.equal(i.createdBy, "Tuti");
  assert.equal(i.checked, false);
});

test("due date changes", () => {
  assert.deepEqual(duePatch({ title: "x" }, null), { due: null, repeat: null, uncheckOn: null, prevDue: null });
  assert.deepEqual(duePatch({ title: "x", repeat: { kind: "month", dom: 1 } }, "2026-12-15"), { due: "2026-12-15", repeat: { kind: "month", dom: 15 } });
});

test("tag colours", () => {
  assert.equal(tagColorFor("home", {}, [{ home: "#7BC47F" }]), "#7BC47F");
  assert.equal(tagColorFor("new", { a: "#1", b: "#2" }, []), PALETTE[2]);
});

import { makeRepeat, orderBetween, reminderPatch, repeatLabel, repeatPatch } from "../src/main/rules";

test("repeat set and cleared like the web app", () => {
  const p = repeatPatch({ title: "x", due: "2026-12-10" }, "month", 2, NOW);
  assert.deepEqual(p, { repeat: { kind: "month", dom: 10 }, due: "2026-12-10" });
  assert.deepEqual(repeatPatch({ title: "x" }, "every", 3, NOW), { repeat: { kind: "every", n: 3 }, due: T });
  const checked = repeatPatch({ title: "x", checked: true, due: T }, "day", 1, NOW);
  assert.equal(checked.uncheckOn, "2026-12-03");
  assert.deepEqual(repeatPatch({ title: "x" }, null, 1, NOW), { repeat: null, uncheckOn: null, prevDue: null });
  assert.equal(repeatLabel(makeRepeat("week", T)), "Weekly · Wed");
});

test("reminder and drag order", () => {
  assert.deepEqual(reminderPatch(5, "u"), { remindAt: 5, remindDue: 5, remindBy: "u", remindSentAt: null, remindNag: null });
  assert.equal(reminderPatch(null, "u").remindAt, null);
  assert.equal(orderBetween(1, 2), 1.5);
  assert.equal(orderBetween(1, undefined), 2);
  assert.equal(orderBetween(undefined, 1), 0);
  assert.equal(orderBetween(undefined, undefined), null);
});
