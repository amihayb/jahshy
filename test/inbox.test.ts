import { test } from "node:test";
import assert from "node:assert/strict";
import { appendToInbox, backupTitle, dropNoteText, dropTaskTitle, findInbox, INBOX, isInbox, newInboxText, readDrop, retitle } from "../src/main/inbox";

test("drop: plain text, trimmed", () => {
  const x = readDrop({ text: "\r\n  hello\r\nworld  \n\n" });
  assert.deepEqual(x, { kind: "text", text: "  hello\nworld" });
  assert.equal(dropTaskTitle(x!), "hello world");
});

test("drop: a link keeps its title", () => {
  const x = readDrop({ text: "https://a.b/c", uriList: "https://a.b/c", html: '<a href="https://a.b/c">The <b>page</b> [1]</a>' });
  assert.deepEqual(x, { kind: "link", url: "https://a.b/c", title: "The page [1]" });
  assert.equal(dropNoteText(x!), "[The page (1)](https://a.b/c)");
  assert.equal(dropTaskTitle(x!), "The page [1] https://a.b/c");
  assert.equal(dropNoteText(readDrop({ text: "https://x.y" })!), "https://x.y");
});

test("drop: an image saves the image's link, not the page it links to", () => {
  const x = readDrop({ uriList: "https://site/page", html: '<a href="https://site/page"><img alt="Cat" src="https://cdn/cat.png?a=1&amp;b=2"></a>', files: ["cat.png"] });
  assert.deepEqual(x, { kind: "image", url: "https://cdn/cat.png?a=1&b=2", title: "Cat" });
  assert.equal(dropNoteText(x!), "🖼 [Cat](https://cdn/cat.png?a=1&b=2)");
  assert.equal(dropNoteText(readDrop({ html: "<img src='https://cdn/x.jpg'>" })!), "🖼 https://cdn/x.jpg");
});

test("drop: selected text with an image in it stays text", () => {
  assert.equal(readDrop({ text: "some words", html: '<p>some <img src="https://i/x.png"> words</p>' })?.kind, "text");
});

test("drop: files by name, nothing usable is null", () => {
  assert.equal(dropNoteText(readDrop({ files: ["a.pdf", "b.txt"] })!), "📎 a.pdf\n📎 b.txt");
  assert.equal(readDrop({ text: "  ", uriList: "file:///C:/x", files: [] }), null);
});

test("inbox: first drop makes the note, later drops go below an empty line", () => {
  const t1 = newInboxText("one", 100);
  assert.equal(t1, `# ${INBOX}\n\none`);
  assert.ok(isInbox(t1));
  assert.equal(appendToInbox(t1 + "\n\n", "two", 100), `# ${INBOX}\n\none\n\ntwo`);
  assert.equal(appendToInbox("", "x", 100), `# ${INBOX}\n\nx`);
  assert.equal(appendToInbox(t1, "x".repeat(100), 100), null);
});

test("inbox: full one becomes the next backup", () => {
  assert.equal(backupTitle(["Shopping", `${INBOX}`]), `${INBOX} backup 1`);
  assert.equal(backupTitle([`${INBOX} backup 1`, `${INBOX} backup 3`]), `${INBOX} backup 4`);
  const r = retitle(`# ${INBOX}\n\na`, `${INBOX} backup 2`);
  assert.equal(r, `# ${INBOX} backup 2\n\na`);
  assert.ok(!isInbox(r));
});

test("inbox: found by the remembered id, else by its title", () => {
  const notes = new Map([["a", { text: "# Groceries" }], ["b", { text: `# ${INBOX}\n\nx` }], ["c", { text: `# ${INBOX} backup 1` }]]);
  assert.equal(findInbox(notes, "b"), "b");
  assert.equal(findInbox(notes, "a"), "b"); // renamed: no longer the Inbox
  assert.equal(findInbox(notes, "gone"), "b");
  assert.equal(findInbox(new Map([["c", { text: `# ${INBOX} backup 1` }]]), ""), null);
});
