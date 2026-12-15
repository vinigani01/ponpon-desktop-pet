import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import { verifyWindowsReleaseArtifacts } from '../scripts/verify-windows-artifacts.mjs';

test('.gitignore preserves build/installer.nsh and ignores release outputs', () => {
  const gitignore = fs.readFileSync(path.resolve('.gitignore'), 'utf8');
  const lines = gitignore
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));

  assert.equal(lines.includes('build/'), false, '.gitignore must not ignore build/ (needed for build/installer.nsh)');
  assert.ok(lines.includes('release/'), '.gitignore should ignore release/ output directory');
  assert.ok(fs.existsSync(path.resolve('build/installer.nsh')), 'build/installer.nsh must exist on disk');

  const nsh = fs.readFileSync(path.resolve('build/installer.nsh'), 'utf8');
  assert.ok(
    nsh.includes('!ifndef BUILD_UNINSTALLER'),
    'build/installer.nsh must guard installer-only Var declarations with !ifndef BUILD_UNINSTALLER'
  );
});

test('package-lock.json includes Windows x64 optional dependencies required by windows-latest CI', () => {
  const lock = JSON.parse(fs.readFileSync(path.resolve('package-lock.json'), 'utf8'));
  const pkgs = lock.packages || {};
  const missingWin32X64 = [];

  for (const entry of Object.values(pkgs)) {
    if (!entry?.optionalDependencies) continue;
    for (const depName of Object.keys(entry.optionalDependencies)) {
      if (depName.includes('win32') && !depName.includes('arm64') && !pkgs[`node_modules/${depName}`]) {
        missingWin32X64.push(depName);
      }
    }
  }

  assert.deepEqual(missingWin32X64, [], 'package-lock.json must retain all win32-x64 optionalDependencies');
  assert.ok(pkgs['node_modules/@typescript/typescript-win32-x64'], '@typescript/typescript-win32-x64 must be locked');
  assert.ok(pkgs['node_modules/@rolldown/binding-win32-x64-msvc'], '@rolldown/binding-win32-x64-msvc must be locked');
  assert.ok(pkgs['node_modules/@tailwindcss/oxide-win32-x64-msvc'], '@tailwindcss/oxide-win32-x64-msvc must be locked');
  assert.ok(pkgs['node_modules/lightningcss-win32-x64-msvc'], 'lightningcss-win32-x64-msvc must be locked');
});

test('package.json defines predictable Windows NSIS & Portable packaging metadata', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
  assert.equal(pkg.build?.executableName, 'Ponpon');
  assert.equal(pkg.build?.asar, true);
  assert.deepEqual(pkg.build?.asarUnpack, ['assets/**']);
  assert.equal(pkg.build?.publish, null);
  assert.equal(pkg.build?.win?.artifactName, '${productName}-Setup-${version}.${ext}');
  assert.equal(pkg.build?.portable?.artifactName, '${productName}-Portable-${version}.${ext}');
  assert.equal(pkg.build?.win?.requestedExecutionLevel, 'asInvoker');
  assert.equal(pkg.build?.nsis?.createDesktopShortcut, true);
  assert.equal(pkg.build?.nsis?.createStartMenuShortcut, true);
  assert.equal(pkg.build?.nsis?.deleteAppDataOnUninstall, false);
  assert.equal(pkg.build?.nsis?.include, 'build/installer.nsh');
  assert.ok(pkg.scripts['dist:win'], 'dist:win script must exist');
  assert.ok(pkg.scripts['dist:win:all'], 'dist:win:all script must exist');
  assert.ok(pkg.scripts['verify:artifacts'], 'verify:artifacts script must exist');
});

test('GitHub Actions CI workflow (windows-build.yml) is valid YAML with least-privilege config', () => {
  const workflowPath = path.resolve('.github/workflows/windows-build.yml');
  assert.ok(fs.existsSync(workflowPath), '.github/workflows/windows-build.yml must exist');
  const doc = yaml.load(fs.readFileSync(workflowPath, 'utf8'));

  assert.ok(doc.on?.push?.branches?.includes('main'));
  assert.ok(doc.on?.pull_request?.branches?.includes('main'));
  assert.ok(doc.on?.workflow_dispatch);
  assert.deepEqual(doc.permissions, { contents: 'read' });
  assert.equal(doc.concurrency?.['cancel-in-progress'], true);

  const job = doc.jobs?.['build-windows'];
  assert.equal(job?.['runs-on'], 'windows-latest');
  const runs = job.steps.map((s) => s.run || s.uses || '').join('\n');
  assert.ok(runs.includes('actions/checkout@v4'));
  assert.ok(runs.includes('actions/setup-node@v4'));
  assert.ok(runs.includes('npm ci'));
  assert.ok(runs.includes('npm run lint'));
  assert.ok(runs.includes('npm test'));
  assert.ok(runs.includes('scripts/verify-windows-artifacts.mjs'));
  assert.ok(runs.includes('actions/upload-artifact@v4'));
});

test('GitHub Actions Release workflow (release-windows.yml) validates version tags and publishes safely', () => {
  const workflowPath = path.resolve('.github/workflows/release-windows.yml');
  assert.ok(fs.existsSync(workflowPath), '.github/workflows/release-windows.yml must exist');
  const doc = yaml.load(fs.readFileSync(workflowPath, 'utf8'));

  assert.deepEqual(doc.on?.push?.tags, ['v*']);
  assert.deepEqual(doc.permissions, { contents: 'write' });
  assert.equal(doc.concurrency?.['cancel-in-progress'], false);

  const job = doc.jobs?.['release-windows'];
  assert.equal(job?.['runs-on'], 'windows-latest');
  const runs = job.steps.map((s) => s.run || s.uses || '').join('\n');
  assert.ok(runs.includes('npm ci'));
  assert.ok(runs.includes('npm run lint'));
  assert.ok(runs.includes('npm test'));
  assert.ok(runs.includes('npm run dist:win:all'));
  assert.ok(runs.includes('scripts/verify-windows-artifacts.mjs'));
  assert.ok(runs.includes('--write-checksums'));
  assert.ok(runs.includes('gh release'));
});

test('verifyWindowsReleaseArtifacts validates expected installers, checksums, and unpacked tree', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ponpon-release-verify-'));
  try {
    fs.writeFileSync(
      path.join(tmpRoot, 'package.json'),
      JSON.stringify({
        name: 'ponpon-desktop-pet',
        version: '1.2.3',
        build: {
          productName: 'Ponpon',
          directories: { output: 'release' },
        },
      })
    );

    const releaseDir = path.join(tmpRoot, 'release');
    const unpackedDir = path.join(releaseDir, 'win-unpacked');
    fs.mkdirSync(path.join(unpackedDir, 'resources', 'app.asar.unpacked', 'assets'), { recursive: true });
    fs.mkdirSync(path.join(unpackedDir, 'resources', 'browser-extension'), { recursive: true });

    fs.writeFileSync(path.join(unpackedDir, 'Ponpon.exe'), Buffer.alloc(4096, 1));
    fs.writeFileSync(path.join(unpackedDir, 'resources', 'app.asar'), Buffer.alloc(2048, 2));
    fs.writeFileSync(
      path.join(unpackedDir, 'resources', 'app.asar.unpacked', 'assets', 'icon.png'),
      Buffer.alloc(1024, 3)
    );
    fs.writeFileSync(
      path.join(unpackedDir, 'resources', 'app.asar.unpacked', 'assets', 'icon.ico'),
      Buffer.alloc(1024, 4)
    );
    fs.writeFileSync(
      path.join(unpackedDir, 'resources', 'browser-extension', 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'Ponpon Companion',
        version: '1.0.0',
        permissions: ['alarms', 'storage', 'tabs'],
      })
    );
    fs.writeFileSync(path.join(releaseDir, 'Ponpon-Setup-1.2.3.exe'), Buffer.alloc(4096, 5));
    fs.writeFileSync(path.join(releaseDir, 'Ponpon-Portable-1.2.3.exe'), Buffer.alloc(4096, 6));

    const summary = verifyWindowsReleaseArtifacts({
      rootDir: tmpRoot,
      mode: 'all',
      writeChecksums: true,
      minExeBytes: 1024,
    });

    assert.equal(summary.installers.length, 2);
    assert.equal(summary.unpacked.length, 5);
    assert.ok(fs.existsSync(summary.checksumFile), 'SHA256SUMS.txt should be written');
    const sumsText = fs.readFileSync(summary.checksumFile, 'utf8');
    assert.ok(sumsText.includes('Ponpon-Setup-1.2.3.exe'));
    assert.ok(sumsText.includes('Ponpon-Portable-1.2.3.exe'));

    fs.unlinkSync(path.join(releaseDir, 'Ponpon-Portable-1.2.3.exe'));
    assert.throws(
      () => verifyWindowsReleaseArtifacts({ rootDir: tmpRoot, mode: 'all', minExeBytes: 1024 }),
      /Missing required release file/
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
