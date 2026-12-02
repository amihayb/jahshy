# Jahshy: b-list tasks in the Windows tray (plan)

Status: **plan only, no code yet.** Option D chosen on 2026-12-02: a Nibbi-style Electron tray app.
Separate program (repo `C:\Github\jahshy`). It reads and writes the b-list database; the b-list web app (`C:\Github\b-list`) is not changed.
Reference: `reference/Nibi` (kept out of git) (Electron 33 + TypeScript + esbuild, tray, "Your plans" panel, electron-builder, auto-update).
Decisions from Tuti (2026-12-02) are in section 12. Figure poses: `assets/figure/POSES.md`.

## 1. Goal

Jahshy lives in the Windows tray and shows your b-list tasks. One click opens a small, always-on-top panel that plays the role of Nibbi's To Do window, **tasks list only** (no Schedule/Calendar tab): you see **one b-list list** (default: your tasks list; you can pick another in the panel), check items, star them and add new ones, with your figure in the header saying playful lines. It syncs live with the web app and phones (same Firestore data), starts with Windows, shows reminders, and updates itself.

Not in scope for v1: editing tags/colours, sharing/invites, import/backup, list management. Those stay in the web app (the panel has an "Open b-list" link).

## 2. What we copy from Nibbi, what's new

| Piece | From Nibbi | b-list change |
|---|---|---|
| Project skeleton (`build.mjs`, esbuild, tsconfig, `npm start/test/dist`) | `build.mjs`, `package.json` scripts | Name, appId, drop koffi/msal/ical |
| Tray icon + right-click menu, single instance, start with Windows | `createTray()`, `refreshTray()`, `requestSingleInstanceLock`, `setLoginItemSettings` | Menu items for b-list |
| Panel window: frameless, 440×600, always on top, bottom-right above tray, remembers position | `openTasks()`, `defaultTasksBounds()`, `rememberTasksBounds()` | Same |
| Panel layout: header (figure + line + close), tabs, list rows, add box | `renderer/tasks.html/.css/.ts` | b-list palette, tags as chips, list picker |
| Preload + IPC bridge, `contextIsolation`, `sandbox` | `preload/tasks.ts` | Same pattern |
| Installer (NSIS one-click) + auto-update from a GitHub releases repo | `electron-builder.yml`, `electron-updater`, release workflow | New releases repo |
| Sign-in in the system browser | MSAL "sign-in opens in your browser" | Google OAuth loopback → Firebase |
| Data | Microsoft To Do | **Firestore, reusing `js/store.js`** |
| Reminders | Nibbi cards | Local Windows notification (or card) from Firestore `remindAt` |

## 3. Architecture

```
jahshy/                      (C:\Github\jahshy, its own repo)
├─ build.mjs                     esbuild: main (CJS), preload, renderer (IIFE)
├─ electron-builder.yml
├─ assets/  tray.png, tray@2x.png, figure/*.png, icon.png
└─ src/
   ├─ main/index.ts              tray, panel window, sign-in, reminders, updates, settings
   ├─ main/auth.ts               Google OAuth loopback (PKCE) → id token
   ├─ main/reminders.ts          schedules local notifications from item.remindAt (pure, tested)
   ├─ preload/panel.ts           window.blist API (IPC)
   ├─ renderer/panel.html/.css/.ts   the panel
   └─ shared/types.ts
```

- **Separate app, b-list untouched** (decided 2026-12-02). The tray app is its own program, built from Nibbi's skeleton, with its own small data adapter `src/main/blist.ts` that plays the role of Nibbi's `todo.ts` (Microsoft To Do) but reads/writes the b-list Firestore database directly (Firebase JS SDK, signed in as you).
- `blist.ts` maps b-list documents to panel rows: `lists/{listId}/items/{itemId}` → title, tags (with the list's tag colours), star, due, reminder, checked, order, and **sub-tasks**: an item with `parent: true` is a group whose children are the items tagged with its title (same as the web app).
- Writes it must do exactly like the web app (copied rules, kept in one file `src/main/blist-rules.ts` with tests): add (order = −now, createdAt/By), check (checkedAt/By, clear reminder, repeat → next due + `uncheckOn` + shifted `remindAt`), uncheck (move to end, restore reminder), star, edit title/due. Source of truth for these rules: `js/store.js` `setChecked`/`addItem` and `functions/index.js` `checkPatch`.
- Rule: when b-list changes how items are stored, `blist-rules.ts` must be updated too (add a note to b-list's PROJECT_MAP when coding starts).
- **Main process** owns: tray, window, OAuth, notifications, settings file (`%APPDATA%\Jahshy\settings.json`), log (`jahshy.log`, rotates at 1 MB), updates.
- Renderer → main via IPC only for: open web app, close/hide panel, sign-in, show notification, theme/settings.
- Security: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP; only Firebase/Google hosts allowed.

## 4. Sign-in

Google blocks its sign-in page inside embedded browsers, so (like Nibbi with Microsoft):

1. Main starts a one-shot server on `127.0.0.1:<random port>`.
2. Opens the system browser at Google's OAuth page (PKCE, "Desktop app" client, scopes `openid email profile`).
3. Google redirects back to the loopback; main exchanges the code for an **id token**, shuts the server, sends the token to the renderer.
4. Renderer calls `signInWithIdToken(idToken)`; Firebase keeps the session (IndexedDB in the app's profile), so this happens once.

Setup you do once (~5 min): Google Cloud console → project `b-list-690f4` → Credentials → *Create OAuth client ID* → **Desktop app**. Its client ID goes in the app (public by design). No server changes; Firebase already trusts Google tokens from the same project.

## 5. The panel (UI)

Keep b-list's palette and font (from `css/app.css`), **dark only**:

```
--bg #1C1C1C  --surface #262626  --surface-2 #2A2A2A  --panel #242424  --line #383838
--text #F3F3F3  --text-2 #D6D6D6  --muted #B8B8B8  --faint #9A9A9A
--sel #33405A  --danger #FF9A8F  --link #9EC4FF   radius 6px
font: 'Segoe UI', Roboto, 'Noto Sans Hebrew', 'Arial Hebrew', system-ui
list accents: #4FC3B5 #F2A65A #E8C468 #6CA8FF #B794F6 #F48FB1 #7BC47F #FF8A65 #DCE775 #90A4AE
```

Layout (top → bottom), following Nibbi's "Your plans":

1. **Header** (drag area): your figure (72×72, pose follows the mood: idle / happy / done / nag), list name + emoji, a **playful line** (from `content/lines.json`, e.g. "3 left. I'm watching you."), Open-in-browser and Close buttons.
2. **List picker**: small dropdown next to the list name to choose which one list the panel shows (remembered). Default: the list called "Tasks" (or the first list).
3. **No tabs.** Open items first (overdue/today on top, then the list's own order), checked items collapsed under "Done (n)" like the web app.
4. **Rows**: round check (list accent colour), title, tag chips (same chip style as the web), due/reminder line (red when late), star, pencil on hover → inline edit (title, due).
5. **Add box**: single line using the web's quick-add parser (`parseQuickAdd`: `#tags` etc.), Enter to add.
6. Status line: "Synced", "Offline, will sync", "Signed out → Sign in".

Hebrew/RTL: titles get `dir="auto"` so Hebrew items render right-to-left.

## 6. Tray, window, startup

- Tray icon: b-list logo (16/32 px from `icons/logo-192x192.png`), tooltip "b-list · 3 open today".
- Left-click: show/hide panel. Right-click menu: *Open panel* · *Add an item…* · *Open b-list in browser* · *Start with Windows ✓* · *Check for updates* · *Sign out* · *Quit*.
- No global hotkey (decided).
- Close (X) hides to tray, it doesn't quit. Single instance: a second launch just shows the panel.
- Start with Windows: on by default, `app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] })` so it starts in the tray, panel closed.

## 7. Reminders on the PC

Web push (FCM) doesn't work inside Electron, so:

- The renderer already has all items live. `reminders.ts` keeps one timer per unchecked item with `remindAt` in the next 24 h (re-planned on every data change, and after sleep/resume).
- At `remindAt`: Windows notification "⏰ <title> · <list>" with **Done** and **Open**. Done → `setChecked([id], true)` (same as the web/server "Done" action).
- Reminders missed while the PC was off: one summary notification on start ("2 reminders while you were away").
- The server keeps sending push to phones as today; nothing changes there. Its nudges (`remindNag`) are phone-only in v1.
- Style (decided): a **Nibbi-style card** with your figure (`figure_remind`, `figure_nag` when it's late): small frameless window above the tray, title + list, buttons **Done** · **Snooze 10 min** · **Open**, playful line, soft sound. Fallback to a Windows toast only if the card can't show (full-screen app running).

## 8. Packaging & updates

- electron-builder, NSIS one-click, per user, x64, Start-menu shortcut, `appId com.blaurobotics.jahshy`, productName `Jahshy` (no colon, Nibbi lesson).
- Auto-update via `electron-updater` from a GitHub releases repo (see 12.8): check 30 s after start and every 4 h, plus "Check for updates" in the menu.
- Release = bump version, push to `release` branch → GitHub Actions builds and publishes (copy Nibbi's `release.yml`; one secret `RELEASES_TOKEN`).
- Not code-signed in v1 ("Windows protected your PC → More info → Run anyway"), like Nibbi.
- Expected installer size ~80–100 MB (Electron).

## 9. Phases

| # | Phase | Done when |
|---|---|---|
| 0 | Icons: move current `icons/*` to `icons/old/`, cut the new logo into web + tray + installer sizes, cut figure poses | Web app still shows icons; desktop assets ready |
| 1 | Skeleton in `jahshy/`: build, tray, empty panel, single instance, autostart | `npm start` shows tray + panel |
| 2 | Panel UI with fake data, palette, figure, tabs, add box | Looks right; you approve a screenshot |
| 3 | Google sign-in (loopback) + `store.js` hook | Signs in once, survives restart |
| 4 | Live data: list picker, rows, check/star/edit/add, offline | Change on phone shows in panel within seconds and back |
| 5 | Reminders (local notifications, Done/Open, missed summary) + tests | Reminder set on phone pops on PC on time |
| 6 | Installer, auto-update, release workflow, README/PROJECT_MAP update | Installed from GitHub release, updates itself |

Estimate: 2–3 working days.

## 10. Risks

- **Google sign-in setup**: needs the Desktop OAuth client; if Google ever blocks loopback for this client type, fallback is a small sign-in page on the hosted site that hands a token back via `b-list://` deep link.
- **Reusing `store.js` in Electron**: it was written for the browser; it should work in the renderer as-is, but `getRedirectResult` at import time must be harmless there (checked in phase 3).
- **Reminders only while the app runs**: if the PC sleeps, the reminder shows on wake (summary). Phones still get push.
- **Unsigned installer** warning on first install.

## 11. One app or a separate program?

Decision (Tuti, 2026-12-02): **separate Nibbi-like program that takes tasks from the b-list database**, the way Nibbi takes them from Microsoft To Do. b-list stays as it is.

| | Separate program (chosen) | Shared code inside b-list |
|---|---|---|
| b-list web app | Untouched | Small changes (`store.js` sign-in hook) |
| Code | Nibbi's structure almost as-is; `todo.ts` swapped for `blist.ts` | Must make browser code run in Electron |
| Data rules (repeat, reminders, order) | Copied into `blist-rules.ts` (as the server already does in `checkPatch`) | Shared, never drift |
| Risk | Drifts if b-list's data model changes | Desktop build breaks if web code assumes a browser |
| Sign-in | Needed either way (database is per user) | Same |

## 12. Decisions (2026-12-02)

0. Separate program reading the b-list database (section 11). Name **Jahshy**, folder/repo `C:\Github\jahshy`.
1. Figure: images go in `assets/figure/`; pose list in `POSES.md` there.
2. Logo: Tuti provides a new logo + images in `icons/`; current icons move to `icons/old/`; I cut all sizes (web, PWA, tray, installer). Tray icon = new logo.
3. Dark only.
4. Panel = tasks list only, replacing the role of Nibbi's To Do window. No schedule/calendar.
5. Shows one list, chosen in the panel (default: tasks list).
6. No global hotkey.
7. Reminders: card with the figure.
8. Updates: GitHub releases repo, see section 8; account still to confirm.
9. Playful header lines.
10. English UI (Hebrew item titles still display right-to-left).

## 13. Scope v1 (Tuti, 2026-12-02)

Taken from Nibbi:
- **Figure & assistant**: Jahshy, playful lines, reminder cards, companion on the desktop (with Nibbi's click/drag fallback, and a proper fix of the input bug).
- **Small tasks panel** (sections 5–6).
- **Big dashboard**: Today, Tasks, Calendar, Settings tabs.
- **Calendar**: Google Calendar via the secret iCal link (read-only, "Add event" opens Google Calendar prefilled), **plus b-list items with a due date shown on the calendar**.
- **Don't disturb**: hold cards during full-screen apps/games and calls (mic/camera on).
- **Pause** (30 min / 1 h / until tomorrow) and **quiet hours** (day start/end).
- **Focus mode** (Pomodoro presets), with "Focus on this task" from a task row.
- **Celebration** (confetti + happy pose) when a list or today's tasks are cleared. No points.
- **Sounds toggle, auto-update, test mode** (fast timers), crash log, open data folder.
- **Self-care reminders** (water, breathe, move, mindfulness, meditate) **with a master toggle in Settings and the tray**; each type can also be off.

Not taken: prizes, points, coins, streaks, stats (beyond a simple "done this week" line on Today), vacation mode, smart timing, Microsoft To Do.

Extra poses for self-care (optional, idle used until provided): `figure_water`, `figure_breathe`, `figure_move`, `figure_meditate`.

Updated phases (replaces section 9 numbering after phase 5):
| # | Phase |
|---|---|
| 6 | Dashboard (Today, Tasks, Calendar, Settings) + calendar iCal + b-list due dates on calendar |
| 7 | Companion on desktop, celebration, focus mode |
| 8 | Self-care reminders + toggle, don't disturb, pause, quiet hours |
| 9 | Installer, auto-update, release workflow |

New estimate: about 6–8 working days in total.

## 14. Notes (Tuti, 2026-12-02)
b-list's sticky notes (`notes/{id}` in Firestore, plan in b-list PLAN.md §16) on a dashboard **Notes** page:
board + open note side by side, rendered markdown, Edit for the plain text, saved as you type, conflict
"Keep mine / Load theirs". No separate desktop sticky windows (decided). Code: `src/main/notes.ts` (fields, same as
b-list `js/store.js`), `src/shared/markdown.ts` (copy of b-list `js/markdown.js`), `src/renderer/notes-ui.ts`,
`BlistSource` notes listener. Tests: `test/notes.test.ts`.
