import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { PonponStateMachine } from '../src/ponpon/animation/stateMachine.ts';
import { FileDrawerDragController } from '../src/ponpon/fileDrawer/dragState.ts';
import { chooseDrawerBoxLayout, chooseDrawerPanelLayout } from '../src/ponpon/fileDrawer/drawerPlacement.ts';
import { FileDrawerEngine } from '../src/ponpon/fileDrawer/engine.ts';
import { classifyFileCategory, formatFileSize } from '../src/ponpon/fileDrawer/fileIcons.ts';

const require = createRequire(import.meta.url);
const { FileDrawerStore, createFileDrawerService } = require('../electron/fileDrawer.cjs');

function withTempWorkspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ponpon-drawer-test-'));
  const userDataDir = path.join(dir, 'userData');
  const userFilesDir = path.join(dir, 'userFiles');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(userFilesDir, { recursive: true });
  return {
    dir,
    userDataDir,
    userFilesDir,
    manifestPath: path.join(userDataDir, 'file-drawer-state.json'),
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test('1 & 2. Dropping single and multiple files adds metadata references cleanly and rejects directories', () => {
  const tmp = withTempWorkspace();
  try {
    const f1 = path.join(tmp.userFilesDir, 'notes.txt');
    const f2 = path.join(tmp.userFilesDir, 'photo.png');
    const f3 = path.join(tmp.userFilesDir, 'budget.xlsx');
    const subDir = path.join(tmp.userFilesDir, 'folder');
    fs.writeFileSync(f1, 'hello', 'utf8');
    fs.writeFileSync(f2, 'pngdata', 'utf8');
    fs.writeFileSync(f3, 'sheet', 'utf8');
    fs.mkdirSync(subDir);

    const store = new FileDrawerStore({ filePath: tmp.manifestPath });
    const single = store.addFiles([f1], 1000);
    assert.equal(single.ok, true);
    assert.equal(single.addedCount, 1);
    assert.equal(single.snapshot.entries[0].name, 'notes.txt');
    assert.equal(single.snapshot.entries[0].category, 'document');

    const multi = store.addFiles([f2, f3, subDir], 2000);
    assert.equal(multi.ok, true);
    assert.equal(multi.addedCount, 2);
    assert.equal(multi.rejectedCount, 1);
    assert.equal(multi.snapshot.entries.length, 3);
    assert.deepEqual(
      multi.snapshot.entries.map((e) => e.category).sort(),
      ['document', 'image', 'spreadsheet']
    );
  } finally {
    tmp.cleanup();
  }
});

test('3 & 4. Drawer entries persist atomically across restarts with corrupted/.tmp recovery', () => {
  const tmp = withTempWorkspace();
  try {
    const f1 = path.join(tmp.userFilesDir, 'report.pdf');
    fs.writeFileSync(f1, '%PDF-1.4', 'utf8');

    const storeA = new FileDrawerStore({ filePath: tmp.manifestPath });
    storeA.addFiles([f1], 5000);

    // Reload from disk into a fresh store instance (simulates app restart)
    const storeB = new FileDrawerStore({ filePath: tmp.manifestPath });
    const snapB = storeB.loadFromDisk();
    assert.equal(snapB.entries.length, 1);
    assert.equal(snapB.entries[0].originalPath, path.resolve(f1));
    assert.equal(snapB.entries[0].category, 'pdf');
    assert.equal(snapB.entries[0].available, true);
    assert.equal(snapB.entries[0].sourceKind, 'reference');

    // Simulate crash during write: corrupt main file while keeping valid .tmp
    const valid = fs.readFileSync(tmp.manifestPath, 'utf8');
    fs.writeFileSync(`${tmp.manifestPath}.tmp`, valid, 'utf8');
    fs.writeFileSync(tmp.manifestPath, '{broken json', 'utf8');
    const storeC = new FileDrawerStore({ filePath: tmp.manifestPath });
    assert.equal(storeC.loadFromDisk().entries.length, 1);

    // Corrupt both -> recovers empty without throwing
    fs.writeFileSync(`${tmp.manifestPath}.tmp`, 'bad', 'utf8');
    const storeD = new FileDrawerStore({ filePath: tmp.manifestPath });
    assert.equal(storeD.loadFromDisk().entries.length, 0);
  } finally {
    tmp.cleanup();
  }
});

test('5. Removing an entry removes only drawer metadata and NEVER deletes or modifies original file', () => {
  const tmp = withTempWorkspace();
  try {
    const originalFile = path.join(tmp.userFilesDir, 'keep-me-safe.md');
    fs.writeFileSync(originalFile, '# Important user content', 'utf8');

    const store = new FileDrawerStore({ filePath: tmp.manifestPath });
    const added = store.addFiles([originalFile], 1000);
    const id = added.snapshot.entries[0].id;

    const removed = store.removeEntry(id);
    assert.equal(removed.ok, true);
    assert.equal(removed.snapshot.entries.length, 0);

    // Original file on disk must be completely untouched
    assert.equal(fs.existsSync(originalFile), true);
    assert.equal(fs.readFileSync(originalFile, 'utf8'), '# Important user content');
  } finally {
    tmp.cleanup();
  }
});

test('6 & 7. Native Electron startDrag enables click-through for OS drop targets, uses clean single-file path, and restores forwarding on completion/error', () => {
  const tmp = withTempWorkspace();
  try {
    const docPath = path.join(tmp.userFilesDir, 'upload-me.txt');
    fs.writeFileSync(docPath, 'drag payload', 'utf8');

    const events = [];
    const dragCalls = [];
    let draggingInsideCallback = false;
    let shouldThrowInDrag = false;
    const mockNativeImage = {
      createFromPath: () => ({
        isEmpty: () => false,
        resize: ({ width, height }) => ({ width, height, kind: 'icon' }),
      }),
      createFromBuffer: (_buf, opts) => ({ ...opts, kind: 'buffer-icon' }),
    };

    let service = null;
    const mockWin = {
      isDestroyed: () => false,
      setIgnoreMouseEvents: (ignore, opts) => {
        events.push({ type: 'setIgnoreMouseEvents', ignore, opts: opts || null });
      },
      webContents: {
        isDestroyed: () => false,
        send: (channel, payload) => {
          events.push({ type: 'send', channel, payload: payload || null });
        },
      },
    };
    const mockSender = {
      isDestroyed: () => false,
      startDrag: (opts) => {
        draggingInsideCallback = service.isDraggingOut();
        events.push({ type: 'startDrag', opts });
        dragCalls.push(opts);
        if (shouldThrowInDrag) {
          throw new Error('simulated drag failure');
        }
      },
    };

    service = createFileDrawerService({
      app: { getPath: () => tmp.userDataDir },
      nativeImage: mockNativeImage,
      iconPath: path.resolve('assets/icon.png'),
      getMainWindow: () => mockWin,
      log: () => {},
    });

    const added = service.addFiles([docPath]);
    const id = added.snapshot.entries[0].id;
    assert.equal(service.isDraggingOut(), false);
    events.length = 0;

    const dragResult = service.startDrag(mockSender, id);
    assert.equal(dragResult.ok, true);
    assert.equal(draggingInsideCallback, true, 'isDraggingOut() must be true while OS DoDragDrop runs');
    assert.equal(service.isDraggingOut(), false, 'isDraggingOut() must reset after startDrag completes');
    assert.equal(dragCalls.length, 1);
    assert.equal(dragCalls[0].file, path.resolve(docPath));
    assert.equal(dragCalls[0].files, undefined, 'single-file startDrag should use file without files[] override');
    assert.ok(dragCalls[0].icon, 'startDrag must pass a valid NativeImage icon');

    assert.deepEqual(
      events.map((e) => e.type),
      ['setIgnoreMouseEvents', 'startDrag', 'setIgnoreMouseEvents', 'send']
    );
    assert.deepEqual(events[0], { type: 'setIgnoreMouseEvents', ignore: true, opts: null });
    assert.deepEqual(events[2], { type: 'setIgnoreMouseEvents', ignore: true, opts: { forward: true } });
    assert.deepEqual(events[3], {
      type: 'send',
      channel: 'ponpon:drawer-drag-end',
      payload: { ok: true, reason: null, id },
    });

    // Error path must still restore forwarding click-through and notify renderer
    events.length = 0;
    shouldThrowInDrag = true;
    const failedDrag = service.startDrag(mockSender, id);
    assert.equal(failedDrag.ok, false);
    assert.equal(failedDrag.reason, 'drag-failed');
    assert.equal(service.isDraggingOut(), false);
    assert.deepEqual(events[events.length - 2], {
      type: 'setIgnoreMouseEvents',
      ignore: true,
      opts: { forward: true },
    });
    assert.deepEqual(events[events.length - 1], {
      type: 'send',
      channel: 'ponpon:drawer-drag-end',
      payload: { ok: false, reason: 'drag-failed', id },
    });

    // If original disappears before drag-out, mark unavailable and refuse broken startDrag WITHOUT toggling WS_EX_TRANSPARENT
    events.length = 0;
    shouldThrowInDrag = false;
    fs.unlinkSync(docPath);
    const missingDrag = service.startDrag(mockSender, id);
    assert.equal(missingDrag.ok, false);
    assert.equal(missingDrag.reason, 'missing');
    assert.equal(service.getSnapshot().entries[0].available, false);
    assert.equal(events.some((e) => e.type === 'setIgnoreMouseEvents'), false);
  } finally {
    tmp.cleanup();
  }
});

test('8 & 9. Missing/moved original files are flagged unavailable without crash; duplicate paths are ignored', () => {
  const tmp = withTempWorkspace();
  try {
    const f1 = path.join(tmp.userFilesDir, 'archive.zip');
    fs.writeFileSync(f1, 'zip', 'utf8');

    const store = new FileDrawerStore({ filePath: tmp.manifestPath });
    const first = store.addFiles([f1], 1000);
    assert.equal(first.addedCount, 1);

    const dup = store.addFiles([f1], 2000);
    assert.equal(dup.addedCount, 0);
    assert.equal(dup.duplicateCount, 1);
    assert.equal(dup.snapshot.entries.length, 1);

    fs.unlinkSync(f1);
    const refreshed = store.refreshAvailability();
    assert.equal(refreshed.entries.length, 1);
    assert.equal(refreshed.entries[0].available, false);

    // Removing unavailable entry works cleanly
    const rem = store.removeEntry(refreshed.entries[0].id);
    assert.equal(rem.ok, true);
    assert.equal(rem.snapshot.entries.length, 0);
  } finally {
    tmp.cleanup();
  }
});

test('10 & 11. Handles spaces, Unicode filenames, and large files via metadata stat without loading file bytes', () => {
  const tmp = withTempWorkspace();
  try {
    const unicodeFile = path.join(tmp.userFilesDir, 'My Notes 2026 — 햄도리 📄.txt');
    fs.writeFileSync(unicodeFile, 'hello unicode', 'utf8');

    // Sparse large file (128 MB logical size) to verify statSync metadata-only handling
    const largeFile = path.join(tmp.userFilesDir, 'large-dataset.mp4');
    fs.writeFileSync(largeFile, '', 'utf8');
    fs.truncateSync(largeFile, 128 * 1024 * 1024);

    const store = new FileDrawerStore({ filePath: tmp.manifestPath });
    const res = store.addFiles([unicodeFile, largeFile], 3000);
    assert.equal(res.addedCount, 2);

    const largeEntry = res.snapshot.entries.find((e) => e.name === 'large-dataset.mp4');
    const uniEntry = res.snapshot.entries.find((e) => e.name.includes('햄도리'));
    assert.ok(uniEntry);
    assert.equal(uniEntry.category, 'document');
    assert.ok(largeEntry);
    assert.equal(largeEntry.category, 'video');
    assert.equal(largeEntry.sizeBytes, 128 * 1024 * 1024);
    assert.equal(formatFileSize(largeEntry.sizeBytes), '128 MB');
    assert.equal(classifyFileCategory('app.ts'), 'code');
  } finally {
    tmp.cleanup();
  }
});

test('12. File drop hover & reaction do not break pickup, drag, or Break Together Focus state', () => {
  const machine = new PonponStateMachine(1280, 720);
  machine.update(0.05);

  machine.setFileDropHover(true);
  assert.equal(machine.fileDropHover, true);
  machine.update(0.1);
  assert.equal(machine.state, 'idle');

  machine.triggerFileDropReaction();
  assert.equal(machine.fileDropHover, false);
  assert.ok(machine.fileDropReactionTimer > 0.5);
  assert.ok(machine.particles.some((p) => p.kind === 'sparkle'));

  // Picking up Ponpon still works normally after/during reaction
  const hit = machine.onPointerDown(machine.x, machine.y - 60, true);
  assert.equal(hit, 'pet');
  machine.onPointerMove(machine.x + 30, machine.y - 120, true);
  assert.ok(machine.state === 'pickup' || machine.state === 'drag');
  machine.onPointerUp();

  // Browser preview engine deduplication & localStorage schema sanity
  const previewEngine = new FileDrawerEngine();
  const r = previewEngine.addCandidates([
    { originalPath: 'preview://a.txt#12', name: 'a.txt', sizeBytes: 12 },
    { originalPath: 'preview://a.txt#12', name: 'a.txt', sizeBytes: 12 },
  ]);
  assert.equal(r.addedCount, 1);
  assert.equal(r.duplicateCount, 1);
});

test('13. Drawer mini-box & speech-bubble layouts avoid Break Together signpost, Ponpon, and screen bounds', () => {
  const boxLayout = chooseDrawerBoxLayout({
    petX: 640,
    floorY: 692,
    scale: 1,
    width: 1280,
    signpostAnchor: {
      x: 744,
      y: 692,
      scale: 1,
      visible: true,
      mode: 'PET_ANCHORED',
      side: 'right',
    },
  });
  assert.equal(boxLayout.side, 'left');
  assert.ok(Math.abs(boxLayout.centerX - 744) > 80);

  const panelLayout = chooseDrawerPanelLayout({
    petX: 640,
    petY: 692,
    scale: 1,
    upright: 1,
    width: 1280,
    height: 720,
    panelWidth: 308,
    panelHeight: 220,
    boxCenterX: boxLayout.centerX,
    signpostAnchor: {
      x: 744,
      y: 692,
      scale: 1,
      visible: true,
      mode: 'PET_ANCHORED',
      side: 'right',
    },
    toastVisible: true,
    reminderBubbleActive: true,
  });

  assert.ok(panelLayout.left >= 14 && panelLayout.left + 308 <= 1280 - 14);
  assert.ok(panelLayout.top >= 14 && panelLayout.top + 220 <= 720 - 14);
  // Placed to the left of the box & Ponpon so it doesn't collide with Ponpon or signpost on the right
  assert.ok(panelLayout.left + 308 < 640);
});

test('14. 3D File Drawer cabinet animates spring opening, hover peek, drop bounce, and smooth hide', () => {
  const sm = new PonponStateMachine(1280, 720);
  let snap = sm.update(0.016);
  assert.equal(snap.drawerBox.visible, false);

  // Dragging files over Ponpon smoothly pops in cabinet and pulls drawer open
  sm.setFileDrawerVisualState({ open: false, fileCount: 0, dragOverActive: true, boxHovered: false });
  for (let i = 0; i < 18; i++) snap = sm.update(0.016);
  assert.equal(snap.drawerBox.visible, true);
  assert.ok(snap.drawerBox.visibilityAmt > 0.75, 'drawer cabinet should scale in smoothly');
  assert.ok(snap.drawerBox.openAmount > 0.45, 'top 3D drawer should slide open during drag hover');

  // Dropping file produces bounce, paper pop, and stored file count reflection
  sm.setFileDrawerVisualState({ open: false, fileCount: 2, dragOverActive: false, boxHovered: false });
  sm.triggerFileDropReaction();
  snap = sm.update(0.032);
  assert.ok(snap.drawerBox.paperPop > 0.5, 'paper folders inside 3D drawer pop on drop');
  assert.ok(Math.abs(snap.drawerBox.bounceAmount) > 0.01 || snap.drawerBox.openAmount > 0.1);

  // Opening drawer panel extends 3D drawer to full ~1.0 travel
  sm.setFileDrawerVisualState({ open: true, fileCount: 2, dragOverActive: false, boxHovered: false });
  for (let i = 0; i < 30; i++) snap = sm.update(0.016);
  assert.ok(snap.drawerBox.openAmount > 0.85, 'opening drawer panel slides 3D drawer fully open');

  // Emptying and closing smoothly shrinks cabinet away instead of instant pop
  sm.setFileDrawerVisualState({ open: false, fileCount: 0, dragOverActive: false, boxHovered: false });
  snap = sm.update(0.032);
  assert.ok(snap.drawerBox.visibilityAmt > 0.3 && snap.drawerBox.visibilityAmt < 1.0);
  for (let i = 0; i < 40; i++) snap = sm.update(0.016);
  assert.equal(snap.drawerBox.visible, false);
});

test('15 & 16. Drawer stays stationary during autonomous walk, zoomies, ball play, edge hide, and cursor tracking', () => {
  const sm = new PonponStateMachine(1280, 720);
  sm.setFileDrawerVisualState({ open: false, fileCount: 1, dragOverActive: false, boxHovered: false });
  let snap = sm.update(0.016);
  const initialBoxX = snap.drawerBox.x;
  const initialBoxY = snap.drawerBox.y;

  // 15. Autonomous walk far away + idle/groom state transitions
  sm.moveTargetX = 1120;
  sm.transitionTo('walk', 4.0);
  for (let i = 0; i < 90; i++) snap = sm.update(0.03);
  assert.ok(Math.abs(snap.x - initialBoxX) > 250, 'Ponpon should have walked far away');
  assert.equal(snap.drawerBox.x, initialBoxX);
  assert.equal(snap.drawerBox.y, initialBoxY);
  assert.equal(snap.drawerBox.repositionPhase, 'idle');

  sm.transitionTo('groom', 1.5);
  for (let i = 0; i < 20; i++) snap = sm.update(0.03);
  assert.equal(snap.drawerBox.x, initialBoxX);
  assert.equal(snap.drawerBox.y, initialBoxY);

  // 16. Zoomies, ball play, hide at edge, and cursor approach/petting
  sm.commandZoomies(() => 0.5);
  for (let i = 0; i < 45; i++) snap = sm.update(0.03);
  assert.equal(snap.drawerBox.x, initialBoxX);
  assert.equal(snap.drawerBox.y, initialBoxY);

  sm.commandPlayBall(() => 0.4);
  for (let i = 0; i < 35; i++) snap = sm.update(0.03);
  assert.equal(snap.drawerBox.x, initialBoxX);
  assert.equal(snap.drawerBox.y, initialBoxY);
  sm.commandDismissBall();

  sm.commandHideAtEdge('right');
  for (let i = 0; i < 35; i++) snap = sm.update(0.03);
  assert.equal(snap.drawerBox.x, initialBoxX);
  assert.equal(snap.drawerBox.y, initialBoxY);

  sm.onPointerMove(snap.x + 8, snap.y - 40, true);
  for (let i = 0; i < 20; i++) snap = sm.update(0.03);
  assert.equal(snap.drawerBox.x, initialBoxX);
  assert.equal(snap.drawerBox.y, initialBoxY);
});

test('17. Manual pickup & drop keeps drawer still while carried/falling, then fades out, repositions once, and fades in on land', () => {
  const sm = new PonponStateMachine(1280, 720);
  sm.x = 420;
  sm.setFileDrawerVisualState({ open: true, fileCount: 1, dragOverActive: false, boxHovered: false });
  let snap = sm.update(0.016);
  const startBoxX = snap.drawerBox.x;
  const startBoxY = snap.drawerBox.y;

  // Genuine user pickup & carry far right + lifted into the air
  const hit = sm.onPointerDown(sm.x, sm.y - 40, true);
  assert.equal(hit, 'pet');
  for (let step = 1; step <= 8; step++) {
    sm.onPointerMove(420 + step * 75, sm.floorY - 140, true);
    snap = sm.update(0.016);
    assert.equal(snap.drawerBox.x, startBoxX, 'drawer must not follow while Ponpon is carried');
    assert.equal(snap.drawerBox.repositionPhase, 'idle');
  }
  const dropPetX = sm.x;
  assert.ok(dropPetX > 950);

  // Release in air -> Ponpon falls, drawer STILL waits until ground landing is committed
  sm.onPointerUp();
  assert.equal(sm.state, 'fall');
  snap = sm.update(0.016);
  assert.equal(snap.drawerBox.x, startBoxX, 'drawer must wait until Ponpon lands');
  assert.equal(snap.drawerBox.repositionPhase, 'idle');

  // Step through landing and observe smooth fading_out -> swap -> fading_in -> idle
  let sawFadeOut = false;
  let sawFadeIn = false;
  let midFadeOutCoordsStayAtOld = true;
  for (let i = 0; i < 90; i++) {
    snap = sm.update(0.02);
    if (snap.drawerBox.repositionPhase === 'fading_out') {
      sawFadeOut = true;
      if (snap.drawerBox.x !== startBoxX || snap.drawerBox.y !== startBoxY) {
        midFadeOutCoordsStayAtOld = false;
      }
    }
    if (snap.drawerBox.repositionPhase === 'fading_in') {
      sawFadeIn = true;
    }
  }

  assert.equal(sawFadeOut, true, 'drawer should fade out from old position');
  assert.equal(midFadeOutCoordsStayAtOld, true, 'old coordinates must hold until fade-out finishes');
  assert.equal(sawFadeIn, true, 'drawer should fade in at new position');
  assert.equal(snap.drawerBox.repositionPhase, 'idle');
  assert.equal(snap.drawerBox.transitionOpacity, 1);
  assert.ok(Math.abs(snap.drawerBox.x - sm.x) >= 58, 'repositioned drawer must not overlap Ponpon');
  assert.ok(Math.abs(snap.drawerBox.x - sm.x) <= 110, 'repositioned drawer stays comfortably beside Ponpon');

  // Repeated stray pointerUp events must NOT re-trigger repositioning
  const settledX = snap.drawerBox.x;
  sm.onPointerUp();
  snap = sm.update(0.016);
  assert.equal(snap.drawerBox.repositionPhase, 'idle');
  assert.equal(snap.drawerBox.x, settledX);
});

test('18. Dropping Ponpon when drawer is already comfortably beside him avoids unnecessary movement', () => {
  const sm = new PonponStateMachine(1280, 720);
  sm.x = 640;
  sm.setFileDrawerVisualState({ open: true, fileCount: 1, dragOverActive: false, boxHovered: false });
  let snap = sm.update(0.016);
  const startBoxX = snap.drawerBox.x;

  // Pick up Ponpon slightly and return him right next to original location
  sm.onPointerDown(sm.x, sm.y - 40, true);
  sm.onPointerMove(sm.x + 25, sm.y - 70, true);
  sm.update(0.016);
  sm.onPointerMove(644, sm.floorY, true);
  sm.update(0.016);
  sm.onPointerUp();

  for (let i = 0; i < 20; i++) {
    snap = sm.update(0.02);
    assert.equal(snap.drawerBox.repositionPhase, 'idle');
  }
  assert.equal(snap.drawerBox.x, startBoxX);
});

test('19. Reposition chooses open side near screen edges and clamps above taskbar/work area', () => {
  const sm = new PonponStateMachine(1000, 620);
  sm.setFileDrawerVisualState({ open: true, fileCount: 1, dragOverActive: false, boxHovered: false });
  sm.update(0.016);

  // Drop Ponpon tight against right edge -> drawer must choose left side with clearance
  sm.onPointerDown(sm.x, sm.y - 40, true);
  sm.onPointerMove(968, sm.floorY, true);
  sm.update(0.016);
  sm.onPointerUp();
  let snap = sm.update(0.016);
  for (let i = 0; i < 60; i++) snap = sm.update(0.02);
  assert.equal(snap.drawerBox.side, 'left');
  assert.ok(snap.drawerBox.x <= sm.x - 58 && snap.drawerBox.x >= 36);
  assert.ok(snap.drawerBox.y <= 620 - 12);

  // Drop Ponpon tight against left edge -> drawer must choose right side with clearance
  sm.onPointerDown(sm.x, sm.y - 40, true);
  sm.onPointerMove(32, sm.floorY, true);
  sm.update(0.016);
  sm.onPointerUp();
  for (let i = 0; i < 60; i++) snap = sm.update(0.02);
  assert.equal(snap.drawerBox.side, 'right');
  assert.ok(snap.drawerBox.x >= sm.x + 58 && snap.drawerBox.x <= 1000 - 36);
});

test('20. File drop occurring mid-reposition still triggers reaction cleanly without breaking transition', () => {
  const sm = new PonponStateMachine(1280, 720);
  sm.x = 300;
  sm.setFileDrawerVisualState({ open: false, fileCount: 1, dragOverActive: false, boxHovered: false });
  sm.update(0.016);

  sm.onPointerDown(sm.x, sm.y - 40, true);
  sm.onPointerMove(960, sm.floorY, true);
  sm.update(0.016);
  sm.onPointerUp();

  let snap = sm.update(0.016);
  assert.equal(snap.drawerBox.repositionPhase, 'fading_out');

  // Drop a new file while cabinet is in mid-reposition
  sm.setFileDrawerVisualState({ open: false, fileCount: 2, dragOverActive: false, boxHovered: false });
  sm.triggerFileDropReaction();

  for (let i = 0; i < 60; i++) snap = sm.update(0.02);
  assert.equal(snap.drawerBox.repositionPhase, 'idle');
  assert.equal(snap.drawerBox.fileCount, 2);
  assert.equal(snap.drawerBox.transitionOpacity, 1);
  assert.ok(Math.abs(snap.drawerBox.x - 960) <= 110);
});

test('21. Manual drawer cabinet movement works independently, preserves position across autonomous walks, and clears on distant pet drop', () => {
  const sm = new PonponStateMachine(1280, 720);
  const petStartX = sm.x;
  sm.setFileDrawerVisualState({ open: true, fileCount: 1, dragOverActive: false, boxHovered: false });
  sm.update(0.016);

  sm.moveDrawerBoxManual(210, 640);
  let snap = sm.update(0.016);
  assert.equal(snap.drawerBox.x, 210);
  assert.equal(snap.drawerBox.y, 640);
  assert.equal(snap.drawerBox.manualMoved, true);
  assert.equal(snap.x, petStartX, 'manual drawer drag must never pull Ponpon');

  // Autonomous pet walking does NOT overwrite manual drawer placement
  sm.moveTargetX = 1040;
  sm.transitionTo('walk', 3.0);
  for (let i = 0; i < 60; i++) snap = sm.update(0.03);
  assert.equal(snap.drawerBox.x, 210);
  assert.equal(snap.drawerBox.y, 640);

  // Explicit distant pet drop repositions beside Ponpon again
  sm.onPointerDown(sm.x, sm.y - 40, true);
  sm.onPointerMove(1020, sm.floorY, true);
  sm.update(0.016);
  sm.onPointerUp();
  for (let i = 0; i < 60; i++) snap = sm.update(0.02);
  assert.equal(snap.drawerBox.manualMoved, false);
  assert.ok(Math.abs(snap.drawerBox.x - 1020) <= 110);
});

test('22. Closed drawer ignores pet drop until opened, and panel layout anchors to stationary box even when pet is far', () => {
  const sm = new PonponStateMachine(1280, 720);
  sm.x = 300;
  sm.setFileDrawerVisualState({ open: false, fileCount: 0, dragOverActive: false, boxHovered: false });
  let snap = sm.update(0.016);
  assert.equal(snap.drawerBox.visible, false);

  // Pick up and drop Ponpon across screen while drawer is closed
  sm.onPointerDown(sm.x, sm.y - 40, true);
  sm.onPointerMove(980, sm.floorY, true);
  sm.update(0.016);
  sm.onPointerUp();
  snap = sm.update(0.02);
  assert.equal(snap.drawerBox.visible, false);
  assert.equal(snap.drawerBox.repositionPhase, 'idle');

  // Opening later places it cleanly beside Ponpon's current spot
  sm.setFileDrawerVisualState({ open: true, fileCount: 0, dragOverActive: false, boxHovered: false });
  for (let i = 0; i < 12; i++) snap = sm.update(0.016);
  assert.equal(snap.drawerBox.visible, true);
  assert.ok(Math.abs(snap.drawerBox.x - 980) <= 110);

  // Open panel layout stays anchored to stationary cabinet rather than chasing a distant pet
  const farPetPanel = chooseDrawerPanelLayout({
    petX: 1120,
    petY: 692,
    scale: 1,
    upright: 1,
    width: 1280,
    height: 720,
    panelWidth: 308,
    panelHeight: 190,
    boxCenterX: 260,
    boxFloorY: 692,
  });
  assert.ok(farPetPanel.left < 620, 'speech-bubble panel should anchor beside the stationary drawer at x=260, not pet at x=1120');
});

function createFiveRealTestFiles(userFilesDir) {
  const specs = [
    { name: 'test-document.txt', content: Buffer.from('Ponpon temporary test document contents\n', 'utf8') },
    {
      name: 'test-image.png',
      content: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]),
    },
    { name: 'test-data.csv', content: Buffer.from('id,name,score\n1,ponpon,100\n2,seed,98\n', 'utf8') },
    { name: 'test-pdf.pdf', content: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8') },
    { name: 'test-archive.zip', content: Buffer.from([80, 75, 5, 6, ...new Array(18).fill(0)]) },
  ];
  return specs.map((s) => {
    const filePath = path.join(userFilesDir, s.name);
    fs.writeFileSync(filePath, s.content);
    return { name: s.name, path: path.resolve(filePath) };
  });
}

test('23. Five-file Test A & C: every stored file drags independently in sequential and mixed non-sequential order', () => {
  const tmp = withTempWorkspace();
  try {
    const files = createFiveRealTestFiles(tmp.userFilesDir);
    const dragCalls = [];
    const mockWin = {
      isDestroyed: () => false,
      setIgnoreMouseEvents: () => {},
      webContents: { isDestroyed: () => false, send: () => {} },
    };
    const mockSender = {
      isDestroyed: () => false,
      startDrag: (opts) => dragCalls.push(opts.file),
    };
    const service = createFileDrawerService({
      app: { getPath: () => tmp.userDataDir },
      nativeImage: {
        createFromPath: () => ({ isEmpty: () => false, resize: () => ({ kind: 'icon' }) }),
        createFromBuffer: () => ({ kind: 'buffer' }),
      },
      iconPath: path.resolve('assets/icon.png'),
      getMainWindow: () => mockWin,
      log: () => {},
    });

    const added = service.addFiles(files.map((f) => f.path));
    assert.equal(added.addedCount, 5);
    const entriesByName = new Map(service.getSnapshot().entries.map((e) => [e.name, e]));
    assert.equal(entriesByName.size, 5);

    const ctrl = new FileDrawerDragController({ recoveryMs: 0 });
    const runSingleDrag = (entry, nowMs) => {
      assert.equal(ctrl.canStart(entry, nowMs), true, `controller must allow drag for ${entry.name}`);
      const dragId = ctrl.beginDrag(entry, nowMs);
      assert.ok(dragId !== null);
      assert.equal(ctrl.markNativeDragRunning(dragId), true);
      const res = service.startDrag(mockSender, entry.id);
      assert.equal(res.ok, true);
      ctrl.finishDrag(dragId, 'completed', nowMs + 10);
      assert.equal(ctrl.getSnapshot(nowMs + 10).phase, 'idle');
      assert.equal(ctrl.getSnapshot(nowMs + 10).interactiveBlocked, false);
    };

    // Test A: Sequential 1 -> 2 -> 3 -> 4 -> 5
    files.forEach((f, idx) => {
      runSingleDrag(entriesByName.get(f.name), 1000 + idx * 100);
    });
    assert.deepEqual(
      dragCalls,
      files.map((f) => f.path)
    );

    // Test C: Non-sequential File 4 -> File 1 -> File 5 -> File 2 -> File 3
    dragCalls.length = 0;
    const mixedIndices = [3, 0, 4, 1, 2];
    mixedIndices.forEach((fileIdx, step) => {
      runSingleDrag(entriesByName.get(files[fileIdx].name), 2000 + step * 100);
    });
    assert.deepEqual(
      dragCalls,
      mixedIndices.map((idx) => files[idx].path)
    );
    // All 5 entries remain intact & available
    const snapAfter = service.getSnapshot();
    assert.equal(snapAfter.entries.length, 5);
    assert.ok(snapAfter.entries.every((e) => e.available && fs.existsSync(e.originalPath)));
  } finally {
    tmp.cleanup();
  }
});

test('24. Test B: dragging the same file 6 consecutive times succeeds repeatedly without stuck state', () => {
  const tmp = withTempWorkspace();
  try {
    const files = createFiveRealTestFiles(tmp.userFilesDir);
    const targetFile = files[2]; // test-data.csv
    const delivered = [];
    const mockWin = {
      isDestroyed: () => false,
      setIgnoreMouseEvents: () => {},
      webContents: { isDestroyed: () => false, send: () => {} },
    };
    const mockSender = {
      isDestroyed: () => false,
      startDrag: (opts) => delivered.push(opts.file),
    };
    const service = createFileDrawerService({
      app: { getPath: () => tmp.userDataDir },
      nativeImage: {
        createFromPath: () => ({ isEmpty: () => false, resize: () => ({ kind: 'icon' }) }),
        createFromBuffer: () => ({ kind: 'buffer' }),
      },
      iconPath: path.resolve('assets/icon.png'),
      getMainWindow: () => mockWin,
      log: () => {},
    });

    service.addFiles(files.map((f) => f.path));
    const targetEntry = service.getSnapshot().entries.find((e) => e.name === targetFile.name);
    assert.ok(targetEntry);

    const ctrl = new FileDrawerDragController({ recoveryMs: 160 });
    for (let i = 0; i < 6; i++) {
      const t = 5000 + i * 250;
      const dragId = ctrl.beginDrag(targetEntry, t);
      assert.ok(dragId !== null, `repeat attempt ${i + 1} should start cleanly`);
      ctrl.markNativeDragRunning(dragId);
      const res = service.startDrag(mockSender, targetEntry.id);
      assert.equal(res.ok, true);
      ctrl.finishDrag(dragId, 'completed', t + 20);
      assert.equal(ctrl.getSnapshot(t + 20).phase, 'recovering');
      assert.equal(ctrl.getSnapshot(t + 20).interactiveBlocked, false);
      assert.equal(ctrl.getSnapshot(t + 200).phase, 'idle');
    }

    assert.equal(delivered.length, 6);
    assert.ok(delivered.every((p) => p === targetFile.path));
    assert.equal(ctrl.getSnapshot(8000).completedCount, 6);
  } finally {
    tmp.cleanup();
  }
});

test('25 & 26. Test D & E: cancellation, concurrent lock, IPC/native errors, resetDragState, missing file, and watchdog recover cleanly', () => {
  const tmp = withTempWorkspace();
  try {
    const files = createFiveRealTestFiles(tmp.userFilesDir);
    const delivered = [];
    const mouseEvents = [];
    let simulateCancelOrThrow = false;
    let reentrantResult = null;
    let service = null;

    const mockWin = {
      isDestroyed: () => false,
      setIgnoreMouseEvents: (ignore, opts) => mouseEvents.push({ ignore, opts: opts || null }),
      webContents: { isDestroyed: () => false, send: () => {} },
    };
    const mockSender = {
      isDestroyed: () => false,
      startDrag: (opts) => {
        // Attempt concurrent drag while OS drag is active -> must reject safely without corrupting active drag
        reentrantResult = service.startDrag(mockSender, service.getSnapshot().entries[1].id);
        if (simulateCancelOrThrow) {
          throw new Error('Escape / interrupted');
        }
        delivered.push(opts.file);
      },
    };
    service = createFileDrawerService({
      app: { getPath: () => tmp.userDataDir },
      nativeImage: {
        createFromPath: () => ({ isEmpty: () => false, resize: () => ({ kind: 'icon' }) }),
        createFromBuffer: () => ({ kind: 'buffer' }),
      },
      iconPath: path.resolve('assets/icon.png'),
      getMainWindow: () => mockWin,
      log: () => {},
    });

    service.addFiles(files.map((f) => f.path));
    const entries = service.getSnapshot().entries;
    const ctrl = new FileDrawerDragController({ recoveryMs: 160, watchdogMs: 60_000 });

    // 1. Concurrent drag lock while in progress
    const id0 = ctrl.beginDrag(entries[0], 1000);
    ctrl.markNativeDragRunning(id0);
    assert.equal(ctrl.beginDrag(entries[1], 1005), null, 'renderer rejects overlapping drag while active');
    const r0 = service.startDrag(mockSender, entries[0].id);
    assert.equal(r0.ok, true);
    assert.deepEqual(reentrantResult, { ok: false, reason: 'already-dragging', id: entries[1].id });
    ctrl.finishDrag(id0, 'completed', 1020);
    assert.equal(service.isDraggingOut(), false);

    // 2. Cancelled / throwing native drag still recovers for ALL remaining files
    simulateCancelOrThrow = true;
    const id1 = ctrl.beginDrag(entries[1], 1500);
    ctrl.markNativeDragRunning(id1);
    const rFail = service.startDrag(mockSender, entries[1].id);
    assert.equal(rFail.ok, false);
    assert.equal(service.isDraggingOut(), false);
    ctrl.finishDrag(id1, 'cancelled', 1520, 'escape');
    assert.equal(ctrl.getSnapshot(1520).interactiveBlocked, false);
    assert.deepEqual(mouseEvents[mouseEvents.length - 1], { ignore: true, opts: { forward: true } });

    // 3. Subsequent drag of another file succeeds immediately after cancellation
    simulateCancelOrThrow = false;
    const id2 = ctrl.beginDrag(entries[2], 1700);
    ctrl.markNativeDragRunning(id2);
    const r2 = service.startDrag(mockSender, entries[2].id);
    assert.equal(r2.ok, true);
    ctrl.finishDrag(id2, 'completed', 1720);
    assert.equal(delivered.includes(entries[2].originalPath), true);

    // 4. Removing one file on disk flags ONLY that file unavailable without blocking remaining files
    fs.unlinkSync(entries[3].originalPath);
    const rMissing = service.startDrag(mockSender, entries[3].id);
    assert.equal(rMissing.ok, false);
    assert.equal(rMissing.reason, 'missing');
    const r4 = service.startDrag(mockSender, entries[4].id);
    assert.equal(r4.ok, true);

    // 5. Watchdog auto-recovers a hung drag session after 60s
    const stuckId = ctrl.beginDrag(entries[4], 10_000);
    ctrl.markNativeDragRunning(stuckId);
    assert.equal(ctrl.canStart(entries[4], 15_000), false);
    assert.equal(ctrl.canStart(entries[4], 71_000), true, 'watchdog should recover stale hung drag');

    // 6. resetDragState() on main service is safe when idle and resets cleanly
    assert.equal(service.resetDragState(), false);
  } finally {
    tmp.cleanup();
  }
});



