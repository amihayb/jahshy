# Jahshy

b-list tasks in the Windows tray: a small always-on-top panel with Jahshy, playful lines and (later) reminder cards.
It reads and writes the b-list database (Firestore); the b-list web app is separate (`C:\Github\b-list`).

Plan: [PLAN.md](PLAN.md). Figure poses: [assets/figure/POSES.md](assets/figure/POSES.md).

## Status

Phases 1–4 done: tray icon + menu, single instance, start with Windows (installed app only), Google sign-in in your
browser, and the tasks panel with your **live b-list lists** (check, star, edit, add; syncs both ways).

Google sign-in needs `google-oauth.json` (the "Desktop app" OAuth client of Firebase project b-list-690f4) in this folder.
It is not in git. Without it, `npm start` builds with sample tasks.

## Run it

```powershell
cd C:\Github\jahshy
npm.cmd install     # first time only
npm.cmd start       # build and run
```

- Left-click the tray icon: show/hide the panel. Right-click: menu (Add a task, Open b-list, Sounds, Start with Windows, Quit).
- The panel's X (or Esc) hides it to the tray; **Quit** is in the tray menu.
- Drag the panel by its header; it remembers where you put it.
- Add box: `Buy milk #home` adds "Buy milk" with the tag "home" (same as b-list).
- Click a task: its details (tags, sub-tasks, due date, reminder, repeat, notes, delete). "More in b-list" opens it in the web app.
- Drag a task by the dots on its left to reorder it (sub-tasks inside their group). The arrow on a group hides its sub-tasks.

## Develop

```powershell
npm.cmd test        # pure logic tests (test/*.test.ts)
npm.cmd run typecheck
```

Code map:
- `src/main/index.ts`: tray, panel window, IPC, start with Windows.
- `src/main/source.ts`: the `TaskSource` interface (stores documents) + `SampleSource` (made-up tasks).
- `src/main/actions.ts`: every change Jahshy makes (check, add, tags, due, reminder, repeat, sub-tasks, drag order...).
- `src/main/detail.ts`: the task details view.
- `src/main/blist.ts`: `BlistSource`, live lists/items from b-list's Firestore (plays the role of Nibbi's `todo.ts`).
- `src/main/rules.ts`: how b-list changes items (check, repeat, uncheck, add, due). **Copied from the b-list web app;
  when b-list changes how items are stored, update this file too.** Tested in `test/rules.test.ts`.
- `src/main/auth.ts`: Google sign-in in the browser (loopback + PKCE); the saved sign-in is encrypted with Windows' data protection.
- `src/main/view.ts`: turns lists + items into panel rows (overdue/today on top, parents with sub-tasks, done). Pure, tested.
- `src/main/lines.ts` + `content/lines.json`: Jahshy's mood and lines.
- `src/renderer/panel.*`, `src/preload/panel.ts`: the panel (b-list's dark palette).

Data folder: `%APPDATA%\Jahshy\` → `settings.json`, `jahshy.log`, `google-auth.bin` (saved sign-in, encrypted).
