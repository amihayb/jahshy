# Jahshy

b-list tasks in the Windows tray: a small always-on-top panel and a dashboard, with Jahshy, playful lines, reminder cards,
focus mode and self-care reminders.
It reads and writes the b-list database (Firestore); the b-list web app is separate (`C:\Github\b-list`).

Plan: [PLAN.md](PLAN.md). Figure poses: [assets/figure/POSES.md](assets/figure/POSES.md).

## Install

Download `Jahshy-Setup-<version>.exe` from [Releases](https://github.com/amihayb/jahshy/releases/latest) and run it.
Windows may say "Windows protected your PC" (the app isn't code-signed): click **More info → Run anyway**.
Jahshy installs for you only (no admin), starts with Windows, and updates itself from this repo's releases.

## Status

v1 is complete: tray + panel with your live b-list lists, task details, reminder cards, dashboard (Today, Tasks,
Calendar, Settings), Google Calendar, Jahshy on the desktop, focus mode, celebrations, self-care reminders,
don't disturb, pause, quiet hours, installer and auto-update.

Google sign-in needs `google-oauth.json` (the "Desktop app" OAuth client of Firebase project b-list-690f4) in this folder.
It is not in git. Without it, `npm start` builds with sample tasks, and `npm run dist` / `npm run release` refuse to build.

## Run it

```powershell
cd C:\Github\jahshy
npm.cmd install     # first time only
npm.cmd start       # build and run
```

- Left-click the tray icon: show/hide the panel. Right-click: menu (dashboard, focus, pause, self-care, Jahshy on the
  desktop, sounds, start with Windows, updates, quit). Test mode (fast timers) is only in this menu with `npm start`.
- The panel's X (or Esc) hides it to the tray; **Quit** is in the tray menu.
- Drag the panel by its header; it remembers where you put it.
- Add box: `Buy milk #home` adds "Buy milk" with the tag "home" (same as b-list).
- Click a task: its details (tags, sub-tasks, due date, reminder, repeat, notes, delete). "More in b-list" opens it in the web app.
- Reminders: when a task's reminder time comes, a card pops up above the tray (Done / Snooze 10 min / Open).
  Ignored for 2 minutes, Jahshy gets impatient. Reminders that came while Jahshy wasn't running show once, as one card.
- Drag a task by the dots on its left to reorder it (sub-tasks inside their group). The arrow on a group hides its sub-tasks.
- Panel: the **Tasks / Notes** switch at the top. In Notes, pick one note in the header (or + New note) and the panel
  shows only that note: tick its checkboxes, Edit for the markdown. Jahshy remembers the mode and the note.
- Dashboard → **Notes** (Ctrl+3, Ctrl+N for a new note): b-list's sticky notes, synced live with the phone. Simple markdown,
  tickable `- [ ]` checkboxes, a colour per note, pin, drag to reorder. Sharing a note is done in b-list.

## Release a new version

1. Bump `version` in `package.json` (e.g. 1.0.0 → 1.0.1) and commit.
2. Once: make a GitHub token at https://github.com/settings/personal-access-tokens/new: fine-grained, repository
   `amihayb/jahshy` only, permission **Contents: Read and write**. Keep it out of git and chat.
3. The installed Jahshy can keep running (the build only writes to `release\`).
4. Build and publish:
   ```powershell
   $env:GH_TOKEN = "<your token>"
   npm.cmd run release
   ```
   This builds `release\Jahshy-Setup-<version>.exe` and publishes it with `latest.yml` as a GitHub release `v<version>`.
   Installed copies find it within 4 hours (or tray → Check for updates), download it quietly and ask to restart.

Or put the token in `release.bat` (git-ignored, never commit it) and double-click it.

`npm.cmd run dist` builds the installer into `release\` without publishing (to try it first).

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
- `src/main/reminders.ts` (when, tested) + `src/main/cards.ts` + `src/renderer/card.*`: reminder cards.
- `src/main/blist.ts`: `BlistSource`, live lists/items from b-list's Firestore (plays the role of Nibbi's `todo.ts`).
- `src/main/rules.ts`: how b-list changes items (check, repeat, uncheck, add, due). **Copied from the b-list web app;
  when b-list changes how items are stored, update this file too.** Tested in `test/rules.test.ts`.
- `src/main/auth.ts`: Google sign-in in the browser (loopback + PKCE); the saved sign-in is encrypted with Windows' data protection.
- `src/main/view.ts`: turns lists + items into panel rows (overdue/today on top, parents with sub-tasks, done). Pure, tested.
- `src/main/lines.ts` + `content/lines.json`: Jahshy's mood and lines.
- `src/renderer/panel.*`, `src/preload/panel.ts`: the panel (b-list's dark palette).
- `src/renderer/tasks-ui.ts`: the task list + details, shared by the panel and the dashboard's Tasks page.
- `src/renderer/dashboard.*`, `src/preload/dashboard.ts`: the dashboard (Today, Tasks, Calendar, Settings).
  Tray menu → Open dashboard, or `npm start -- --dashboard`.
- `src/main/companion.ts` + `src/renderer/companion.*`: Jahshy on the desktop, always in the bottom-right corner (the panel and cards stand next to him). His window is only his size (it grows
  while he talks) and is never click-through or non-focusable. That's what keeps Nibbi's
  "clicks stop reaching him" bug away, so there are no mouse fallbacks.
- `src/main/focus.ts` (Pomodoro, tested) + `src/renderer/focus-bar.ts`: focus mode; the round/break cards reuse `cards.ts`.
- `src/main/celebrate-logic.ts` (tested) + `src/renderer/celebrate.*`: confetti when today's tasks or a list are done.
- `src/main/selfcare.ts` (scheduler from Nibbi, quiet hours, pause; tested): self-care cards (water, move, look away,
  breathe, meditate). `src/main/presence.ts` + `fullscreen-logic.ts` (tested): don't disturb in full screen and during
  calls (uses `koffi` to ask Windows; elsewhere it never holds cards).
- `src/main/dashboard.ts`: Today and Calendar page data. Pure, tested in `test/dashboard.test.ts`.
- `src/main/calendar-logic.ts` (iCal parsing from Nibbi, month grid, agenda; tested) + `src/main/calendars.ts`
  (Google Calendar secret iCal links, encrypted in `calendars.bin`, refreshed every 15 minutes).

Data folder: `%APPDATA%\Jahshy\` → `settings.json`, `jahshy.log`, `google-auth.bin` (saved sign-in, encrypted), `calendars.bin` (calendar links, encrypted).
