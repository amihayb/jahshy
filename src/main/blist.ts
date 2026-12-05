// BlistSource: your b-list lists and items, live from the b-list Firestore database.
// Plays the role of Nibbi's todo.ts (Microsoft To Do). Writes follow rules.ts (copied from b-list).
import { randomUUID } from "node:crypto";
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signOut as fbSignOut, type User } from "firebase/auth";
import { arrayRemove, collection, deleteDoc, deleteField, doc, FieldPath, getDoc, getFirestore, onSnapshot, query, setDoc, where, writeBatch, type Unsubscribe } from "firebase/firestore";
import { GoogleAuth, type GoogleClient } from "./auth";
import { firebaseConfig } from "./firebase-config";
import { log } from "./log";
import type { NoteDoc } from "./notes";
import type { ItemDoc, Patch } from "./rules";
import type { ListDoc, SourceState, TaskSource } from "./source";
import { renamedDoneTags } from "./source";

const RETRY_MS = 60_000;

export class BlistSource implements TaskSource {
  readonly sample = false;
  private google: GoogleAuth;
  private fbApp = initializeApp(firebaseConfig, "jahshy");
  private auth = getAuth(this.fbApp);
  private db = getFirestore(this.fbApp);
  private _state: SourceState = "signedOut";
  private error = "";
  private me: User | null = null;
  private lists = new Map<string, ListDoc>();
  private items = new Map<string, Map<string, ItemDoc>>();
  private notes = new Map<string, NoteDoc>();
  private pending = new Set<string>();
  private unsubs: Unsubscribe[] = [];
  private itemUnsubs = new Map<string, Unsubscribe>();
  private listeners: (() => void)[] = [];
  private retryTimer: NodeJS.Timeout | undefined;

  constructor(client: GoogleClient) {
    this.google = new GoogleAuth(client);
    onAuthStateChanged(this.auth, (u) => {
      this.stop();
      this.me = u;
      if (u) {
        this.set("loading");
        this.listen(u);
      } else if (this._state === "ready") this.set("signedOut"); // signed out elsewhere / session ended
    });
  }

  /** At start: use the saved sign-in, if any. */
  start(): void {
    if (!this.google.hasSaved()) return this.set("signedOut");
    this.set("loading");
    this.google
      .refresh()
      .then((idToken) => (idToken ? this.firebaseSignIn(idToken) : this.set("signedOut")))
      .catch((e) => {
        log("blist: couldn't reach Google, retrying in a minute", (e as Error).message);
        this.set("offline");
        clearTimeout(this.retryTimer);
        this.retryTimer = setTimeout(() => this.start(), RETRY_MS);
      });
  }

  private async firebaseSignIn(idToken: string): Promise<void> {
    try {
      await signInWithCredential(this.auth, GoogleAuthProvider.credential(idToken));
      log("blist: signed in");
    } catch (e) {
      this.fail("Firebase sign-in failed", e);
    }
  }

  signIn(): void {
    if (this._state === "signingIn") return;
    this.set("signingIn");
    this.google
      .signIn()
      .then((idToken) => this.firebaseSignIn(idToken))
      .catch((e) => {
        log("blist: sign-in failed", (e as Error).message);
        this.error = "Sign-in didn't finish. Try again.";
        this.set("signedOut");
      });
  }

  signOut(): void {
    this.google.forget();
    void fbSignOut(this.auth);
    this.set("signedOut");
  }

  state(): SourceState { return this._state; }
  user(): string { return this.me?.email ?? ""; }
  uid(): string | null { return this.me?.uid ?? null; }
  myName(): string { return (this.me?.displayName || this.me?.email || "you").split(" ")[0]; }
  listDocs(): Map<string, ListDoc> { return this.lists; }
  itemDocs(): Map<string, Map<string, ItemDoc>> { return this.items; }
  noteDocs(): Map<string, NoteDoc> { return this.notes; }
  onChange(cb: () => void): void { this.listeners.push(cb); }

  private set(s: SourceState): void {
    if (s !== "signedOut") this.error = s === "error" ? this.error : "";
    this._state = s;
    this.changed();
  }

  private changed(): void {
    for (const l of this.listeners) l();
  }

  private fail(what: string, e: unknown): void {
    const msg = (e as Error)?.message ?? String(e);
    log(`blist: ${what}`, msg);
    this.error = `${what}: ${msg}`;
    this.set("error");
  }

  status(): string {
    switch (this._state) {
      case "signedOut": return this.error || "Not signed in";
      case "signingIn": return "Finish signing in in your browser...";
      case "loading": return "Loading your lists...";
      case "offline": return "Offline: I'll try again in a minute";
      case "error": return this.error;
      default: return this.pending.size ? "Saving..." : `Synced · ${this.user()}`;
    }
  }

  // ---- live data ------------------------------------------------------------------
  private stop(): void {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    this.itemUnsubs.forEach((u) => u());
    this.itemUnsubs.clear();
    this.lists.clear();
    this.items.clear();
    this.notes.clear();
    this.pending.clear();
  }

  private track(key: string, pendingWrites: boolean): void {
    if (pendingWrites) this.pending.add(key);
    else this.pending.delete(key);
  }

  private listen(u: User): void {
    const q = query(collection(this.db, "lists"), where("memberEmails", "array-contains", (u.email ?? "").toLowerCase()));
    this.unsubs.push(
      onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snap) => {
          this.track("lists", snap.metadata.hasPendingWrites);
          this.lists = new Map(snap.docs.map((d) => [d.id, d.data() as ListDoc]));
          for (const id of this.lists.keys()) if (!this.itemUnsubs.has(id)) this.listenItems(id);
          for (const [id, un] of this.itemUnsubs) {
            if (!this.lists.has(id)) {
              un();
              this.itemUnsubs.delete(id);
              this.items.delete(id);
            }
          }
          if (this._state === "loading" && (!snap.metadata.fromCache || this.lists.size)) this._state = "ready";
          this.changed();
        },
        (e) => this.fail("Couldn't read your lists", e),
      ),
    );
    // Notes (sticky notes): yours and notes shared with you, like lists.
    const nq = query(collection(this.db, "notes"), where("memberEmails", "array-contains", (u.email ?? "").toLowerCase()));
    this.unsubs.push(
      onSnapshot(
        nq,
        { includeMetadataChanges: true },
        (snap) => {
          this.track("notes", snap.metadata.hasPendingWrites);
          this.notes = new Map(snap.docs.map((d) => [d.id, d.data() as NoteDoc]));
          this.changed();
        },
        (e) => this.fail("Couldn't read your notes", e),
      ),
    );
  }

  private listenItems(listId: string): void {
    const un = onSnapshot(
      collection(this.db, "lists", listId, "items"),
      { includeMetadataChanges: true },
      (snap) => {
        this.track(`items:${listId}`, snap.metadata.hasPendingWrites);
        this.items.set(listId, new Map(snap.docs.map((d) => [d.id, d.data() as ItemDoc])));
        this.changed();
      },
      (e) => this.fail("Couldn't read a list's items", e),
    );
    this.itemUnsubs.set(listId, un);
  }

  // ---- writes: merge only the changed fields, so two people editing a list don't overwrite each other ----
  private failSave = (e: unknown) => this.fail("Couldn't save", e);

  write(listId: string, id: string, patch: Patch | ItemDoc): void {
    setDoc(doc(this.db, "lists", listId, "items", id), patch, { merge: true }).catch(this.failSave);
  }

  create(listId: string, d: ItemDoc): void {
    setDoc(doc(this.db, "lists", listId, "items", randomUUID()), d).catch(this.failSave);
  }

  delete(listId: string, id: string): void {
    deleteDoc(doc(this.db, "lists", listId, "items", id)).catch(this.failSave);
  }

  addListTags(listId: string, tags: Record<string, string>): void {
    setDoc(doc(this.db, "lists", listId), { tags }, { merge: true }).catch(this.failSave);
  }

  reviveTags(listId: string, names: string[]): void {
    setDoc(doc(this.db, "lists", listId), { doneTags: arrayRemove(...names) }, { merge: true }).catch(this.failSave);
  }

  renameTag(listId: string, from: string, to: string, itemId: string, patch: Patch): void {
    const l = this.lists.get(listId);
    const tags = l?.tags ?? {};
    const b = writeBatch(this.db);
    const listRef = doc(this.db, "lists", listId);
    b.set(listRef, { tags: { [to]: tags[to] || tags[from] } }, { merge: true });
    b.update(listRef, new FieldPath("tags", from), deleteField());
    if (l?.doneTags?.includes(from)) b.update(listRef, { doneTags: renamedDoneTags(l, from, to) });
    for (const [iid, d] of this.items.get(listId) ?? []) {
      if (iid !== itemId && d.tags?.includes(from)) {
        b.set(doc(this.db, "lists", listId, "items", iid), { tags: [...new Set(d.tags.map((x) => (x === from ? to : x)))] }, { merge: true });
      }
    }
    b.set(doc(this.db, "lists", listId, "items", itemId), patch, { merge: true });
    b.commit().catch((e) => this.fail("Couldn't rename", e));
    this.renameInPrefs(listId, from, to).catch(this.failSave);
  }

  /** Your b-list favorites and top-bar tag order follow a renamed tag (as b-list renameTag). */
  private async renameInPrefs(listId: string, from: string, to: string): Promise<void> {
    const uid = this.uid();
    if (!uid) return;
    const ref = doc(this.db, "users", uid);
    const d = (await getDoc(ref)).data() ?? {};
    const swap = (arr: unknown): string[] | null =>
      Array.isArray(arr) && arr.includes(from) ? [...new Set(arr.map((t: string) => (t === from ? to : t)))] : null;
    const favs = swap(d.favs?.[listId]);
    const order = swap(d.prefs?.tagOrder?.[listId]);
    const hidden = swap(d.prefs?.tagHidden?.[listId]);
    const prefs: Record<string, unknown> = {};
    if (order) prefs.tagOrder = { [listId]: order };
    if (hidden) prefs.tagHidden = { [listId]: hidden };
    if (!favs && !order && !hidden) return;
    await setDoc(ref, { ...(favs ? { favs: { [listId]: favs } } : {}), ...(order || hidden ? { prefs } : {}) }, { merge: true });
  }

  // ---- notes ----------------------------------------------------------------------------
  writeNote(id: string, patch: NoteDoc): void {
    const d = this.notes.get(id);
    if (d) this.notes.set(id, { ...d, ...patch }); // show it at once; the snapshot confirms
    setDoc(doc(this.db, "notes", id), patch, { merge: true }).catch(this.failSave);
    this.changed();
  }

  setNote(id: string, d: NoteDoc): void {
    this.notes.set(id, d);
    setDoc(doc(this.db, "notes", id), d).catch(this.failSave);
    this.changed();
  }

  deleteNote(id: string): void {
    this.notes.delete(id);
    deleteDoc(doc(this.db, "notes", id)).catch(this.failSave);
    this.changed();
  }
}
