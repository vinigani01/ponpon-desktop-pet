import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIN_EXE_BYTES = 10 * 1024 * 1024; // Electron Windows binaries/installers are always > 10 MB

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function assertNonEmptyFile(filePath, minBytes = 1) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required release file: ${filePath}`);
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    throw new Error(`Expected regular file but found non-file: ${filePath}`);
  }
  if (stat.size < minBytes) {
    throw new Error(
      `Release file is unexpectedly small (${stat.size} bytes < ${minBytes} bytes): ${filePath}`
    );
  }
  return stat.size;
}

export function verifyUnpackedDirectory(releaseDir, minExeBytes = MIN_EXE_BYTES) {
  const unpackedDir = path.join(releaseDir, 'win-unpacked');
  const required = [
    { path: path.join(unpackedDir, 'Ponpon.exe'), minBytes: minExeBytes },
    { path: path.join(unpackedDir, 'resources', 'app.asar'), minBytes: 1024 },
    { path: path.join(unpackedDir, 'resources', 'app.asar.unpacked', 'assets', 'icon.png'), minBytes: 1024 },
    { path: path.join(unpackedDir, 'resources', 'app.asar.unpacked', 'assets', 'icon.ico'), minBytes: 1024 },
    { path: path.join(unpackedDir, 'resources', 'browser-extension', 'manifest.json'), minBytes: 64 },
  ];

  const verified = [];
  for (const item of required) {
    const size = assertNonEmptyFile(item.path, item.minBytes);
    verified.push({ path: item.path, size });
  }
  return verified;
}

export function verifyWindowsReleaseArtifacts({
  rootDir = process.cwd(),
  mode = 'nsis',
  writeChecksums = false,
  minExeBytes = MIN_EXE_BYTES,
} = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const productName = pkg.build?.productName || 'Ponpon';
  const version = pkg.version;
  if (!version) {
    throw new Error('package.json version is missing');
  }

  const releaseDir = path.join(rootDir, pkg.build?.directories?.output || 'release');
  if (!fs.existsSync(releaseDir)) {
    throw new Error(`Release output directory does not exist: ${releaseDir}`);
  }

  const results = {
    version,
    productName,
    releaseDir,
    unpacked: [],
    installers: [],
    checksumFile: null,
  };

  if (mode === 'dir' || mode === 'nsis' || mode === 'all') {
    if (fs.existsSync(path.join(releaseDir, 'win-unpacked')) || mode === 'dir') {
      results.unpacked = verifyUnpackedDirectory(releaseDir, minExeBytes);
    }
  }

  const expectedExeNames = [];
  if (mode === 'nsis' || mode === 'all') {
    expectedExeNames.push(`${productName}-Setup-${version}.exe`);
  }
  if (mode === 'portable' || mode === 'all') {
    expectedExeNames.push(`${productName}-Portable-${version}.exe`);
  }

  for (const exeName of expectedExeNames) {
    const fullPath = path.join(releaseDir, exeName);
    const size = assertNonEmptyFile(fullPath, minExeBytes);
    const sha256 = sha256File(fullPath);
    results.installers.push({ name: exeName, path: fullPath, size, sha256 });
  }

  if (writeChecksums && results.installers.length > 0) {
    const lines = results.installers.map((entry) => `${entry.sha256}  ${entry.name}`);
    const checksumPath = path.join(releaseDir, 'SHA256SUMS.txt');
    fs.writeFileSync(checksumPath, `${lines.join('\n')}\n`, 'utf8');
    results.checksumFile = checksumPath;
  }

  return results;
}

function parseCliArgs(argv) {
  let mode = 'nsis';
  let writeChecksums = false;
  for (const arg of argv) {
    if (arg.startsWith('--mode=')) {
      mode = arg.slice('--mode='.length);
    } else if (arg === '--write-checksums') {
      writeChecksums = true;
    }
  }
  return { mode, writeChecksums };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const { mode, writeChecksums } = parseCliArgs(process.argv.slice(2));
  try {
    const summary = verifyWindowsReleaseArtifacts({ mode, writeChecksums });
    console.log(`Verified Windows build artifacts for ${summary.productName} v${summary.version} (mode=${mode}):`);
    for (const file of summary.unpacked) {
      console.log(`  [unpacked] ${path.relative(process.cwd(), file.path)} (${file.size} bytes)`);
    }
    for (const exe of summary.installers) {
      console.log(`  [artifact] ${exe.name} (${(exe.size / (1024 * 1024)).toFixed(2)} MB) sha256=${exe.sha256}`);
    }
    if (summary.checksumFile) {
      console.log(`  [checksum] ${path.relative(process.cwd(), summary.checksumFile)}`);
    }
  } catch (err) {
    console.error(`Artifact verification failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
