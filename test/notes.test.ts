import { test } from "node:test";
import assert from "node:assert/strict";
import { noteTitle, renderMarkdown, toggleCheckbox } from "../src/shared/markdown";
import { newNoteDoc, notePatch, NOTE_MAX, orderBetween, toNotes, type NoteDoc } from "../src/main/notes";

test("markdown: escapes first, then adds only safe marks", () => {
  const html = renderMarkdown("# Hi\n<script>x</script> **b** *i* [l](https://a.b) javascript:alert(1)");
  assert.ok(html.includes('<h3 class="md-h1" dir="auto">Hi</h3>'));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("<b>b</b>") && html.includes("<i>i</i>"));
  assert.ok(html.includes('<a href="https://a.b" target="_blank" rel="noopener noreferrer">l</a>'));
  assert.ok(!html.includes('href="javascript'));
});

test("markdown: checkboxes, lists, quote", () => {
  const html = renderMarkdown("- [ ] milk\n- [x] eggs\n- plain\n1. one\n> q", { check: (n, on) => `[${n}${on ? "x" : ""}]` });
  assert.ok(html.includes("[0]<span>milk</span>"));
  assert.ok(html.includes('class="md-task done"') && html.includes("[1x]"));
  assert.ok(html.includes("<li dir=\"auto\" style=\"\">plain</li>"));
  assert.ok(html.includes('<ol><li dir="auto" value="1">one</li></ol>'));
  assert.ok(html.includes("<blockquote"));
});

test("toggleCheckbox flips only that line", () => {
  const t = "# x\n- [ ] a\n- [X] b\nplain";
  assert.equal(toggleCheckbox(t, 1), "# x\n- [x] a\n- [X] b\nplain");
  assert.equal(toggleCheckbox(t, 2), "# x\n- [ ] a\n- [ ] b\nplain");
  assert.equal(toggleCheckbox(t, 3), t);
});

test("noteTitle is the first line without marks", () => {
  assert.equal(noteTitle("\n## **Shopping** list\nmore"), "Shopping list");
  assert.equal(noteTitle("- [ ] call mom"), "call mom");
  assert.equal(noteTitle(""), "");
});

test("toNotes: pinned first, then order; shared count", () => {
  const docs = new Map<string, NoteDoc>([
    ["a", { text: "A", order: 1, memberEmails: ["me@x.com"] }],
    ["b", { text: "B", order: -5, memberEmails: ["me@x.com", "you@x.com"] }],
    ["c", { text: "C", order: 9, pinned: true }],
  ]);
  const n = toNotes(docs, "me@x.com");
  assert.deepEqual(n.map((x) => x.id), ["c", "b", "a"]);
  assert.equal(n[1].shared, 1);
  assert.equal(n[0].color, "#4FC3B5");
});

test("new notes and patches use b-list's fields", () => {
  const d = newNoteDoc(3, "uid", "me@x.com", "Tuti", 1000);
  assert.deepEqual(d, { text: "", color: "#6CA8FF", pinned: false, order: -1000, owner: "uid", ownerEmail: "me@x.com", memberEmails: ["me@x.com"], createdAt: 1000, updatedAt: 1000, updatedBy: "Tuti" });
  const p = notePatch({ text: "x".repeat(NOTE_MAX + 5) }, "Tuti", 2000);
  assert.equal(p.text!.length, NOTE_MAX);
  assert.equal(p.updatedBy, "Tuti");
  assert.equal(orderBetween(1, 2), 1.5);
  assert.equal(orderBetween(undefined, 2), 1);
  assert.equal(orderBetween(undefined, undefined), null);
});
