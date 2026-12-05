import { test } from "node:test";
import assert from "node:assert/strict";
import { Actions } from "../src/main/actions";
import { SampleSource, renamedDoneTags } from "../src/main/source";

const firstIn = (src: SampleSource, list: string) => [...src.itemDocs().get(list)!.keys()][0];

test("using a done tag again brings it back", () => {
  const src = new SampleSource();
  const a = new Actions(src);
  src.listDocs().get("tasks")!.doneTags = ["home", "urgent"];
  const id = firstIn(src, "tasks");
  a.setTags(id, [...(src.itemDocs().get("tasks")!.get(id)!.tags ?? []), "home"]);
  // "urgent" was already on the item, so it stays done.
  assert.deepEqual(src.listDocs().get("tasks")!.doneTags, ["urgent"]);
});

test("renaming keeps the done state, as in b-list", () => {
  const l = { tags: { old: "#1", used: "#2", gone: "#3" }, doneTags: ["old", "gone"] };
  assert.deepEqual(renamedDoneTags(l, "old", "new"), ["new", "gone"]);
  assert.deepEqual(renamedDoneTags(l, "old", "used"), ["gone"]);
  assert.deepEqual(renamedDoneTags(l, "old", "gone"), ["gone"]);
  assert.deepEqual(renamedDoneTags(l, "used", "x"), ["old", "gone"]);
});
