import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

test('package.json defines Electron + Node >=22.12 compatibility with zero native C++/Rust deps', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  assert.equal(pkg.main, 'electron/main.cjs');
  assert.ok(pkg.devDependencies.electron, 'electron must be present in devDependencies');
  assert.ok(pkg.scripts.start, 'start script must exist');
  assert.ok(pkg.engines?.node?.includes('22.12'), 'engines.node must support Node 22+ and 26.14.0');

  const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const forbidden of ['node-gyp', 'robotjs', 'ffi-napi', 'ref-napi', 'rust']) {
    assert.equal(allDeps[forbidden], undefined, `Native/forbidden dependency ${forbidden} should not be present`);
  }
});

test('All Electron CommonJS modules pass Node syntax verification', () => {
  const files = [
    'electron/main.cjs',
    'electron/preload.cjs',
    'electron/tray.cjs',
    'electron/window.cjs',
    'electron/lifecycle.cjs',
    'electron/reminders.cjs',
    'electron/fileDrawer.cjs',
    'electron/antiDistractionCore.cjs',
    'electron/antiDistractionBridge.cjs',
    'electron/antiDistraction.cjs',
    'electron/firstArrival.cjs',
  ];
  for (const f of files) {
    assert.ok(fs.existsSync(path.resolve(f)), `Missing Electron file ${f}`);
    execFileSync(process.execPath, ['--check', path.resolve(f)], { stdio: 'pipe' });
  }
});

test('Browser extension uses minimal MV3 permissions and preload never exposes bridgeToken', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('browser-extension/manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions.slice().sort(), ['alarms', 'storage', 'tabs']);
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1/*']);
  assert.equal(manifest.permissions.includes('<all_urls>'), false);
  assert.equal(manifest.permissions.includes('history'), false);

  const preloadSrc = fs.readFileSync(path.resolve('electron/preload.cjs'), 'utf8');
  assert.equal(preloadSrc.includes('bridgeToken'), false, 'Preload must never receive or expose bridgeToken');
});

test('Tray PNG and Windows ICO icons exist and have valid binary headers', () => {
  const iconPngPath = path.resolve('assets/icon.png');
  assert.ok(fs.existsSync(iconPngPath), 'assets/icon.png must exist');
  const pngBuf = fs.readFileSync(iconPngPath);
  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(pngBuf.subarray(0, 8).equals(pngSig), 'assets/icon.png must be a valid PNG');

  const iconIcoPath = path.resolve('assets/icon.ico');
  assert.ok(fs.existsSync(iconIcoPath), 'assets/icon.ico must exist');
  const icoBuf = fs.readFileSync(iconIcoPath);
  assert.equal(icoBuf.readUInt16LE(0), 0, 'ICO reserved field must be 0');
  assert.equal(icoBuf.readUInt16LE(2), 1, 'ICO type field must be 1');
  assert.ok(icoBuf.readUInt16LE(4) >= 4, 'ICO must include multiple icon resolutions');
});

test('package.json defines electron-builder Windows NSIS installer configuration', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  assert.ok(pkg.devDependencies['electron-builder'], 'electron-builder must be in devDependencies');
  assert.ok(pkg.scripts['dist:win'], 'dist:win script must exist');
  assert.equal(pkg.build?.appId, 'com.ponpon.desktop.pet');
  assert.equal(pkg.build?.win?.icon, 'assets/icon.ico');
  assert.ok(pkg.build?.nsis, 'nsis installer configuration must exist');
  assert.equal(pkg.build?.nsis?.deleteAppDataOnUninstall, false, 'NSIS must preserve per-user AppData across upgrades/reinstalls');
  assert.equal(pkg.build?.nsis?.include, 'build/installer.nsh', 'NSIS custom upgrade hooks include must exist');
  assert.ok(fs.existsSync(path.resolve('build/installer.nsh')), 'build/installer.nsh must exist');
});

test('Electron lifecycle disables neither hardware acceleration nor context isolation', () => {
  const mainSrc = fs.readFileSync(path.resolve('electron/main.cjs'), 'utf8');
  const winSrc = fs.readFileSync(path.resolve('electron/window.cjs'), 'utf8');
  assert.equal(mainSrc.includes('disableHardwareAcceleration'), false, 'Do not artificially disable hardware acceleration');
  assert.ok(winSrc.includes('contextIsolation: true'), 'contextIsolation must be enabled');
  assert.ok(winSrc.includes('nodeIntegration: false'), 'nodeIntegration must remain disabled');
  assert.ok(winSrc.includes('transparent: true'), 'Window must be transparent');
  assert.ok(winSrc.includes('alwaysOnTop: true'), 'Window must support alwaysOnTop');
});
