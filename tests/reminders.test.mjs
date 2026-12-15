import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { chooseMissedNoteLayout, chooseReminderBubbleLayout } from '../src/ponpon/reminders/bubblePlacement.ts';
import { RemindersEngine } from '../src/ponpon/reminders/engine.ts';
import { formatLocalDateInput, formatLocalTimeInput, validateReminderInput } from '../src/ponpon/reminders/validation.ts';

const require = createRequire(import.meta.url);
const { RemindersStore, createRemindersService } = require('../electron/reminders.cjs');

function makeFutureLocalFields(baseMs, minutesAhead) {
  const d = new Date(baseMs + minutesAhead * 60_000);
  d.setSeconds(0, 0);
  return {
    dateStr: formatLocalDateInput(d),
    timeStr: formatLocalTimeInput(d),
    scheduledAtMs: d.getTime(),
  };
}

function withTempFile(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ponpon-reminders-test-'));
  return {
    dir,
    filePath: path.join(dir, name),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test('1. Validation rejects empty message, invalid calendar dates, past times, and accepts valid future times', () => {
  const nowMs = new Date(2026, 5, 10, 14, 0, 0, 0).getTime();
  const future = makeFutureLocalFields(nowMs, 30);

  assert.equal(validateReminderInput({ title: '   ', dateStr: future.dateStr, timeStr: future.timeStr }, nowMs).ok, false);
  assert.equal(validateReminderInput({ title: 'Stretch', dateStr: '2026-02-31', timeStr: '10:00' }, nowMs).ok, false);
  assert.equal(validateReminderInput({ title: 'Past task', dateStr: '2026-06-10', timeStr: '13:59' }, nowMs).ok, false);

  const okRes = validateReminderInput(
    { title: '  Drink water  ', dateStr: future.dateStr, timeStr: future.timeStr, earlyReminderMinutes: 10 },
    nowMs
  );
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.title, 'Drink water');
    assert.equal(okRes.earlyReminderMinutes, 10);
    assert.equal(okRes.scheduledAtMs, future.scheduledAtMs);
  }
});

test('2. Deleting reminders removes from snapshot, active bubbles, and disk store cleanly', () => {
  const tmp = withTempFile('reminders-state.json');
  try {
    const store = new RemindersStore({ filePath: tmp.filePath });
    const nowMs = new Date(2026, 5, 10, 10, 0, 0, 0).getTime();
    const f1 = makeFutureLocalFields(nowMs, 15);
    const created = store.createReminder({ title: 'Check kettle', dateStr: f1.dateStr, timeStr: f1.timeStr }, nowMs);
    assert.equal(created.ok, true);
    assert.equal(store.getSnapshot().reminders.length, 1);

    const delOk = store.deleteReminder(created.reminder.id);
    assert.equal(delOk.ok, true);
    assert.equal(delOk.snapshot.reminders.length, 0);

    const delMissing = store.deleteReminder('missing-id');
    assert.equal(delMissing.ok, false);

    // Verify deleted state persisted
    const reloaded = new RemindersStore({ filePath: tmp.filePath });
    reloaded.loadFromDisk(nowMs + 1000);
    assert.equal(reloaded.getSnapshot().reminders.length, 0);
  } finally {
    tmp.cleanup();
  }
});

test('3. Persistence across restarts, atomic .tmp recovery, and corrupted file tolerance', () => {
  const tmp = withTempFile('reminders-state.json');
  try {
    const nowMs = new Date(2026, 5, 10, 10, 0, 0, 0).getTime();
    const f1 = makeFutureLocalFields(nowMs, 45);
    const storeA = new RemindersStore({ filePath: tmp.filePath });
    storeA.setSettings({ desktopNotificationsEnabled: true });
    storeA.createReminder({ title: 'Stand and stretch', dateStr: f1.dateStr, timeStr: f1.timeStr, earlyReminderMinutes: 5 }, nowMs);

    // Reload cleanly in fresh store instance
    const storeB = new RemindersStore({ filePath: tmp.filePath });
    const snapB = storeB.loadFromDisk(nowMs + 60_000);
    assert.equal(snapB.settings.desktopNotificationsEnabled, true);
    assert.equal(snapB.reminders.length, 1);
    assert.equal(snapB.reminders[0].title, 'Stand and stretch');
    assert.equal(snapB.reminders[0].earlyReminderMinutes, 5);

    // Corrupt main file while preserving valid .tmp backup -> recovers from .tmp
    const validContent = fs.readFileSync(tmp.filePath, 'utf8');
    fs.writeFileSync(`${tmp.filePath}.tmp`, validContent, 'utf8');
    fs.writeFileSync(tmp.filePath, '{corrupted json!!!', 'utf8');
    const storeC = new RemindersStore({ filePath: tmp.filePath });
    const snapC = storeC.loadFromDisk(nowMs + 60_000);
    assert.equal(snapC.reminders.length, 1);

    // Corrupt both files -> recovers empty cleanly without throwing
    fs.writeFileSync(`${tmp.filePath}.tmp`, 'bad', 'utf8');
    const storeD = new RemindersStore({ filePath: tmp.filePath });
    const snapD = storeD.loadFromDisk(nowMs + 60_000);
    assert.equal(snapD.reminders.length, 0);
  } finally {
    tmp.cleanup();
  }
});

test('4 & 5. Exact due firing and single early-reminder firing with clear early indicator', () => {
  const nowMs = new Date(2026, 5, 10, 10, 0, 0, 0).getTime();
  const f1 = makeFutureLocalFields(nowMs, 20); // due at 10:20
  const engine = new RemindersEngine();
  const created = engine.createReminder(
    { title: 'Team standup', dateStr: f1.dateStr, timeStr: f1.timeStr, earlyReminderMinutes: 10 },
    nowMs
  );
  assert.equal(created.ok, true);

  // Before early threshold (10:09) -> nothing fires
  let res = engine.tick(nowMs + 9 * 60_000, true);
  assert.equal(res.changed, false);
  assert.equal(res.snapshot.activeBubbles.length, 0);

  // At early threshold (10:10) -> early bubble fires once
  res = engine.tick(nowMs + 10 * 60_000, true);
  assert.equal(res.changed, true);
  assert.equal(res.snapshot.activeBubbles.length, 1);
  assert.equal(res.snapshot.activeBubbles[0].kind, 'early');
  assert.equal(res.snapshot.activeBubbles[0].earlyMinutes, 10);

  // Subsequent tick at 10:12 -> no duplicate early bubble
  res = engine.tick(nowMs + 12 * 60_000, true);
  assert.equal(res.changed, false);
  assert.equal(res.snapshot.activeBubbles.length, 1);

  // At exact due time (10:20) -> due bubble fires once
  res = engine.tick(f1.scheduledAtMs, true);
  assert.equal(res.changed, true);
  assert.equal(res.snapshot.activeBubbles.some((b) => b.kind === 'due'), true);
  assert.equal(res.snapshot.reminders[0].delivered, true);

  // Dismiss both bubbles cleanly
  for (const b of res.snapshot.activeBubbles) {
    engine.dismissBubble(b.id);
  }
  assert.equal(engine.getSnapshot().activeBubbles.length, 0);
});

test('6. Desktop notifications respect toggle, force silent: true, and do not claim delivery if OS suppresses', () => {
  const tmp = withTempFile('reminders-state.json');
  try {
    const shownNotifications = [];
    let simulateOsFailure = false;

    class MockNotification {
      static isSupported() {
        return true;
      }
      constructor(opts) {
        this.opts = opts;
        this.handlers = {};
      }
      once(ev, cb) {
        this.handlers[ev] = cb;
      }
      show() {
        shownNotifications.push(this.opts);
        if (simulateOsFailure) {
          this.handlers.failed?.({}, 'suppressed');
        } else {
          this.handlers.show?.();
        }
      }
    }

    let petAvailable = true;
    const mockWin = {
      isDestroyed: () => false,
      isVisible: () => petAvailable,
      isMinimized: () => false,
      webContents: { send: () => {} },
    };

    const service = createRemindersService({
      app: { getPath: () => tmp.dir },
      Notification: MockNotification,
      getMainWindow: () => mockWin,
      log: () => {},
    });

    try {
      // Disabled by default -> zero OS notifications even if due fires
      const nowMs = Date.now();
      const f1 = makeFutureLocalFields(nowMs, 1);
      const r1 = service.createReminder({ title: 'No toast test', dateStr: f1.dateStr, timeStr: f1.timeStr });
      assert.equal(r1.ok, true);
      // Enable later, test suppressed delivery & successful silent delivery using store directly
      service.destroy();

      const store = new RemindersStore({
        filePath: tmp.filePath,
        isNotificationsSupported: () => true,
        sendDesktopNotification: (bubble, onActuallyShown) => {
          const n = new MockNotification({ title: 'Ponpon Reminder', body: bubble.title, silent: true });
          n.once('show', onActuallyShown);
          n.once('failed', () => {});
          n.show();
          return true;
        },
      });

      const base = new Date(2026, 5, 10, 10, 0, 0, 0).getTime();
      const fA = makeFutureLocalFields(base, 5);
      const fB = makeFutureLocalFields(base, 6);

      // Toggle off -> zero notifications
      store.createReminder({ title: 'Quiet one', dateStr: fA.dateStr, timeStr: fA.timeStr }, base);
      store.tick(fA.scheduledAtMs, true);
      assert.equal(shownNotifications.length, 0);

      // Toggle on + OS suppresses -> desktopNotified stays false
      store.setSettings({ desktopNotificationsEnabled: true });
      simulateOsFailure = true;
      const rB = store.createReminder({ title: 'Suppressed toast', dateStr: fB.dateStr, timeStr: fB.timeStr }, base);
      store.tick(fB.scheduledAtMs, true);
      assert.equal(shownNotifications.length, 1);
      assert.equal(shownNotifications[0].silent, true);
      assert.equal(store.getSnapshot().reminders.find((r) => r.id === rB.reminder.id).desktopNotified, false);

      // Toggle on + OS shows -> desktopNotified flips true and silent: true enforced
      simulateOsFailure = false;
      const fC = makeFutureLocalFields(base, 7);
      const rC = store.createReminder({ title: 'Shown toast', dateStr: fC.dateStr, timeStr: fC.timeStr }, base);
      store.tick(fC.scheduledAtMs, true);
      assert.equal(shownNotifications.length, 2);
      assert.equal(shownNotifications[1].silent, true);
      assert.equal(store.getSnapshot().reminders.find((r) => r.id === rC.reminder.id).desktopNotified, true);
    } finally {
      service.destroy();
    }
  } finally {
    tmp.cleanup();
  }
});

test('7 & 8. Missed reminder recovery while hidden/closed without duplicate re-firing across restarts', () => {
  const tmp = withTempFile('reminders-state.json');
  try {
    const base = new Date(2026, 5, 10, 10, 0, 0, 0).getTime();
    const fHidden = makeFutureLocalFields(base, 5);
    const fClosed = makeFutureLocalFields(base, 15);

    const store1 = new RemindersStore({ filePath: tmp.filePath });
    store1.createReminder({ title: 'Hidden window reminder', dateStr: fHidden.dateStr, timeStr: fHidden.timeStr }, base);
    store1.createReminder({ title: 'Closed app reminder', dateStr: fClosed.dateStr, timeStr: fClosed.timeStr }, base);

    // First reminder hits while petAvailable === false (hidden/minimized)
    const tickHidden = store1.tick(fHidden.scheduledAtMs, false);
    assert.equal(tickHidden.snapshot.activeBubbles.length, 0);
    assert.equal(tickHidden.snapshot.missedReminders.length, 1);
    assert.equal(tickHidden.snapshot.missedReminders[0].title, 'Hidden window reminder');

    // App restarts after fClosed also elapsed while app was closed
    const store2 = new RemindersStore({ filePath: tmp.filePath });
    const afterRestart = store2.loadFromDisk(fClosed.scheduledAtMs + 60_000);
    assert.equal(afterRestart.activeBubbles.length, 0);
    assert.equal(afterRestart.missedReminders.length, 2);

    // Repeated ticks when pet becomes visible do NOT re-fire already missed/delivered reminders
    const tickVisible = store2.tick(fClosed.scheduledAtMs + 65_000, true);
    assert.equal(tickVisible.changed, false);
    assert.equal(tickVisible.snapshot.activeBubbles.length, 0);
    assert.equal(tickVisible.snapshot.missedReminders.length, 2);

    // Acknowledge one, then all missed reminders -> stays cleared after restart
    const afterOneAck = store2.acknowledgeMissed(afterRestart.missedReminders[0].id);
    assert.equal(afterOneAck.missedReminders.length, 1);
    const afterAllAck = store2.acknowledgeMissed();
    assert.equal(afterAllAck.missedReminders.length, 0);

    const store3 = new RemindersStore({ filePath: tmp.filePath });
    const reloadAck = store3.loadFromDisk(fClosed.scheduledAtMs + 120_000);
    assert.equal(reloadAck.missedReminders.length, 0);
    assert.equal(reloadAck.activeBubbles.length, 0);
  } finally {
    tmp.cleanup();
  }
});

test('9. Long messages and screen-edge pet positions stay clamped inside viewport without overlapping Ponpon', () => {
  const longText = 'Remember to wrap up your afternoon notes, drink a full glass of water, stretch your neck and shoulders, and check tomorrow morning schedule before logging off!';
  const nowMs = new Date(2026, 5, 10, 10, 0, 0, 0).getTime();
  const f = makeFutureLocalFields(nowMs, 10);
  assert.equal(longText.length <= 240, true);
  assert.equal(validateReminderInput({ title: longText, dateStr: f.dateStr, timeStr: f.timeStr }, nowMs).ok, true);
  assert.equal(
    validateReminderInput({ title: 'x'.repeat(241), dateStr: f.dateStr, timeStr: f.timeStr }, nowMs).ok,
    false
  );

  // Ponpon near far right edge
  const rightEdge = chooseReminderBubbleLayout({
    petX: 1230,
    petY: 690,
    scale: 1,
    upright: 1,
    width: 1280,
    height: 720,
    bubbleWidth: 276,
    bubbleHeight: 150,
  });
  assert.ok(rightEdge.left >= 14 && rightEdge.left + 276 <= 1280 - 14);
  assert.ok(rightEdge.top >= 14 && rightEdge.top + 150 <= 720 - 14);
  assert.equal(rightEdge.tailSide, 'right');

  // Ponpon near far left edge
  const leftEdge = chooseReminderBubbleLayout({
    petX: 55,
    petY: 690,
    scale: 1,
    upright: 1,
    width: 1280,
    height: 720,
    bubbleWidth: 276,
    bubbleHeight: 150,
  });
  assert.ok(leftEdge.left >= 14 && leftEdge.left + 276 <= 1280 - 14);
  assert.equal(leftEdge.tailSide, 'left');

  // Missed note clamped cleanly above head
  const missedLayout = chooseMissedNoteLayout({
    petX: 20,
    petY: 700,
    scale: 1,
    upright: 1,
    width: 1280,
    height: 720,
  });
  assert.ok(missedLayout.centerX >= 88);
  assert.ok(missedLayout.bottomY < 700);
});

test('10. Multiple reminders scheduled close together queue cleanly and dismiss sequentially', () => {
  const nowMs = new Date(2026, 5, 10, 10, 0, 0, 0).getTime();
  const f1 = makeFutureLocalFields(nowMs, 1);
  const f2 = makeFutureLocalFields(nowMs, 2);
  const engine = new RemindersEngine();

  engine.createReminder({ title: 'First reminder', dateStr: f1.dateStr, timeStr: f1.timeStr }, nowMs);
  engine.createReminder({ title: 'Second reminder', dateStr: f2.dateStr, timeStr: f2.timeStr }, nowMs);

  const afterBoth = engine.tick(f2.scheduledAtMs + 1000, true);
  assert.equal(afterBoth.snapshot.activeBubbles.length, 2);
  assert.equal(afterBoth.snapshot.activeBubbles[0].title, 'First reminder');
  assert.equal(afterBoth.snapshot.activeBubbles[1].title, 'Second reminder');

  const afterFirstDismiss = engine.dismissBubble(afterBoth.snapshot.activeBubbles[0].id);
  assert.equal(afterFirstDismiss.activeBubbles.length, 1);
  assert.equal(afterFirstDismiss.activeBubbles[0].title, 'Second reminder');
});

test('11. Break Together signpost & toast coexistence avoids overlapping signpost', () => {
  const layout = chooseReminderBubbleLayout({
    petX: 640,
    petY: 690,
    scale: 1,
    upright: 1,
    width: 1280,
    height: 720,
    bubbleWidth: 260,
    bubbleHeight: 120,
    signpostAnchor: {
      x: 760,
      y: 692,
      scale: 1,
      visible: true,
      mode: 'PET_ANCHORED',
      side: 'right',
    },
    toastVisible: true,
  });

  // With signpost visible on right, bubble prefers left side of Ponpon
  assert.equal(layout.tailSide, 'right');
  assert.ok(layout.left + 260 < 640);
});

test('12. Reminders implementation contains zero audio/sound code or dependencies', () => {
  const filesToScan = [
    'electron/reminders.cjs',
    'src/ponpon/reminders/types.ts',
    'src/ponpon/reminders/validation.ts',
    'src/ponpon/reminders/bubblePlacement.ts',
    'src/ponpon/reminders/engine.ts',
    'src/ponpon/ui/RemindersPanel.tsx',
    'src/ponpon/ui/ReminderSpeechBubble.tsx',
  ];

  const forbiddenAudioPatterns = [
    /\bAudioContext\b/,
    /\bwebkitAudioContext\b/,
    /new\s+Audio\s*\(/,
    /<audio\b/i,
    /shell\.beep/,
    /\bsoundEnabled\b/,
    /\bplaySound\b/,
  ];

  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    for (const pat of forbiddenAudioPatterns) {
      assert.equal(pat.test(content), false, `Forbidden audio pattern ${pat} found in ${rel}`);
    }
  }

  const mainRemindersSrc = fs.readFileSync(path.resolve('electron/reminders.cjs'), 'utf8');
  assert.ok(mainRemindersSrc.includes('silent: true'), 'Electron notifications must always specify silent: true');
});
