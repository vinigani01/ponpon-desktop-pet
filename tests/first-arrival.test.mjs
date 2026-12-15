import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { PonponStateMachine } from '../src/ponpon/animation/stateMachine.ts';
import { ARRIVAL_DIALOGUE, FirstArrivalController } from '../src/ponpon/firstArrival/controller.ts';

const require = createRequire(import.meta.url);
const {
  STATE_FILENAME,
  FirstArrivalStore,
  detectPriorUserDataFootprint,
  createFirstArrivalService,
} = require('../electron/firstArrival.cjs');
const { configureAppPaths } = require('../electron/lifecycle.cjs');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeFakeElectronApp(appDataDir) {
  const paths = {
    appData: appDataDir,
    userData: path.join(appDataDir, 'PonponDesktopPet'),
    sessionData: '',
  };
  return {
    getPath(name) {
      return paths[name] ?? appDataDir;
    },
    setPath(name, val) {
      paths[name] = val;
    },
    commandLine: {
      appendSwitch() {},
    },
  };
}

function runSteps(ctrl, count, dt, overrides = {}) {
  const seenBubbles = [];
  let lastBubbleId = null;
  let lastOutput = null;

  for (let i = 0; i < count; i++) {
    const stepInput = {
      dt,
      petVisible: true,
      petState: 'idle',
      hugPhase: 'NONE',
      feedingPhase: 'NONE',
      hasActiveSeed: false,
      meaningfulCursorContact: false,
      bubbleHovered: false,
      higherPriorityBubbleActive: false,
      ...(typeof overrides === 'function' ? overrides(i, ctrl) : overrides),
    };
    const out = ctrl.step(stepInput);
    lastOutput = out;
    const id = out.bubble?.id ?? null;
    if (id !== lastBubbleId) {
      lastBubbleId = id;
      if (out.bubble) {
        seenBubbles.push(out.bubble.text);
      }
    }
  }

  return { seenBubbles, lastOutput };
}

test('Scenario 1: Fresh install runs full arrival sequence once without roaming and returns to normal autonomy', () => {
  const appDataDir = makeTempDir('ponpon-fresh-');
  const fakeApp = makeFakeElectronApp(appDataDir);
  const configured = configureAppPaths(fakeApp);
  assert.equal(configured.preExistingFootprint, false);

  const service = createFirstArrivalService({ app: fakeApp, preExistingFootprint: configured.preExistingFootprint });
  const initial = service.getSnapshot();
  assert.equal(initial.status, 'in_progress');
  assert.equal(initial.stage, 'arrival_1');
  assert.equal(initial.reason, 'fresh-install');

  const ctrl = new FirstArrivalController();
  ctrl.hydrate(initial);

  const machine = new PonponStateMachine(1280, 720);
  const startX = machine.x;
  const seenLines = [];
  let lastLine = null;
  let touchedOnce = false;

  for (let i = 0; i < 650; i++) {
    const dt = 0.05;
    machine.update(dt);

    // Ponpon stays in place looking around / sniffing while intro is active (no autonomous walk away)
    if (ctrl.isActive()) {
      assert.ok(Math.abs(machine.x - startX) < 1, 'Ponpon should stay near spawn during arrival');
      assert.notEqual(machine.state, 'sleep', 'Ponpon must not fall asleep during arrival');
    }

    // Trigger genuine cursor contact after "Did I get lost?" finishes into await_contact
    if (ctrl.getStage() === 'await_contact' && !touchedOnce) {
      touchedOnce = true;
      machine.onPointerMove(machine.x, machine.y - 60, true);
      for (let h = 0; h < 6; h++) {
        machine.update(0.05);
      }
      assert.equal(machine.hasMeaningfulFirstArrivalContact(), true);
    }

    const out = ctrl.step({
      dt,
      petVisible: machine.visible,
      petState: machine.state,
      hugPhase: machine.hugPhase,
      feedingPhase: machine.feedingPhase,
      hasActiveSeed: machine.feeding.hasActiveSeed(),
      meaningfulCursorContact: machine.hasMeaningfulFirstArrivalContact(),
      bubbleHovered: false,
      higherPriorityBubbleActive: false,
    });
    machine.setFirstArrivalState({ active: out.active, mode: out.behaviorMode });
    if (out.triggerCuriousNotice) {
      machine.triggerFirstArrivalNotice();
    }
    for (const patch of out.progressPatches) {
      service.updateProgress(patch);
    }
    const text = out.bubble?.text ?? null;
    if (text && text !== lastLine) {
      seenLines.push(text);
    }
    lastLine = text;
  }

  assert.deepEqual(seenLines, [
    ARRIVAL_DIALOGUE.arrival_1,
    ARRIVAL_DIALOGUE.arrival_2,
    ARRIVAL_DIALOGUE.who_are_you,
    ARRIVAL_DIALOGUE.hungry_1,
    ARRIVAL_DIALOGUE.hungry_2,
  ]);
  assert.equal(ctrl.isActive(), false);
  assert.equal(service.getSnapshot().status, 'completed');
  assert.equal(service.getSnapshot().stage, 'done');
});

test('Scenario 2 & 3: Close/reopen and Windows restart never replay completed arrival sequence', () => {
  const appDataDir = makeTempDir('ponpon-reopen-');
  const fakeApp1 = makeFakeElectronApp(appDataDir);
  const paths1 = configureAppPaths(fakeApp1);
  const svc1 = createFirstArrivalService({ app: fakeApp1, preExistingFootprint: paths1.preExistingFootprint });
  svc1.updateProgress({ status: 'completed', stage: 'done', reason: 'completed-sequence' });
  assert.equal(svc1.getSnapshot().status, 'completed');

  // Reopen app / reboot Windows -> same userData directory
  const fakeApp2 = makeFakeElectronApp(appDataDir);
  const paths2 = configureAppPaths(fakeApp2);
  assert.equal(paths2.preExistingFootprint, true);
  const svc2 = createFirstArrivalService({ app: fakeApp2, preExistingFootprint: paths2.preExistingFootprint });
  assert.equal(svc2.getSnapshot().status, 'completed');

  const ctrl = new FirstArrivalController();
  ctrl.hydrate(svc2.getSnapshot());
  assert.equal(ctrl.isActive(), false);
  const { seenBubbles } = runSteps(ctrl, 120, 0.1);
  assert.deepEqual(seenBubbles, []);
});

test('Scenario 4: App update preserves existing completion flag and ignores version changes', () => {
  const userDataDir = makeTempDir('ponpon-update-');
  const storeV1 = new FirstArrivalStore({ userDataDir });
  storeV1.init({ preExistingFootprint: false, nowMs: 1000 });
  storeV1.updateProgress({ status: 'completed', stage: 'done' }, 2000);

  // Simulate future release startup with no version-based reset
  const storeV2 = new FirstArrivalStore({ userDataDir });
  const loaded = storeV2.init({ preExistingFootprint: true, nowMs: 999999 });
  assert.equal(loaded.status, 'completed');
  assert.equal(loaded.stage, 'done');
});

test('Scenario 5: Crash during arrival resumes cleanly without replaying earlier dialogue lines', () => {
  const userDataDir = makeTempDir('ponpon-crash-');
  const store1 = new FirstArrivalStore({ userDataDir });
  const initSnap = store1.init({ preExistingFootprint: false, nowMs: 1000 });
  assert.equal(initSnap.status, 'in_progress');

  // Persist progress mid-intro (after arrival_1 and arrival_2 already completed, now at who_are_you)
  store1.updateProgress({ stage: 'arrival_2' }, 1100);
  store1.updateProgress({ cursorContactSeen: true, stage: 'who_are_you' }, 1200);
  // Attempting to regress backwards is ignored cleanly
  store1.updateProgress({ stage: 'arrival_1' }, 1300);
  assert.equal(store1.getSnapshot().stage, 'who_are_you');

  // Simulated crash + relaunch
  const store2 = new FirstArrivalStore({ userDataDir });
  const resumed = store2.init({ preExistingFootprint: true, nowMs: 5000 });
  assert.equal(resumed.status, 'in_progress');
  assert.equal(resumed.stage, 'who_are_you');

  const ctrl = new FirstArrivalController();
  ctrl.hydrate(resumed);
  const { seenBubbles } = runSteps(ctrl, 350, 0.05);
  assert.deepEqual(seenBubbles, [
    ARRIVAL_DIALOGUE.who_are_you,
    ARRIVAL_DIALOGUE.hungry_1,
    ARRIVAL_DIALOGUE.hungry_2,
  ]);
  assert.equal(seenBubbles.includes(ARRIVAL_DIALOGUE.arrival_1), false);
  assert.equal(seenBubbles.includes(ARRIVAL_DIALOGUE.arrival_2), false);
});

test('Scenario 6: Fast pass-through is ignored; gentle contact triggers Who are you once and drag pauses safely', () => {
  const machine = new PonponStateMachine(1280, 720);
  machine.setFirstArrivalState({ active: true, mode: 'lost' });

  // Fast 1-frame pass-through across Ponpon (>760 px/s) and exit
  machine.onPointerMove(machine.x - 40, machine.y - 60, true);
  machine.update(0.016);
  machine.onPointerMove(machine.x + 40, machine.y - 60, true);
  machine.onPointerMove(machine.x + 120, machine.y - 60, false);
  machine.update(0.016);
  assert.equal(machine.hasMeaningfulFirstArrivalContact(), false);

  // Gentle hover / petting inside Ponpon triggers meaningful contact
  machine.onPointerMove(machine.x, machine.y - 60, true);
  for (let i = 0; i < 6; i++) machine.update(0.05);
  assert.equal(machine.hasMeaningfulFirstArrivalContact(), true);

  // Repeated touches never repeat "Who are you?" in controller
  const ctrl = new FirstArrivalController();
  ctrl.hydrate({
    version: 1,
    status: 'in_progress',
    stage: 'await_contact',
    reason: 'fresh-install',
    installId: 'test-contact',
    startedAtMs: 1,
    updatedAtMs: 1,
    completedAtMs: null,
    cursorContactSeen: false,
    fedDuringIntro: false,
  });

  // Step while actively dragging -> non-blocking pause, resumes afterward without repeating Who are you?
  const { seenBubbles } = runSteps(ctrl, 320, 0.05, (i) => ({
    petState: i < 20 ? 'drag' : 'idle',
    meaningfulCursorContact: true,
  }));
  assert.equal(seenBubbles.filter((t) => t === ARRIVAL_DIALOGUE.who_are_you).length, 1);
  assert.deepEqual(seenBubbles, [
    ARRIVAL_DIALOGUE.who_are_you,
    ARRIVAL_DIALOGUE.hungry_1,
    ARRIVAL_DIALOGUE.hungry_2,
  ]);
});

test('Scenario 7: User feeds Ponpon during hunger lines cancels pending hunger dialogue and acknowledges seed warmly', () => {
  const ctrl = new FirstArrivalController();
  ctrl.hydrate({
    version: 1,
    status: 'in_progress',
    stage: 'hungry_1',
    reason: 'fresh-install',
    installId: 'test-feed',
    startedAtMs: 1,
    updatedAtMs: 1,
    completedAtMs: null,
    cursorContactSeen: true,
    fedDuringIntro: false,
  });

  const machine = new PonponStateMachine(1280, 720);
  const seen = [];
  let lastText = null;
  let fedTriggered = false;

  for (let i = 0; i < 360; i++) {
    const dt = 0.05;
    machine.update(dt);

    if (ctrl.getStage() === 'hungry_1' && !fedTriggered && i >= 22) {
      fedTriggered = true;
      machine.commandFeedSeed(true);
    }

    const out = ctrl.step({
      dt,
      petVisible: machine.visible,
      petState: machine.state,
      hugPhase: machine.hugPhase,
      feedingPhase: machine.feedingPhase,
      hasActiveSeed: machine.feeding.hasActiveSeed(),
      meaningfulCursorContact: false,
      bubbleHovered: false,
      higherPriorityBubbleActive: false,
    });
    const text = out.bubble?.text ?? null;
    if (text && text !== lastText) {
      seen.push(text);
    }
    lastText = text;
  }

  assert.equal(seen.includes(ARRIVAL_DIALOGUE.hungry_1), true);
  assert.equal(seen.includes(ARRIVAL_DIALOGUE.hungry_2), false, 'Should cancel hungry_2 once seed is provided');
  assert.equal(seen.includes(ARRIVAL_DIALOGUE.fed_thanks), true);
  assert.equal(ctrl.isCompleted(), true);
});

test('Scenario 8: Existing user without first-arrival-state.json is automatically migrated and skips intro', () => {
  const appDataDir = makeTempDir('ponpon-existing-user-');
  const legacyDir = path.join(appDataDir, 'PonponDesktopPet');
  fs.mkdirSync(path.join(legacyDir, 'Logs'), { recursive: true });
  fs.writeFileSync(path.join(legacyDir, 'break-together-state.json'), '{"version":1}', 'utf8');
  fs.writeFileSync(path.join(legacyDir, 'Logs', 'startup.log'), '[INFO] prior launch\n', 'utf8');

  const fakeApp = makeFakeElectronApp(appDataDir);
  const configured = configureAppPaths(fakeApp);
  assert.equal(configured.preExistingFootprint, true);

  const service = createFirstArrivalService({ app: fakeApp, preExistingFootprint: configured.preExistingFootprint });
  const snap = service.getSnapshot();
  assert.equal(snap.status, 'completed');
  assert.equal(snap.stage, 'done');
  assert.equal(snap.reason, 'existing-user-migration');
  assert.equal(fs.existsSync(path.join(legacyDir, STATE_FILENAME)), true);
});

test('Scenario 9: Installer upgrade/reinstall over existing install preserves first-arrival state and honors upgrade receipt', () => {
  const appDataDir = makeTempDir('ponpon-nsis-upgrade-');
  const userDataDir = path.join(appDataDir, 'PonponDesktopPet');
  fs.mkdirSync(userDataDir, { recursive: true });
  // Case A: NSIS customInstall writes install-receipt.json for an upgrade where old build lacked first-arrival-state.json
  fs.writeFileSync(path.join(userDataDir, 'install-receipt.json'), '{"upgradedExistingInstall":true}', 'utf8');

  assert.equal(detectPriorUserDataFootprint(userDataDir), true);
  const fakeApp = makeFakeElectronApp(appDataDir);
  const configured = configureAppPaths(fakeApp);
  assert.equal(configured.preExistingFootprint, true);
  const service = createFirstArrivalService({ app: fakeApp, preExistingFootprint: configured.preExistingFootprint });
  assert.equal(service.getSnapshot().status, 'completed');

  // Case B: NSIS script preserves existing first-arrival-state.json across reinstall
  const installerNsh = fs.readFileSync(path.resolve('build/installer.nsh'), 'utf8');
  assert.ok(installerNsh.includes('first-arrival-state.json'));
  assert.ok(installerNsh.includes('$APPDATA\\PonponDesktopPet'));
  assert.equal(installerNsh.includes('RMDir /r "$APPDATA'), false);
});

test('Scenario 10: Clean installation on a new Windows user profile triggers fresh first-arrival experience', () => {
  // Profile A already completed onboarding
  const profileAAppData = makeTempDir('ponpon-profile-a-');
  const appA = makeFakeElectronApp(profileAAppData);
  const pathsA = configureAppPaths(appA);
  const svcA = createFirstArrivalService({ app: appA, preExistingFootprint: pathsA.preExistingFootprint });
  svcA.updateProgress({ status: 'completed', stage: 'done' });
  assert.equal(svcA.getSnapshot().status, 'completed');

  // Profile B has a brand new %APPDATA% profile
  const profileBAppData = makeTempDir('ponpon-profile-b-');
  const appB = makeFakeElectronApp(profileBAppData);
  const pathsB = configureAppPaths(appB);
  assert.equal(pathsB.preExistingFootprint, false);
  const svcB = createFirstArrivalService({ app: appB, preExistingFootprint: pathsB.preExistingFootprint });
  assert.equal(svcB.getSnapshot().status, 'in_progress');
  assert.equal(svcB.getSnapshot().stage, 'arrival_1');
});

test('Scenario 11: Fresh NSIS installer receipt starts first-arrival intro even when dev/preview Logs & SessionData already existed', () => {
  const appDataDir = makeTempDir('ponpon-dev-then-install-');
  const userDataDir = path.join(appDataDir, 'PonponDesktopPet');
  fs.mkdirSync(path.join(userDataDir, 'Logs'), { recursive: true });
  fs.mkdirSync(path.join(userDataDir, 'SessionData'), { recursive: true });
  fs.writeFileSync(path.join(userDataDir, 'Logs', 'startup.log'), '[INFO] prior npm start\n', 'utf8');
  fs.writeFileSync(path.join(userDataDir, 'SessionData', 'Preferences'), '{}', 'utf8');

  // Installer writes freshInstallPending receipt on fresh NSIS install
  fs.writeFileSync(
    path.join(userDataDir, 'install-receipt.json'),
    JSON.stringify({ upgradedExistingInstall: false, freshInstallPending: true }),
    'utf8'
  );

  const fakeApp = makeFakeElectronApp(appDataDir);
  const paths = configureAppPaths(fakeApp);
  assert.equal(paths.preExistingFootprint, true);

  const svc1 = createFirstArrivalService({ app: fakeApp, preExistingFootprint: paths.preExistingFootprint });
  const snap1 = svc1.getSnapshot();
  assert.equal(snap1.status, 'in_progress');
  assert.equal(snap1.stage, 'arrival_1');
  assert.equal(snap1.reason, 'fresh-installer-receipt');

  // Receipt is immediately consumed so closing/reopening or reinstalling after completion never replays
  const consumedReceipt = JSON.parse(fs.readFileSync(path.join(userDataDir, 'install-receipt.json'), 'utf8'));
  assert.equal(consumedReceipt.freshInstallPending, false);

  svc1.updateProgress({ status: 'completed', stage: 'done', reason: 'completed-sequence' });

  // Even if a future installer somehow left freshInstallPending true, user-completed intro never replays
  fs.writeFileSync(
    path.join(userDataDir, 'install-receipt.json'),
    JSON.stringify({ upgradedExistingInstall: false, freshInstallPending: true }),
    'utf8'
  );
  const svc2 = createFirstArrivalService({ app: fakeApp, preExistingFootprint: true });
  assert.equal(svc2.getSnapshot().status, 'completed');
  assert.equal(svc2.getSnapshot().reason, 'completed-sequence');
});

test('Scenario 12: Accidental dev-footprint migration recovers once when fresh NSIS installer receipt is present, then stays completed forever', () => {
  const userDataDir = makeTempDir('ponpon-recover-migration-');
  const storePrev = new FirstArrivalStore({ userDataDir });
  // Simulate earlier v1.0.0 launch skipping intro due to existing Logs/SessionData
  const skipped = storePrev.init({ preExistingFootprint: true, nowMs: 1000 });
  assert.equal(skipped.status, 'completed');
  assert.equal(skipped.reason, 'existing-user-migration');

  // Clean reinstall writes freshInstallPending receipt
  fs.writeFileSync(
    path.join(userDataDir, 'install-receipt.json'),
    JSON.stringify({ upgradedExistingInstall: false, freshInstallPending: true }),
    'utf8'
  );
  const storeFixed = new FirstArrivalStore({ userDataDir });
  const recovered = storeFixed.init({ preExistingFootprint: true, nowMs: 2000 });
  assert.equal(recovered.status, 'in_progress');
  assert.equal(recovered.stage, 'arrival_1');
  assert.equal(recovered.reason, 'fresh-installer-receipt');

  storeFixed.updateProgress({ status: 'completed', stage: 'done' }, 3000);
  const storeAfter = new FirstArrivalStore({ userDataDir });
  assert.equal(storeAfter.init({ preExistingFootprint: true, nowMs: 4000 }).status, 'completed');
});

