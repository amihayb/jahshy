import { test } from "node:test";
import assert from "node:assert/strict";
import { deviceInUse, isFullscreen } from "../src/main/fullscreen-logic";

test("full screen: games/presentations yes; desktop and own windows no", () => {
  assert.equal(isFullscreen(3, null), true);
  assert.equal(isFullscreen(4, null), true);
  assert.equal(isFullscreen(2, { className: "Chrome_WidgetWin_1", ownApp: false, coversMonitor: true }), true);
  assert.equal(isFullscreen(2, { className: "WorkerW", ownApp: false, coversMonitor: true }), false);
  assert.equal(isFullscreen(2, { className: "X", ownApp: true, coversMonitor: true }), false);
  assert.equal(isFullscreen(2, { className: "X", ownApp: false, coversMonitor: false }), false);
  assert.equal(isFullscreen(5, null), false);
});

test("microphone in use when an app's LastUsedTimeStop is 0", () => {
  const inUse = "HKEY_CURRENT_USER\\...\\zoom.exe\n    LastUsedTimeStop    REG_QWORD    0x0\n";
  const free = "HKEY_CURRENT_USER\\...\\zoom.exe\n    LastUsedTimeStop    REG_QWORD    0x1db12345678\n";
  assert.equal(deviceInUse(inUse), true);
  assert.equal(deviceInUse(free), false);
});
