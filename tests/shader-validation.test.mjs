import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const vertexPath = path.resolve('src/ponpon/shaders/vertex.glsl');
const fragmentPath = path.resolve('src/ponpon/shaders/fragment.glsl');

test('GLSL ES 3.00 shaders exist and have valid version headers & balanced delimiters', () => {
  const vs = fs.readFileSync(vertexPath, 'utf8');
  const fsCode = fs.readFileSync(fragmentPath, 'utf8');

  assert.ok(vs.startsWith('#version 300 es'), 'vertex.glsl must start with #version 300 es');
  assert.ok(fsCode.startsWith('#version 300 es'), 'fragment.glsl must start with #version 300 es');

  for (const [name, src] of [
    ['vertex.glsl', vs],
    ['fragment.glsl', fsCode],
  ]) {
    let braceBalance = 0;
    let parenBalance = 0;
    for (const ch of src) {
      if (ch === '{') braceBalance++;
      if (ch === '}') braceBalance--;
      if (ch === '(') parenBalance++;
      if (ch === ')') parenBalance--;
      assert.ok(braceBalance >= 0, `${name} has unmatched closing brace`);
      assert.ok(parenBalance >= 0, `${name} has unmatched closing paren`);
    }
    assert.equal(braceBalance, 0, `${name} has unclosed curly braces`);
    assert.equal(parenBalance, 0, `${name} has unclosed parentheses`);
  }
});

test('fragment.glsl includes all core anatomical SDF components and props', () => {
  const fsCode = fs.readFileSync(fragmentPath, 'utf8');
  const requiredSymbols = [
    'mapHamster',
    'mapHouse',
    'mapLooseSeed',
    'mapBall',
    'mapDrawerBox',
    'renderDrawerBoxPixel',
    'uDrawerOpen',
    'uDrawerScreenPos',
    'getHamsterFurColor',
    'shadeHamster',
    'calcHamsterNormal',
    'calcHamsterAO',
    'calcHamsterShadow',
    'uUpright',
    'uSleepCurl',
    'uDangle',
    'uSquash',
    'uCheekPuff',
    'uEyeOpen',
    'uEyeGaze',
    'uHappyEyes',
    'uHeadPos',
    'uHeadRot',
    'uTorsoRot',
    'uNeckRot',
    'uHeldSeedAmount',
    'uHeldSeedPos',
    'uHeldSeedTilt',
    'uSeedBite',
    'uMouthOpen',
    'uElbowL',
    'uElbowR',
    'uPawInward',
  ];

  for (const sym of requiredSymbols) {
    assert.ok(fsCode.includes(sym), `fragment.glsl missing expected symbol: ${sym}`);
  }

  const drawerBoundMatch = fsCode.match(/buildEntityRay\(\s*uDrawerScreenPos\s*,\s*uDrawerScalePx\s*,\s*([0-9.]+)/);
  assert.ok(drawerBoundMatch && Number(drawerBoundMatch[1]) >= 0.65, 'renderDrawerBoxPixel boundRadius must enclose 3D drawer & shadow');

  assert.ok(fsCode.includes('if (quadMask > 0.01)'), 'floorCut must be gated to quadruped pose only');
  assert.ok(
    fsCode.indexOf('vec4 blendOver(') < fsCode.indexOf('vec4 renderHamsterPixel('),
    'blendOver must be declared before renderHamsterPixel in GLSL ES 3.00'
  );

  const ballBoundMatch = fsCode.match(/buildEntityRay\(\s*uBallScreenPos\s*,\s*uBallScalePx\s*,\s*([0-9.]+)/);
  assert.ok(ballBoundMatch && Number(ballBoundMatch[1]) >= 0.50, 'renderBallPixel boundRadius must enclose y=0 bottom and shadow');
  const seedBoundMatch = fsCode.match(/buildEntityRay\(\s*uSeedScreenPos\s*,\s*uSeedScalePx\s*,\s*([0-9.]+)/);
  assert.ok(seedBoundMatch && Number(seedBoundMatch[1]) >= 0.45, 'renderLooseSeedPixel boundRadius must enclose y=0 bottom and shadow');
  const houseBoundMatch = fsCode.match(/buildEntityRay\(\s*anchor\s*,\s*uHouseScalePx\s*,\s*([0-9.]+)/);
  assert.ok(houseBoundMatch && Number(houseBoundMatch[1]) >= 1.10, 'renderHousePixel boundRadius must enclose behind-shifted house and shadow');
  assert.ok(fsCode.includes('houseOffset = vec3(0.0, 0.0, -'), 'house must sit behind foreground entities in -Z');

  // Verify anatomical visual detailing (larger cupped ears, fingered/toed limbs, detailed nose, rich fur strands)
  assert.ok(fsCode.includes('dEarOuter = sdEllipsoid(qe, vec3(0.049, 0.062, 0.021))'), 'ears must be noticeably sculpted and cupped');
  assert.ok(fsCode.includes('sdSplayedDigits') && fsCode.includes('dFingersFL') && fsCode.includes('dToesBL'), 'front and hind paws must include individual finger/toe SDFs');
  assert.ok(fsCode.includes('dNostril') && fsCode.includes('dPhiltrum'), 'nose and muzzle must include sculpted nostrils and philtrum');
  assert.ok(fsCode.includes('hairStrands') && fsCode.includes('cheekStripe'), 'coat shader must include directional fur strands and markings');

  // Verify shader-linker IR complexity guards (prevent duplicate inlined shading trees)
  const renderHamsterBody = fsCode.slice(
    fsCode.indexOf('vec4 renderHamsterPixel('),
    fsCode.indexOf('vec4 renderHousePixel(')
  );
  const shadeCalls = renderHamsterBody.match(/shadeHamster\(/g) || [];
  assert.equal(shadeCalls.length, 1, 'renderHamsterPixel must call shadeHamster exactly once to keep linker IR small');

  const shadeHamsterBody = fsCode.slice(
    fsCode.indexOf('vec3 shadeHamster('),
    fsCode.indexOf('void buildEntityRay(')
  );
  const furCalls = shadeHamsterBody.match(/getHamsterFurColor\(/g) || [];
  assert.equal(furCalls.length, 1, 'shadeHamster must call getHamsterFurColor at most once');

  const mapHamsterBody = fsCode.slice(
    fsCode.indexOf('vec2 mapHamster('),
    fsCode.indexOf('vec2 mapHouse(')
  );
  assert.ok(!/for\s*\(/.test(mapHamsterBody), 'mapHamster should avoid inner for-loops to prevent ANGLE unroll bloat');
});
