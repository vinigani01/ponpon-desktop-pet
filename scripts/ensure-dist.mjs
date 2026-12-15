import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const distIndex = path.resolve('dist/index.html');
const iconPngFile = path.resolve('assets/icon.png');
const iconIcoFile = path.resolve('assets/icon.ico');

if (!fs.existsSync(iconPngFile) || !fs.existsSync(iconIcoFile)) {
  console.log('[Ponpon] Generating tray/app icons...');
  execSync('node scripts/generate-icon.mjs', { stdio: 'inherit' });
}

if (!fs.existsSync(distIndex)) {
  console.log('[Ponpon] Building renderer bundle (dist/index.html)...');
  execSync('npm run build', { stdio: 'inherit' });
}
