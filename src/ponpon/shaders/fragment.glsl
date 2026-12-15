#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform int uQuality; // 0 = eco, 1 = balanced, 2 = high

// Diagnostic / Camera mode
uniform float uOrbitMode; // 0 = desktop pet mode, 1 = studio inspection camera
uniform float uCamYaw;
uniform float uCamPitch;
uniform float uCamDist;

// Pet screen placement (pixel space from top-left, y down)
uniform vec2 uPetScreenPos; // foot-ground anchor on desktop
uniform float uPetScalePx;  // pixels per 1.0 local world unit
uniform float uPetYaw;      // facing angle in radians (0 = +Z towards viewer, +PI/2 = right, -PI/2 = left)
uniform float uPetTilt;     // drag swing / body roll
uniform float uPetPitch;    // body pitch (e.g. diving/climbing)
uniform float uVisible;

// Pose uniforms driven by centralized animation state machine
uniform float uUpright;
uniform float uSleepCurl;
uniform float uDangle;
uniform float uSquash;

uniform vec3 uRumpPos;
uniform vec3 uRumpRad;
uniform vec3 uMidPos;
uniform vec3 uMidRad;
uniform vec3 uChestPos;
uniform vec3 uChestRad;
uniform vec3 uBellyPos;
uniform vec3 uBellyRad;

uniform vec3 uHeadPos;
uniform vec3 uHeadRot; // x=pitch, y=yaw, z=roll
uniform vec3 uTorsoRot; // x=pitch, y=yaw, z=roll (upper chest twist, pelvis stays planted)
uniform vec2 uNeckRot;  // x=pitch, y=yaw (cervical articulation blending into shoulders)
uniform float uCheekPuff;
uniform float uEarTwitchL;
uniform float uEarTwitchR;
uniform float uEyeClose;
uniform float uEyeOpen;
uniform vec2 uEyeGaze;
uniform float uHappyEyes;
uniform float uSniffBob;
uniform float uChewPhase;
uniform float uBreathPhase;

uniform vec3 uShoulderL;
uniform vec3 uShoulderR;
uniform vec3 uElbowL;
uniform vec3 uElbowR;
uniform vec3 uPawFL;
uniform vec3 uPawFR;
uniform float uPawInward;

uniform vec3 uHipL;
uniform vec3 uHipR;
uniform vec3 uPawBL;
uniform vec3 uPawBR;

uniform vec3 uTailPos;
uniform vec3 uTailDir;

uniform float uHeldSeedAmount;
uniform float uHeldSeedSpin;
uniform vec3 uHeldSeedPos;
uniform float uHeldSeedTilt;
uniform float uSeedBite;
uniform float uMouthOpen;

// Props (screen pixel coordinates)
uniform vec2 uHouseScreenPos;
uniform float uHouseScalePx;
uniform float uHouseBounce;
uniform float uHouseVisible;

uniform vec2 uSeedScreenPos;
uniform float uSeedScalePx;
uniform float uSeedRot;
uniform float uSeedVisible;
uniform float uSeedInFront;

uniform vec2 uBallScreenPos;
uniform float uBallScalePx;
uniform vec2 uBallRot;
uniform float uBallRotY;
uniform vec3 uBallSquash;
uniform vec2 uBallShadowPos;
uniform vec2 uBallShadowRad;
uniform float uBallShadowAlpha;
uniform float uBallVisible;
uniform float uBallInFront;

uniform vec2 uDrawerScreenPos;
uniform float uDrawerScalePx;
uniform float uDrawerVisible;
uniform float uDrawerOpacity;
uniform float uDrawerOpen;
uniform float uDrawerHover;
uniform float uDrawerBounce;
uniform float uDrawerTilt;
uniform float uDrawerFacing;
uniform float uDrawerFiles;
uniform float uDrawerPaperPop;

// Material IDs
const float MAT_FUR_BODY = 1.0;
const float MAT_FUR_HEAD = 2.0;
const float MAT_EAR_OUTER = 3.0;
const float MAT_EAR_INNER = 4.0;
const float MAT_EYE = 5.0;
const float MAT_NOSE = 6.0;
const float MAT_PAW = 7.0;
const float MAT_SEED = 8.0;
const float MAT_HOUSE = 9.0;
const float MAT_HOUSE_DARK = 10.0;
const float MAT_BALL = 11.0;
const float MAT_EYELID = 12.0;
const float MAT_TAIL = 13.0;
const float MAT_DRAWER_BODY = 14.0;
const float MAT_DRAWER_FRONT = 15.0;
const float MAT_DRAWER_CAVITY = 16.0;
const float MAT_DRAWER_HANDLE = 17.0;
const float MAT_DRAWER_PAPER = 18.0;

// --- Rotation & SDF Primitives ---

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

vec3 rotateYXZ(vec3 p, float yaw, float pitch, float roll) {
  p.xy = rot2(-roll) * p.xy;
  p.yz = rot2(-pitch) * p.yz;
  p.xz = rot2(-yaw) * p.xz;
  return p;
}

vec3 applyRotYXZForward(vec3 p, float yaw, float pitch, float roll) {
  p.xz = rot2(yaw) * p.xz;
  p.yz = rot2(pitch) * p.yz;
  p.xy = rot2(roll) * p.xy;
  return p;
}

vec3 rotatePointAround(vec3 pt, vec3 pivot, float yaw, float pitch, float roll) {
  return pivot + applyRotYXZForward(pt - pivot, yaw, pitch, roll);
}

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float smax(float a, float b, float k) {
  return -smin(-a, -b, k);
}

float sdEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-5);
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 ba = b - a;
  vec3 pa = p - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}

float sdSplayedDigits(vec3 qp, float spreadOuter, float baseZ, float tipZ, float tipY, float baseR, float tipR) {
  vec3 qs = vec3(abs(qp.x), qp.y, qp.z);
  float xIn = spreadOuter * 0.3333;
  float dInner = sdCapsule(
    qs,
    vec3(xIn * 0.68, 0.001, baseZ),
    vec3(xIn * 1.12, tipY, baseZ + (tipZ - baseZ) * 0.9467),
    baseR,
    tipR
  );
  float dOuter = sdCapsule(
    qs,
    vec3(spreadOuter * 0.68, 0.001, baseZ),
    vec3(spreadOuter * 1.12, tipY, baseZ + (tipZ - baseZ) * 0.84),
    baseR,
    tipR
  );
  return min(dInner, dOuter);
}

float sdRoundBox(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}

float sdCylinderY(vec3 p, float r, float h) {
  vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0));
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z
  );
}

// --- Transform World Point to Hamster Local Space ---

vec3 toHamsterLocal(vec3 wp) {
  // Apply body tilt (drag swing) around upper-center pivot and yaw around vertical ground axis
  vec3 p = wp;
  // Ground-anchored yaw rotation
  p.xz = rot2(-uPetYaw) * p.xz;
  // Body roll/swing around scruff/center
  vec3 pivot = mix(vec3(0.0, 0.28, 0.0), vec3(0.0, 0.62, 0.0), uDangle);
  p -= pivot;
  p.xy = rot2(-uPetTilt) * p.xy;
  p.yz = rot2(-uPetPitch) * p.yz;
  p += pivot;

  // Gentle volume-preserving squash & stretch anchored at y = 0 without angular silhouette distortion
  float sy = clamp(1.0 - uSquash, 0.84, 1.18);
  float sxz = inversesqrt(sy);
  p.y /= sy;
  p.xz /= sxz;
  return p;
}

vec3 toHeadLocal(vec3 hp) {
  vec3 p = hp - uHeadPos;
  p = rotateYXZ(p, uHeadRot.y, uHeadRot.x, uHeadRot.z);
  return p;
}

// --- Hamster Signed Distance Field ---

// Returns vec4(dist, matId, auxA, auxB)
// Note: we evaluate exact anatomical surface and remember local position for coherent fur shading
vec2 mapHamster(vec3 wp, out vec3 outBodyP, out vec3 outHeadP) {
  vec3 p = toHamsterLocal(wp);
  outBodyP = p;

  // Subtle breathing expansion on ribcage/belly
  float breath = 1.0 + 0.018 * sin(uBreathPhase);
  float quadMask = clamp(1.0 - uUpright - uDangle, 0.0, 1.0);

  // 1. Core torso: smoothly connected Rump -> Mid-Back -> Chest -> Belly
  vec3 rumpRad = uRumpRad * vec3(1.0, 1.0, 1.0);
  vec3 midRad = uMidRad * vec3(breath, 0.98 + 0.02 * breath, 1.0);
  vec3 chestRad = uChestRad * vec3(breath, 1.0, 1.0);

  vec3 pRump = p - uRumpPos;
  float dRump = sdEllipsoid(pRump, rumpRad);

  // Subtle paired rear haunch cheeks & soft vertical cleft beneath tail (authentic rear/peek anatomy)
  if (quadMask > 0.01) {
    vec3 qButt = vec3(abs(p.x), p.y, p.z);
    float dButtCheeks = sdEllipsoid(
      qButt - vec3(0.088, uRumpPos.y - 0.044, uRumpPos.z - 0.045),
      vec3(0.146, 0.134, 0.156)
    );
    float dButtRump = smin(dRump, dButtCheeks, 0.048);
    float dButtCleft = sdCapsule(
      p,
      vec3(0.0, 0.032, uTailPos.z + 0.025),
      vec3(0.0, uTailPos.y - 0.016, uTailPos.z + 0.004),
      0.011,
      0.013
    );
    dButtRump = smax(dButtRump, -dButtCleft, 0.022);
    dRump = mix(dRump, dButtRump, quadMask);
  }

  // Hierarchical upper-torso & neck articulation (pelvis, rump & planted feet remain stationary in root space)
  float torsoScale = clamp(1.0 - uSleepCurl, 0.0, 1.0);
  vec3 torsoRot = uTorsoRot * torsoScale;
  vec2 neckRot = uNeckRot * torsoScale;
  vec3 upperPivot = mix(vec3(0.0, 0.18, -0.04), vec3(0.0, 0.24, 0.0), uUpright);
  float frontArmTorsoW = clamp((uUpright - 0.35) / 0.45, 0.0, 1.0);

  vec3 midAnchor = rotatePointAround(uMidPos, upperPivot, torsoRot.y * 0.42, torsoRot.x * 0.42, torsoRot.z * 0.42);
  vec3 pMid = rotateYXZ(p - midAnchor, torsoRot.y * 0.42, torsoRot.x * 0.42, torsoRot.z * 0.42);
  float dMid = sdEllipsoid(pMid, midRad);

  vec3 chestAnchor = rotatePointAround(uChestPos, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z);
  vec3 pChest = rotateYXZ(p - chestAnchor, torsoRot.y, torsoRot.x, torsoRot.z);
  float dChest = sdEllipsoid(pChest, chestRad);

  vec3 pBelly = p - uBellyPos;
  float dBelly = sdEllipsoid(pBelly, uBellyRad * vec3(breath, 1.0, 1.0));

  // Controlled smooth unions preserve continuous curved dorsal, flank & ventral silhouette
  float dTorso = smin(dRump, dMid, 0.105);
  dTorso = smin(dTorso, dChest, 0.098);
  dTorso = smin(dTorso, dBelly, 0.088);

  // Ground-hugging ventral line ONLY in quadruped pose (never run smax(..., 0.0) or flatten picked-up/upright bodies)
  if (quadMask > 0.01) {
    float floorCut = -(p.y - 0.020) * 0.65;
    float dQuadTorso = smax(dTorso, floorCut, 0.024);
    dTorso = mix(dTorso, dQuadTorso, quadMask);
  }

  // 2. Neck & Head (hierarchical cervical bend + skull rotation anchored to upper chest)
  vec3 neckBase = chestAnchor + applyRotYXZForward(vec3(0.0, 0.030, 0.014), torsoRot.y, torsoRot.x, torsoRot.z);
  vec3 headTorsoPos = rotatePointAround(uHeadPos, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z);
  vec3 headEffPos = rotatePointAround(headTorsoPos, neckBase, neckRot.y, neckRot.x, 0.0);
  vec3 headTotalRot = vec3(
    torsoRot.x + neckRot.x + uHeadRot.x,
    torsoRot.y + neckRot.y + uHeadRot.y,
    torsoRot.z + uHeadRot.z
  );

  vec3 qh = rotateYXZ(p - headEffPos, headTotalRot.y, headTotalRot.x, headTotalRot.z);
  outHeadP = qh;

  // Cranium dome (slightly sleeker crown in quadruped so forehead slopes smoothly up to dorsal arch)
  float dCranium = sdEllipsoid(qh - vec3(0.0, 0.015 - 0.004 * quadMask, -0.025), vec3(0.172 - 0.006 * quadMask, 0.156 - 0.012 * quadMask, 0.178 - 0.006 * quadMask));

  // Soft neck bridge connecting shoulders to skull base without saddle dip or straight capsule crease
  vec3 headNeckEnd = headEffPos + applyRotYXZForward(vec3(0.0, -0.018, -0.018), headTotalRot.y, headTotalRot.x, headTotalRot.z);
  float dNeck = sdCapsule(p, neckBase, headNeckEnd, mix(0.168, 0.148, quadMask), mix(0.154, 0.136, quadMask));
  dTorso = smin(dTorso, dNeck, 0.078);

  // Cheek pouches (extra plump and low-hanging in quadruped side profile, puffable when eating)
  vec3 qCheek = vec3(abs(qh.x), qh.y, qh.z);
  float puff = 1.0 + 0.28 * uCheekPuff;
  float chewWobble = 0.008 * sin(uChewPhase * 2.0) * uCheekPuff;
  vec3 cheekCenter = vec3(0.126 + 0.015 * uCheekPuff, -0.048 - 0.012 * quadMask + chewWobble, 0.036);
  vec3 cheekRad = vec3(0.102 * puff, (0.090 + 0.010 * quadMask) * (1.0 + 0.16 * uCheekPuff), (0.108 + 0.008 * quadMask) * puff);
  float dCheeks = sdEllipsoid(qCheek - cheekCenter, cheekRad);

  // Compact rounded muzzle projection (accurate side profile without pointy snout)
  float sniffY = 0.006 * uSniffBob;
  float chewJaw = 0.015 * clamp(uMouthOpen, 0.0, 1.0);
  float dMuzzle = sdEllipsoid(qh - vec3(0.0, -0.034 + sniffY, 0.112), vec3(0.088, 0.068, 0.088));

  // Paired whisker pads beneath the nose for cute "w" mouth contour
  vec3 qPad = vec3(abs(qh.x), qh.y - sniffY, qh.z);
  float dPads = sdEllipsoid(qPad - vec3(0.033, -0.050 + chewJaw * 0.20, 0.162), vec3(0.042, 0.034, 0.038));

  // Subtle chin (moves gently downward during chewing bites)
  float dChin = sdEllipsoid(qh - vec3(0.0, -0.082 + sniffY * 0.4 - chewJaw, 0.118 + chewJaw * 0.25), vec3(0.058, 0.035, 0.062));

  float dHead = smin(dCranium, dCheeks, 0.054);
  dHead = smin(dHead, dMuzzle, 0.046);
  dHead = smin(dHead, dPads, 0.022);
  dHead = smin(dHead, dChin, 0.028);

  // Recessed orbital eye-socket cradle so glossy eyes sit naturally inside the skull
  vec3 eyeCenterL = vec3(-0.085, 0.025, 0.112);
  vec3 eyeCenterR = vec3(0.085, 0.025, 0.112);
  vec3 qEyeL = qh - eyeCenterL;
  vec3 qEyeR = qh - eyeCenterR;
  float dSockets = min(length(qEyeL), length(qEyeR)) - 0.039;
  dHead = smax(dHead, -dSockets, 0.012);

  // Delicate vertical philtrum groove + cute "w" mouth cleft between whisker pads
  float dPhiltrum = sdCapsule(
    qh,
    vec3(0.0, -0.028 + sniffY, 0.194),
    vec3(0.0, -0.058 + sniffY, 0.193),
    0.0028,
    0.0032
  );
  float dMouthCleft = sdCapsule(
    qh,
    vec3(0.0, -0.060 + sniffY, 0.191),
    vec3(0.0, -0.074 + sniffY - chewJaw * 0.65, 0.166),
    0.0055 + chewJaw * 0.22,
    0.006 + chewJaw * 0.28
  );
  vec3 qMouthCorner = vec3(abs(qh.x), qh.y - sniffY, qh.z);
  float dMouthW = sdCapsule(
    qMouthCorner,
    vec3(0.004, -0.059, 0.190),
    vec3(0.022, -0.052, 0.184),
    0.0028,
    0.0022
  );
  dHead = smax(dHead, -min(dMouthCleft, min(dPhiltrum, dMouthW)), 0.005);

  float dBodyHead = smin(dTorso, dHead, 0.068);

  // Assign fur material (head vs body for subtle collar/crown shading)
  float matId = (dHead < dTorso + 0.015) ? MAT_FUR_HEAD : MAT_FUR_BODY;
  float d = dBodyHead;

  // 3. Ears (distinct rounded cupped 3D hamster ears perched prominently with visible inner pinna)
  float twitch = (qh.x < 0.0) ? uEarTwitchL : uEarTwitchR;
  vec3 earOrigin = vec3(0.125, 0.128 - 0.010 * quadMask, -0.020 - 0.012 * quadMask);
  vec3 qe = vec3(abs(qh.x), qh.y, qh.z) - earOrigin;
  qe.xz = rot2(-0.24) * qe.xz;
  qe.xy = rot2(0.50 - 0.08 * quadMask + twitch) * qe.xy;
  qe.yz = rot2(-0.12 + 0.14 * quadMask + twitch * 0.45) * qe.yz;

  float dEarOuter = sdEllipsoid(qe, vec3(0.049, 0.062, 0.021));
  float dEarHollow = sdEllipsoid(qe - vec3(0.0, 0.001, 0.0145), vec3(0.034, 0.045, 0.015));
  float dEarCup = smax(dEarOuter, -dEarHollow, 0.0065);
  // Subtle inner ear conch fold near base for realistic ear anatomy
  float dTragus = sdEllipsoid(qe - vec3(-0.010, -0.024, 0.007), vec3(0.014, 0.013, 0.010));
  dEarCup = smin(dEarCup, dTragus, 0.005);

  float dAttached = smin(d, dEarCup, 0.009);
  if (dEarCup < d + 0.0025) {
    matId = (qe.z > 0.0005 && length((qe.xy - vec2(0.0, 0.001)) / vec2(0.035, 0.046)) < 0.94)
      ? MAT_EAR_INNER
      : MAT_EAR_OUTER;
  }
  d = dAttached;

  // 4. Four Anatomically Connected Limbs + Articulated Fingered Front Paws & Toed Hind Paws
  vec3 shoulderLEff = rotatePointAround(uShoulderL, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z);
  vec3 shoulderREff = rotatePointAround(uShoulderR, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z);
  vec3 elbowLEff = mix(uElbowL, rotatePointAround(uElbowL, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z), frontArmTorsoW);
  vec3 elbowREff = mix(uElbowR, rotatePointAround(uElbowR, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z), frontArmTorsoW);
  vec3 pawFLEff = mix(uPawFL, rotatePointAround(uPawFL, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z), frontArmTorsoW);
  vec3 pawFREff = mix(uPawFR, rotatePointAround(uPawFR, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z), frontArmTorsoW);

  vec3 wristOff = vec3(0.0, mix(0.012, 0.007, quadMask), mix(-0.006, -0.022, quadMask));
  float upperArmRad = mix(0.056, 0.045, quadMask);
  float elbowRad = mix(0.043, 0.032, quadMask);
  float wristRad = mix(0.032, 0.022, quadMask);

  float dUpperL = sdCapsule(p, shoulderLEff, elbowLEff, upperArmRad, elbowRad);
  float dForeL = sdCapsule(p, elbowLEff, pawFLEff + wristOff, elbowRad, wristRad);
  float dFrontLimbL = smin(dUpperL, dForeL, 0.014);

  float dUpperR = sdCapsule(p, shoulderREff, elbowREff, upperArmRad, elbowRad);
  float dForeR = sdCapsule(p, elbowREff, pawFREff + wristOff, elbowRad, wristRad);
  float dFrontLimbR = smin(dUpperR, dForeR, 0.014);

  float dFrontArms = min(dFrontLimbL, dFrontLimbR);
  d = smin(d, dFrontArms, mix(0.044, 0.026, quadMask));

  float pawInw = clamp(uPawInward, 0.0, 1.0);
  vec3 frontPalmRad = vec3(mix(0.025, 0.021, quadMask), mix(0.017, 0.013, quadMask), mix(0.026, 0.028, quadMask));
  vec3 qpFL = p - pawFLEff;
  vec3 qpFR = p - pawFREff;
  if (pawInw > 0.01) {
    qpFL.xz = rot2(-0.52 * pawInw) * qpFL.xz;
    qpFL.yz = rot2(0.28 * pawInw) * qpFL.yz;
    qpFL.xy = rot2(-0.26 * pawInw) * qpFL.xy;
    qpFR.xz = rot2(0.52 * pawInw) * qpFR.xz;
    qpFR.yz = rot2(0.28 * pawInw) * qpFR.yz;
    qpFR.xy = rot2(0.26 * pawInw) * qpFR.xy;
  }

  float dPalmFL = sdEllipsoid(qpFL, frontPalmRad);
  float dPalmFR = sdEllipsoid(qpFR, frontPalmRad);
  // 4 distinct splayed little fingers + tiny inner thumb nubbin per front paw (evaluate closest paw only)
  float fSpreadOuter = mix(0.016, 0.014, quadMask);
  float fBaseZ = mix(0.012, 0.015, quadMask);
  float fTipZ = mix(0.036, 0.043, quadMask);
  float fTipY = mix(0.002 + 0.005 * pawInw, -0.002, quadMask);
  float fBaseR = mix(0.0068, 0.0060, quadMask);
  float fTipR = mix(0.0052, 0.0046, quadMask);

  bool useLeftF = dPalmFL < dPalmFR;
  vec3 qpF = useLeftF ? qpFL : qpFR;
  float dPalmF = useLeftF ? dPalmFL : dPalmFR;
  float thumbSignF = useLeftF ? 1.0 : -1.0;
  float dFingersFL = dPalmF - 0.022;
  if (dPalmF < 0.042) {
    dFingersFL = min(
      sdSplayedDigits(qpF, fSpreadOuter, fBaseZ, fTipZ, fTipY, fBaseR, fTipR),
      sdCapsule(qpF, vec3(thumbSignF * 0.015, 0.000, 0.006), vec3(thumbSignF * 0.023, 0.002, 0.016), 0.0052, 0.0042)
    );
  }
  float dFrontPaws = smin(dPalmF, dFingersFL, 0.0042);
  if (dFrontPaws < d + 0.004) {
    matId = MAT_PAW;
  }
  d = smin(d, dFrontPaws, 0.012);

  float dHindThighL = sdCapsule(
    p,
    uHipL,
    uPawBL + vec3(0.0, mix(0.018, 0.010, quadMask), mix(-0.014, -0.034, quadMask)),
    mix(0.084, 0.068, quadMask),
    mix(0.042, 0.024, quadMask)
  );
  float dHindThighR = sdCapsule(
    p,
    uHipR,
    uPawBR + vec3(0.0, mix(0.018, 0.010, quadMask), mix(-0.014, -0.034, quadMask)),
    mix(0.084, 0.068, quadMask),
    mix(0.042, 0.024, quadMask)
  );
  float dHindThighs = min(dHindThighL, dHindThighR);
  d = smin(d, dHindThighs, mix(0.050, 0.028, quadMask));

  vec3 hindPalmRad = vec3(mix(0.029, 0.024, quadMask), mix(0.017, 0.013, quadMask), mix(0.033, 0.038, quadMask));
  vec3 qpBL = p - uPawBL;
  vec3 qpBR = p - uPawBR;
  float dPalmBL = sdEllipsoid(qpBL, hindPalmRad);
  float dPalmBR = sdEllipsoid(qpBR, hindPalmRad);
  // 4 distinct little splayed toes on each hind foot (evaluate closest hind paw only)
  float tSpreadOuter = mix(0.020, 0.017, quadMask);
  float tBaseZ = mix(0.020, 0.024, quadMask);
  float tTipZ = mix(0.052, 0.060, quadMask);
  float tBaseR = mix(0.0076, 0.0068, quadMask);
  float tTipR = mix(0.0058, 0.0052, quadMask);

  bool useLeftB = dPalmBL < dPalmBR;
  vec3 qpB = useLeftB ? qpBL : qpBR;
  float dPalmB = useLeftB ? dPalmBL : dPalmBR;
  float dToesBL = (dPalmB < 0.048)
    ? sdSplayedDigits(qpB, tSpreadOuter, tBaseZ, tTipZ, -0.002, tBaseR, tTipR)
    : (dPalmB - 0.024);
  float dHindPaws = smin(dPalmB, dToesBL, 0.0045);
  if (dHindPaws < d + 0.004) {
    matId = MAT_PAW;
  }
  d = smin(d, dHindPaws, 0.012);

  // 5. Plump Fur-Blended Stubby Tail Nubbin on rear rump
  float dTail = sdCapsule(
    p,
    uTailPos + vec3(0.0, 0.0, 0.022),
    uTailPos + uTailDir,
    0.032,
    mix(0.016, 0.024, quadMask)
  );
  if (dTail < d + 0.005) {
    matId = MAT_TAIL;
  }
  d = smin(d, dTail, 0.016);

  // 6. Recessed Realistic Hamster Eyes & Continuous Curved Eyelids
  vec3 eyeRad = vec3(0.0345, 0.0355, 0.0330);
  float dEyeL = sdEllipsoid(qEyeL, eyeRad);
  float dEyeR = sdEllipsoid(qEyeR, eyeRad);
  float dEyes = min(dEyeL, dEyeR);

  // Subtle furred orbital margin behind the eyeball equator; carve eyeball cavity cleanly so fur never covers the eye face
  vec3 qSymEye = vec3(abs(qh.x) - 0.085, qh.y - 0.025, qh.z - 0.112);
  float dFurRim = sdEllipsoid(qSymEye - vec3(0.0, 0.001, -0.010), vec3(0.042, 0.043, 0.031));
  d = smin(d, dFurRim, 0.007);
  d = smax(d, -(dEyes - 0.0010), 0.003);

  // Curved anatomical upper & lower eyelids driven smoothly by uEyeOpen (zero eyeball poke-through when closed!)
  float openAmt = clamp(uEyeOpen, 0.0, 1.08);
  float closeAmt = clamp(1.0 - openAmt, 0.0, 1.0);
  float alertWide = max(0.0, openAmt - 1.0) * 0.065;
  float eyeLat = clamp(qSymEye.x / 0.036, -1.0, 1.0);
  float cornerCurve = 0.0045 * eyeLat * eyeLat;

  float upperY = mix(0.0345 + alertWide, -0.026, smoothstep(0.0, 0.96, closeAmt)) - cornerCurve * (1.0 - 0.55 * closeAmt);
  float lowerTarget = mix(-0.016, -0.010, clamp(uHappyEyes, 0.0, 1.0));
  float lowerY = mix(-0.0345 - alertWide * 0.5, lowerTarget, smoothstep(0.0, 1.0, closeAmt)) + cornerCurve * (1.0 - 0.65 * closeAmt);

  // Shell encompasses front hemisphere of eyeball cleanly while staying flush with furred orbital contour when closed
  float closeSmooth = smoothstep(0.45, 1.0, closeAmt);
  float dLidShell = sdEllipsoid(qSymEye - vec3(0.0, 0.0, 0.0012), vec3(0.0382, 0.0394, mix(0.0372, 0.0350, closeSmooth)));
  float dUpperLid = max(dLidShell, -(qSymEye.y - upperY));
  float dLowerLid = max(dLidShell, qSymEye.y - lowerY);
  float dLids = min(dUpperLid, dLowerLid);

  // Crisp hard-surface eyeball (no SDF melting distortion)
  if (dEyes < d) {
    d = dEyes;
    matId = MAT_EYE;
  }
  // Animated eyelids cover cornea cleanly; solid full-shell overlap when closed guarantees zero black poke-through
  if (dLids < d + 0.0005) {
    d = smin(d, dLids, mix(0.0014, 0.0068, closeSmooth));
    matId = MAT_EYELID;
  }

  // 7. Detailed Sculpted Pink Nose (heart/shield rhinarium, twin alar lobes, dorsal bridge & indented nostrils)
  vec3 qNose = qh - vec3(0.0, -0.017 + sniffY, 0.192);
  vec3 qNoseSym = vec3(abs(qNose.x), qNose.y, qNose.z);
  float dNoseAlar = sdEllipsoid(qNoseSym - vec3(0.0105, 0.0025, -0.002), vec3(0.0155, 0.0125, 0.0145));
  float dNoseTip = sdEllipsoid(qNose - vec3(0.0, -0.0055, 0.002), vec3(0.0125, 0.0110, 0.0140));
  float dNoseBridge = sdCapsule(qNose, vec3(0.0, 0.002, 0.001), vec3(0.0, 0.015, -0.015), 0.011, 0.007);
  float dNose = smin(dNoseAlar, dNoseTip, 0.006);
  dNose = smin(dNose, dNoseBridge, 0.006);
  // Crisp twin comma-angled nostril dimples + delicate central nose crease
  float dNostril = sdCapsule(
    qNoseSym,
    vec3(0.0085, 0.0005, 0.0135),
    vec3(0.0145, 0.0038, 0.0075),
    0.0032,
    0.0024
  );
  float dNoseSplit = sdCapsule(qNose, vec3(0.0, -0.014, 0.012), vec3(0.0, -0.002, 0.014), 0.0020, 0.0016);
  dNose = smax(dNose, -min(dNostril, dNoseSplit), 0.0022);
  if (dNose < d + 0.0012) {
    matId = MAT_NOSE;
  }
  d = smin(d, dNose, 0.0045);

  // 8. Held Sunflower Seed (single continuous 3D object carried from floor -> paws -> mouth -> consumed)
  if (uHeldSeedAmount > 0.01) {
    vec3 seedPosEff = mix(uHeldSeedPos, rotatePointAround(uHeldSeedPos, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z), frontArmTorsoW);
    vec3 qs = p - seedPosEff;
    qs.xz = rot2(uHeldSeedSpin - torsoRot.y * frontArmTorsoW) * qs.xz;
    qs.xy = rot2(uHeldSeedTilt) * qs.xy;
    float bite = clamp(uSeedBite, 0.0, 1.0);
    float lenScale = mix(1.0, 0.24, bite);
    float radScale = mix(1.0, 0.46, bite) * clamp(uHeldSeedAmount, 0.0, 1.0);
    float taper = clamp(1.0 - 0.35 * (qs.x / max(0.025, 0.120 * lenScale)), 0.52, 1.25);
    vec3 seedRad = vec3(0.126 * lenScale, 0.056 * taper * radScale, 0.074 * taper * radScale);
    float dSeed = sdEllipsoid(qs, max(seedRad, vec3(0.005)));
    if (bite > 0.04) {
      float biteEdge = 0.095 * lenScale * (1.0 - 0.32 * bite);
      dSeed = smax(dSeed, qs.x - biteEdge, 0.005);
    }
    if (dSeed < d) {
      d = dSeed;
      matId = MAT_SEED;
    }
  }

  return vec2(d, matId);
}

// Lightweight proxy SDF for soft shadow and outer AO steps (avoids unrolling full digit/face SDF 10+ times)
float mapHamsterShadow(vec3 wp) {
  vec3 p = toHamsterLocal(wp);
  float quadMask = clamp(1.0 - uUpright - uDangle, 0.0, 1.0);
  float torsoScale = clamp(1.0 - uSleepCurl, 0.0, 1.0);
  vec3 torsoRot = uTorsoRot * torsoScale;
  vec2 neckRot = uNeckRot * torsoScale;
  vec3 upperPivot = mix(vec3(0.0, 0.18, -0.04), vec3(0.0, 0.24, 0.0), uUpright);
  float frontArmTorsoW = clamp((uUpright - 0.35) / 0.45, 0.0, 1.0);

  // Inset every shadow proxy ~0.024-0.030 inside mapHamster so face/forehead/cheeks never self-shadow
  float dTorso = sdEllipsoid(p - uRumpPos, uRumpRad * 0.88);
  vec3 chestAnchor = rotatePointAround(uChestPos, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z);
  vec3 pChest = rotateYXZ(p - chestAnchor, torsoRot.y, torsoRot.x, torsoRot.z);
  dTorso = smin(dTorso, sdEllipsoid(pChest, uChestRad * 0.88), 0.095);
  dTorso = smin(dTorso, sdEllipsoid(p - uBellyPos, uBellyRad * 0.88), 0.085);

  vec3 neckBase = chestAnchor + applyRotYXZForward(vec3(0.0, 0.030, 0.014), torsoRot.y, torsoRot.x, torsoRot.z);
  vec3 headTorsoPos = rotatePointAround(uHeadPos, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z);
  vec3 headEffPos = rotatePointAround(headTorsoPos, neckBase, neckRot.y, neckRot.x, 0.0);
  vec3 headTotalRot = vec3(torsoRot.x + neckRot.x + uHeadRot.x, torsoRot.y + neckRot.y + uHeadRot.y, torsoRot.z + uHeadRot.z);
  vec3 qh = rotateYXZ(p - headEffPos, headTotalRot.y, headTotalRot.x, headTotalRot.z);

  float dHead = sdEllipsoid(qh - vec3(0.0, 0.012, -0.024), vec3(0.134, 0.118, 0.136));
  float d = smin(dTorso, dHead, 0.055);

  vec3 qe = vec3(abs(qh.x), qh.y, qh.z) - vec3(0.125, 0.128 - 0.010 * quadMask, -0.020 - 0.012 * quadMask);
  qe.xz = rot2(-0.24) * qe.xz;
  qe.xy = rot2(0.50 - 0.08 * quadMask) * qe.xy;
  d = smin(d, sdEllipsoid(qe, vec3(0.038, 0.048, 0.014)), 0.008);

  vec3 shoulderLEff = rotatePointAround(uShoulderL, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z);
  vec3 shoulderREff = rotatePointAround(uShoulderR, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z);
  vec3 pawFLEff = mix(uPawFL, rotatePointAround(uPawFL, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z), frontArmTorsoW);
  vec3 pawFREff = mix(uPawFR, rotatePointAround(uPawFR, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z), frontArmTorsoW);
  float dArms = min(
    sdCapsule(p, shoulderLEff, pawFLEff, 0.034, 0.020),
    sdCapsule(p, shoulderREff, pawFREff, 0.034, 0.020)
  );
  d = smin(d, dArms, 0.026);

  if (uHeldSeedAmount > 0.01) {
    vec3 seedPosEff = mix(uHeldSeedPos, rotatePointAround(uHeldSeedPos, upperPivot, torsoRot.y, torsoRot.x, torsoRot.z), frontArmTorsoW);
    d = min(d, length(p - seedPosEff) - 0.095 * clamp(uHeldSeedAmount, 0.0, 1.0));
  }
  return d;
}

// --- Prop SDFs (Wooden Arch House, Loose Seed, Red Ball) ---

vec2 mapHouse(vec3 p) {
  // Warm natural wood arch house matching reference (toys / run videos)
  // Base width ~0.92, height ~0.88, depth ~0.68, resting flush at y = 0.00
  vec3 q = p - vec3(0.0, 0.42, 0.0);
  // Outer arch: box bottom + half-cylinder top
  float boxBody = sdRoundBox(q - vec3(0.0, -0.14, 0.0), vec3(0.42, 0.24, 0.30), 0.04);
  vec3 qCyl = q - vec3(0.0, 0.10, 0.0);
  qCyl.yz = qCyl.zy;
  float archTop = sdCylinderY(qCyl, 0.45, 0.31);
  float dOuter = min(boxBody, archTop);

  // Doorway cutout (arch)
  vec3 qDoor = q - vec3(-0.04, -0.16, 0.08);
  float doorBox = sdRoundBox(qDoor - vec3(0.0, -0.10, 0.0), vec3(0.17, 0.16, 0.32), 0.02);
  vec3 qDoorCyl = qDoor - vec3(0.0, 0.06, 0.0);
  qDoorCyl.yz = qDoorCyl.zy;
  float doorTop = sdCylinderY(qDoorCyl, 0.185, 0.32);
  float dDoorCut = min(doorBox, doorTop);

  // Small circular peephole upper-right of arch (exact detail from toys-sq & run_880d71d1!)
  vec3 qHole = q - vec3(0.25, 0.16, 0.28);
  float dPeepHole = length(qHole.xy) - 0.055;
  dPeepHole = max(dPeepHole, abs(qHole.z) - 0.09);

  float dWood = max(dOuter, -min(dDoorCut, dPeepHole));

  // Dark interior backing plate so doorway looks recessed & cozy
  float dBack = sdRoundBox(q - vec3(-0.04, -0.14, -0.08), vec3(0.22, 0.28, 0.12), 0.02);

  if (dBack < dWood) {
    return vec2(dBack, MAT_HOUSE_DARK);
  }
  return vec2(dWood, MAT_HOUSE);
}

vec2 mapLooseSeed(vec3 p) {
  vec3 q = p - vec3(0.0, 0.085, 0.0);
  q.xz = rot2(uSeedRot) * q.xz;
  q.xy = rot2(0.14) * q.xy;
  float taper = clamp(1.0 - 0.35 * (q.x / 0.155), 0.52, 1.25);
  float d = sdEllipsoid(q, vec3(0.165, 0.072 * taper, 0.098 * taper));
  return vec2(d, MAT_SEED);
}

vec2 mapBall(vec3 p) {
  vec3 sq = max(uBallSquash, vec3(0.5));
  vec3 q = (p - vec3(0.0, 0.145, 0.0)) / sq;
  float d = (length(q) - 0.145) * min(sq.x, min(sq.y, sq.z));
  return vec2(d, MAT_BALL);
}

vec3 toDrawerLocal(vec3 wp) {
  vec3 p = wp;
  float sy = clamp(1.0 - uDrawerBounce * 0.42, 0.86, 1.16);
  float sxz = inversesqrt(sy);
  p.y /= sy;
  p.xz /= sxz;
  p.y -= 0.04;
  p.xy = rot2(-uDrawerTilt) * p.xy;
  p.y += 0.04;
  float yaw = -0.44 * uDrawerFacing;
  p.xz = rot2(-yaw) * p.xz;
  return p;
}

vec2 mapDrawerBox(vec3 wp) {
  vec3 p = toDrawerLocal(wp);

  // Outer pastel steel cabinet shell sitting flush on y = 0
  float dOuterBox = sdRoundBox(p - vec3(0.0, 0.195, 0.0), vec3(0.135, 0.178, 0.148), 0.016);

  // Upper bay hollow cavity & subtle lower bezel recess
  float dBayCut = sdRoundBox(p - vec3(0.0, 0.278, 0.052), vec3(0.112, 0.068, 0.132), 0.006);
  float dLowerCut = sdRoundBox(p - vec3(0.0, 0.106, 0.156), vec3(0.114, 0.068, 0.018), 0.004);
  float dBody = max(dOuterBox, -min(dBayCut, dLowerCut));

  float bodyMat = (-dBayCut < 0.022 || -dLowerCut < 0.016) ? MAT_DRAWER_CAVITY : MAT_DRAWER_BODY;

  // Lower drawer front + metallic pull handle
  float dLowFront = sdRoundBox(p - vec3(0.0, 0.106, 0.152), vec3(0.108, 0.062, 0.012), 0.006);
  float dLowHandle = sdRoundBox(p - vec3(0.0, 0.112, 0.168), vec3(0.036, 0.007, 0.006), 0.004);

  // Upper sliding 3D drawer tray + front face + metallic pull handle
  float slideZ = clamp(uDrawerOpen, 0.0, 1.2) * 0.172;
  vec3 pd = p - vec3(0.0, 0.278, slideZ);
  float dTrayOuter = sdRoundBox(pd - vec3(0.0, -0.008, 0.022), vec3(0.105, 0.054, 0.126), 0.005);
  float dTrayHollow = sdRoundBox(pd - vec3(0.0, 0.020, 0.022), vec3(0.089, 0.052, 0.110), 0.004);
  float dTray = max(dTrayOuter, -dTrayHollow);
  float dUpFront = sdRoundBox(pd - vec3(0.0, 0.0, 0.152), vec3(0.108, 0.062, 0.012), 0.006);
  float dUpHandle = sdRoundBox(pd - vec3(0.0, 0.006, 0.168), vec3(0.036, 0.007, 0.006), 0.004);

  float dFronts = min(dTray, min(dLowFront, dUpFront));
  float dHandles = min(dLowHandle, dUpHandle);

  float d = dBody;
  float matId = bodyMat;
  if (dFronts < d) {
    d = dFronts;
    matId = MAT_DRAWER_FRONT;
  }
  if (dHandles < d) {
    d = dHandles;
    matId = MAT_DRAWER_HANDLE;
  }

  // Staggered 3D file folders/papers nestled inside the sliding top drawer
  if (uDrawerOpen > 0.06 && (uDrawerFiles > 0.5 || uDrawerOpen > 0.16)) {
    float pop = uDrawerPaperPop * 0.028;
    vec3 pf1 = pd - vec3(-0.006, 0.022 + pop * 0.6, 0.074);
    pf1.yz = rot2(0.10) * pf1.yz;
    float dP1 = sdRoundBox(pf1, vec3(0.078, 0.044, 0.005), 0.002);

    vec3 pf2 = pd - vec3(0.005, 0.028 + pop, 0.036);
    pf2.yz = rot2(0.05) * pf2.yz;
    float dP2 = sdRoundBox(pf2, vec3(0.072, 0.048, 0.005), 0.002);
    float dTab2 = sdRoundBox(pf2 - vec3(-0.036, 0.050, 0.0), vec3(0.023, 0.009, 0.005), 0.002);

    float dPapers = min(dP1, min(dP2, dTab2));
    if (uDrawerFiles > 1.5) {
      vec3 pf3 = pd - vec3(0.0, 0.023 + pop * 0.35, -0.004);
      pf3.yz = rot2(0.02) * pf3.yz;
      float dP3 = sdRoundBox(pf3, vec3(0.075, 0.044, 0.005), 0.002);
      dPapers = min(dPapers, dP3);
    }
    if (dPapers < d) {
      d = dPapers;
      matId = MAT_DRAWER_PAPER;
    }
  }

  return vec2(d, matId);
}

// --- Normals, AO & Soft Shadows ---

float mapHamsterDist(vec3 wp) {
  vec3 b, h;
  return mapHamster(wp, b, h).x;
}

vec3 calcHamsterNormal(vec3 wp) {
  const vec2 e = vec2(0.0016, -0.0016);
  return normalize(
    e.xyy * mapHamsterDist(wp + e.xyy) +
    e.yyx * mapHamsterDist(wp + e.yyx) +
    e.yxy * mapHamsterDist(wp + e.yxy) +
    e.xxx * mapHamsterDist(wp + e.xxx)
  );
}

vec3 calcHouseNormal(vec3 p) {
  const vec2 e = vec2(0.0025, -0.0025);
  return normalize(
    e.xyy * mapHouse(p + e.xyy).x +
    e.yyx * mapHouse(p + e.yyx).x +
    e.yxy * mapHouse(p + e.yxy).x +
    e.xxx * mapHouse(p + e.xxx).x
  );
}

vec3 calcSeedNormal(vec3 p) {
  const vec2 e = vec2(0.002, -0.002);
  return normalize(
    e.xyy * mapLooseSeed(p + e.xyy).x +
    e.yyx * mapLooseSeed(p + e.yyx).x +
    e.yxy * mapLooseSeed(p + e.yxy).x +
    e.xxx * mapLooseSeed(p + e.xxx).x
  );
}

vec3 calcDrawerNormal(vec3 p) {
  const vec2 e = vec2(0.0018, -0.0018);
  return normalize(
    e.xyy * mapDrawerBox(p + e.xyy).x +
    e.yyx * mapDrawerBox(p + e.yyx).x +
    e.yxy * mapDrawerBox(p + e.yxy).x +
    e.xxx * mapDrawerBox(p + e.xxx).x
  );
}

float calcDrawerAO(vec3 p, vec3 n) {
  float occ = 0.0;
  float dd0 = mapDrawerBox(p + n * 0.012).x;
  occ += max(0.0, 0.012 - dd0);
  float dd1 = mapDrawerBox(p + n * 0.032).x;
  occ += max(0.0, 0.032 - dd1) * 0.65;
  float dd2 = mapDrawerBox(p + n * 0.065).x;
  occ += max(0.0, 0.065 - dd2) * 0.35;
  return clamp(1.0 - 5.2 * occ, 0.28, 1.0);
}

float calcHamsterAO(vec3 wp, vec3 n) {
  vec3 b, h;
  float occ = 0.0;
  // Close steps use full SDF for crisp nostril/finger/lid/chin/armpit AO; outer step uses inset light proxy
  float dd0 = mapHamster(wp + n * 0.014, b, h).x;
  occ += max(0.0, 0.014 - dd0);
  float dd1 = mapHamster(wp + n * 0.036, b, h).x;
  occ += max(0.0, 0.036 - dd1) * 0.72;
  float dd2 = mapHamsterShadow(wp + n * 0.072) + 0.024;
  occ += max(0.0, 0.072 - dd2) * 0.45;
  return clamp(1.0 - 3.15 * occ, 0.24, 1.0);
}

float calcHamsterShadow(vec3 ro, vec3 rd) {
  float res = 1.0;
  float t = 0.034;
  for (int i = 0; i < 8; i++) {
    float dd = mapHamsterShadow(ro + rd * t);
    res = min(res, 6.2 * dd / t);
    t += clamp(dd, 0.026, 0.16);
    if (res < 0.05 || t > 1.2) break;
  }
  return clamp(res, 0.30, 1.0);
}

// --- Coherent Procedural Fur & Material Shading ---

// Smooth continuous head-vs-body blend factor covers full cranium crown, temples, and cheek pouches cleanly
float computeHeadBlend(vec3 headP) {
  float headDist = length((headP - vec3(0.0, 0.014, 0.006)) / vec3(0.255, 0.220, 0.235));
  float domeMask = 1.0 - smoothstep(0.78, 1.08, headDist);
  float collarMask = smoothstep(-0.165, -0.075, headP.y);
  return domeMask * collarMask;
}

// Object-local fine directional fur flow coordinates (silky anisotropic hair wisps, zero camo spots or pixel grain)
vec3 computeFurFlowCoord(vec3 bodyP, vec3 headP, float headBlend) {
  vec3 flowHead = vec3(
    headP.x * 132.0,
    headP.y * 84.0,
    headP.z * 38.0
  );

  vec3 flowBodyQuad = vec3(bodyP.x * 132.0, bodyP.y * 124.0, bodyP.z * 30.0);
  vec3 flowBodyUp = vec3(bodyP.x * 134.0, bodyP.y * 32.0, bodyP.z * 128.0);
  vec3 flowBody = mix(flowBodyQuad, flowBodyUp, clamp(uUpright, 0.0, 1.0));

  return mix(flowBody, flowHead, headBlend);
}

vec3 getHamsterFurColor(vec3 bodyP, vec3 headP, float headBlend, out float outStrand) {
  // Natural Syrian hamster coat palette matching reference videos: soft muted honey-caramel dorsal coat & warm oatmeal-ivory belly
  vec3 deepUndercoat = vec3(0.50, 0.27, 0.125);
  vec3 goldenDeep = vec3(0.65, 0.39, 0.200);
  vec3 goldenRich = vec3(0.77, 0.49, 0.275);
  vec3 goldenWarm = vec3(0.85, 0.59, 0.365);
  vec3 crownDark = vec3(0.45, 0.22, 0.095);
  vec3 creamFur = vec3(0.96, 0.92, 0.88);
  vec3 creamMid = vec3(0.90, 0.84, 0.785);
  vec3 creamShadow = vec3(0.81, 0.725, 0.655);

  vec3 flowCoord = computeFurFlowCoord(bodyP, headP, headBlend);

  // Fine silky directional hair texture (natural strand variation without blotches)
  float tuftCluster = noise3(flowCoord * 0.55);
  float rawHair = noise3(flowCoord * 1.00 + vec3(2.3, 5.1, 1.7));
  float fineVelvet = noise3(flowCoord * 1.48 + vec3(7.4, 3.8, 9.1));
  float hairStrands = (rawHair - 0.5) * 0.036 + (fineVelvet - 0.5) * 0.022 + (tuftCluster - 0.5) * 0.014;
  float furStrand = hairStrands;
  outStrand = hairStrands;

  float undercoat = 0.35 * tuftCluster + 0.65 * rawHair;

  // --- Head Markings (soft feathered transitions across forehead, cheeks, eye-bridge & creamy whisker pads) ---
  float cheekCurveY = -0.024 - 0.052 * smoothstep(0.02, 0.18, abs(headP.x)) + 0.020 * smoothstep(0.04, 0.16, headP.z);
  // Wide 0.128 transition band + fine hair-strand interleaving prevents harsh orange helmet masks
  float headLow = 1.0 - smoothstep(cheekCurveY - 0.072, cheekCurveY + 0.056, headP.y + furStrand * 0.26);
  float muzzleMask = 1.0 - smoothstep(0.032, 0.118, length((headP - vec3(0.0, -0.044, 0.148)) * vec3(1.05, 1.24, 0.90)));
  // Soft cream-buff feathering smoothly up the nose bridge between eyes (matches pet-sq / toys-sq / seeds-sq)
  float bridgeFeather = (1.0 - smoothstep(0.008, 0.052, abs(headP.x))) * (1.0 - smoothstep(-0.020, 0.055, headP.y)) * smoothstep(0.075, 0.155, headP.z) * 0.62;
  float cheekLowerCream = headLow * smoothstep(-0.095, 0.065, headP.z);
  float throatCream = (1.0 - smoothstep(-0.20, -0.055, headP.y)) * smoothstep(-0.06, 0.08, headP.z) * (1.0 - smoothstep(0.065, 0.175, abs(headP.x)));
  float headCream = clamp(max(max(max(muzzleMask, cheekLowerCream), throatCream), bridgeFeather) + furStrand * 0.14, 0.0, 1.0);

  // Clean smooth upper cheek warmth (preserves cheekStripe symbol without muddy cheek smudging)
  float cheekStripe = 0.0;

  // Gentle warm-brown orbital depth around eyes + soft natural cheek pouch blush
  vec3 qOrb = vec3(abs(headP.x) - 0.085, headP.y - 0.025, headP.z - 0.112);
  float orbitalShade = (1.0 - smoothstep(0.036, 0.062, length(qOrb))) * smoothstep(0.000, 0.030, qOrb.z);
  vec3 qBlush = vec3(abs(headP.x), headP.y, headP.z) - vec3(0.104, -0.044, 0.078);
  float cheekBlush = exp(-dot(qBlush, qBlush) * 125.0) * (0.30 + 0.30 * clamp(uHappyEyes, 0.0, 1.0));

  // Subtle whisker pad texture + gentle pink lower lip under "w" mouth
  vec3 qFol = vec3(abs(headP.x), headP.y, headP.z);
  float padArea = 1.0 - smoothstep(0.014, 0.042, length(qFol - vec3(0.034, -0.050, 0.172)));
  float whiskerDots = smoothstep(0.78, 0.92, sin(qFol.x * 210.0) * cos(qFol.y * 210.0)) * padArea;
  float lowerLipMask = exp(-dot((headP - vec3(0.0, -0.068 + 0.006 * uSniffBob, 0.178)) * vec3(2.2, 3.8, 2.4), (headP - vec3(0.0, -0.068 + 0.006 * uSniffBob, 0.178)) * vec3(2.2, 3.8, 2.4)) * 120.0);

  // Soft toasted-chestnut forehead diamond & temple warmth feathering gently into honey-tan brow
  float crownBlaze = (1.0 - smoothstep(0.012, 0.108, abs(headP.x))) * smoothstep(0.004, 0.115, headP.y) * (1.0 - smoothstep(0.01, 0.175, headP.z));
  float crownTopRich = smoothstep(0.03, 0.140, headP.y);
  float templeShade = (1.0 - smoothstep(0.035, 0.105, length(vec3(abs(headP.x) - 0.125, headP.y - 0.110, headP.z + 0.025)))) * 0.28;

  // --- Body Markings (soft honey-caramel flanks wrapping gently into warm oatmeal-ivory chest & belly) ---
  // Outer shoulders keep soft tawny-tan wrapping smoothly without tight elbow patches
  float frontArmW = clamp((uUpright - 0.35) / 0.45, 0.0, 1.0);
  float armSleeveWarm = smoothstep(0.075, 0.185, abs(bodyP.x)) * smoothstep(0.18, 0.38, bodyP.y) * (1.0 - smoothstep(0.10, 0.24, bodyP.z)) * frontArmW;

  // Wide feathered quadruped ventral cream underside (smoothstep width 0.124) + inner thigh curve
  float quadLineY = 0.095 - (bodyP.x * bodyP.x) * 1.05 - max(0.0, -bodyP.z - 0.12) * 0.16 + smoothstep(0.10, 0.28, bodyP.z) * 0.055;
  float torsoCreamQuad = 1.0 - smoothstep(quadLineY - 0.062, quadLineY + 0.062, bodyP.y + furStrand * 0.25);

  // Wide feathered upright belly & chest apron (smoothstep width 0.173)
  vec3 relBellyUp = bodyP - mix(uMidPos, uBellyPos, 0.5);
  float flankWrapUp = (bodyP.x * bodyP.x) * 2.35;
  float ventralUp = relBellyUp.z - flankWrapUp;
  float upNapeCap = 1.0 - smoothstep(0.42, 0.54, bodyP.y) * (1.0 - smoothstep(0.00, 0.12, bodyP.z));
  float torsoCreamUp = smoothstep(-0.105, 0.068, ventralUp + furStrand * 0.25) * upNapeCap;

  float torsoCream = mix(torsoCreamQuad, torsoCreamUp, clamp(uUpright, 0.0, 1.0));
  torsoCream = clamp(torsoCream * (1.0 - armSleeveWarm * 0.48), 0.0, 1.0);

  // Subtle dorsal coat depth & gentle belly outer warmth (prevents flat white belly)
  float backStripe = (1.0 - smoothstep(0.015, 0.115, abs(bodyP.x))) * smoothstep(0.15, 0.36, bodyP.y) * smoothstep(-0.44, 0.14, bodyP.z) * (1.0 - 0.58 * uUpright);
  float shoulderSaddle = smoothstep(0.24, 0.42, bodyP.y) * (1.0 - smoothstep(0.02, 0.16, abs(bodyP.x)));

  // Seamless continuous blend between head & body coat markings
  float creamBlend = mix(torsoCream, headCream, headBlend);

  // Build cohesive natural toasted honey-tan dorsal fur (warm, soft, natural)
  vec3 goldColor = mix(goldenDeep, goldenRich, clamp(0.42 + undercoat * 0.42 - shoulderSaddle * 0.14, 0.0, 1.0));
  goldColor = mix(goldColor, goldenWarm, smoothstep(0.40, 0.85, rawHair) * 0.22);
  goldColor = mix(goldColor, deepUndercoat, crownTopRich * 0.32 * headBlend);
  goldColor = mix(goldColor, crownDark, crownBlaze * 0.44 * headBlend);
  goldColor = mix(goldColor, crownDark, templeShade * 0.26 * headBlend);
  goldColor = mix(goldColor, crownDark, backStripe * 0.26 * (1.0 - headBlend));
  goldColor = mix(goldColor, deepUndercoat, orbitalShade * 0.24 * headBlend);
  goldColor += furStrand * vec3(0.20, 0.13, 0.075);

  // Build cohesive warm oatmeal-cream chest/belly & ivory muzzle with soft outer flank/lower-belly fawn depth
  float outerBellyFade = clamp((abs(bodyP.x) / 0.24) * 0.45 + (1.0 - smoothstep(0.02, 0.22, bodyP.y)) * 0.38 * clamp(uUpright, 0.0, 1.0), 0.0, 1.0) * (1.0 - headBlend * 0.55);
  vec3 creamBase = mix(creamMid, creamShadow, outerBellyFade * 0.65 + (1.0 - tuftCluster) * 0.18);
  vec3 creamColor = mix(creamBase, creamFur, clamp(0.35 + rawHair * 0.42 - outerBellyFade * 0.30, 0.0, 1.0));
  creamColor += furStrand * vec3(0.11, 0.095, 0.082);
  creamColor = mix(creamColor, vec3(0.98, 0.80, 0.75), cheekBlush * 0.30 * headBlend);
  creamColor = mix(creamColor, vec3(0.93, 0.64, 0.63), lowerLipMask * 0.48 * headBlend);
  creamColor = mix(creamColor, vec3(0.78, 0.65, 0.56), whiskerDots * 0.05 * headBlend);

  // Natural feathered fawn-buff intermediate fur blend where golden-tan coat tapers into creamy undercoat
  float transitionMid = creamBlend * (1.0 - creamBlend) * 4.0;
  vec3 transitionTint = mix(goldenWarm, creamMid, 0.52);
  vec3 furOut = mix(goldColor, creamColor, creamBlend);
  furOut = mix(furOut, transitionTint, transitionMid * 0.18);
  return furOut;
}

vec3 shadeHamster(vec3 wp, vec3 rd, vec3 bodyP, vec3 headP, float matId) {
  vec3 n = calcHamsterNormal(wp);
  float headBlend = computeHeadBlend(headP);
  float furStrandVal = 0.0;

  float detailNoise = 0.5;
  if (matId == MAT_FUR_BODY || matId == MAT_FUR_HEAD || matId == MAT_TAIL || matId == MAT_EYELID) {
    // Subtle velvety anisotropic hair-strand micro-normals aligned cleanly to silky hair flow
    vec3 nCoord = computeFurFlowCoord(bodyP, headP, headBlend);
    float nCenter = noise3(nCoord);
    float nA = noise3(nCoord + vec3(0.35, 0.0, 0.0)) - nCenter;
    float nB = noise3(nCoord + vec3(0.0, 0.35, 0.18)) - nCenter;
    float furBumpScale = (matId == MAT_EYELID) ? 0.025 : 0.048;
    n = normalize(n + vec3(nA, nB, -nA * 0.5) * furBumpScale * 2.2);
    detailNoise = nCenter;
  } else if (matId == MAT_NOSE) {
    detailNoise = noise3(headP * 220.0);
    float nb = detailNoise - 0.5;
    n = normalize(n + vec3(nb, -nb * 0.7, nb * 0.5) * 0.07);
  } else if (matId == MAT_PAW || matId == MAT_EAR_INNER || matId == MAT_EAR_OUTER) {
    vec3 grainCoord = (matId == MAT_PAW) ? (bodyP * 115.0) : (headP * 110.0);
    detailNoise = noise3(grainCoord);
    float sg = detailNoise - 0.5;
    n = normalize(n + vec3(sg, -sg * 0.6, sg * 0.5) * 0.055);
  }

  vec3 keyDir = normalize(vec3(-0.44, 0.79, 0.43));
  vec3 fillDir = normalize(vec3(0.66, 0.34, 0.54));
  vec3 rimDir = normalize(vec3(0.15, 0.55, -0.82));

  float ndlFill = max(dot(n, fillDir), 0.0);
  float hemi = 0.5 + 0.5 * n.y;
  float ao = calcHamsterAO(wp, n);
  float shadow = (uQuality >= 1) ? calcHamsterShadow(wp + n * 0.008, keyDir) : 1.0;

  vec3 albedo = vec3(0.8);
  float gloss = 0.0;
  float rimStrength = 0.28;
  float earSubsurface = 0.0;

  vec3 baseFurColor = vec3(0.8);
  bool isFurMat = (matId == MAT_FUR_BODY || matId == MAT_FUR_HEAD || matId == MAT_EYELID || matId == MAT_TAIL);
  if (isFurMat) {
    baseFurColor = getHamsterFurColor(bodyP, headP, headBlend, furStrandVal);
  }

  if (matId == MAT_FUR_BODY || matId == MAT_FUR_HEAD) {
    albedo = baseFurColor;
    // Soft rosy-warm shading inside philtrum & "w" mouth groove
    vec3 qMouthCleft = headP - vec3(0.0, -0.056 + 0.006 * uSniffBob, 0.188);
    float mouthGroove = exp(-dot(qMouthCleft * vec3(2.8, 1.8, 2.2), qMouthCleft * vec3(2.8, 1.8, 2.2)) * 180.0);
    albedo = mix(albedo, vec3(0.76, 0.54, 0.51), mouthGroove * 0.48 * headBlend);
    rimStrength = 0.26 * (1.0 - 0.38 * max(n.y, 0.0));
  } else if (matId == MAT_EYELID) {
    // Seamless furry eyelid matching face fur, with crisp curved dark-espresso lash line cleanly on the seam
    vec3 qSymEye = vec3(abs(headP.x) - 0.085, headP.y - 0.025, headP.z - 0.112);
    float ex = clamp(qSymEye.x / 0.032, -1.0, 1.0);
    float happyBlend = clamp(uHappyEyes * 1.55, 0.0, 1.0);
    // Sleep crescent curves gently down (-0.0155 -> -0.010); happy squint arches warmly up (+0.0015 -> -0.0135)
    float arcSleep = -0.0155 + 0.0055 * (ex * ex);
    float arcHappy = 0.0015 - 0.0150 * (ex * ex);
    float curveY = mix(arcSleep, arcHappy, happyBlend);
    float lashDist = abs(qSymEye.y - curveY);
    float lashThickness = 0.0034 * (1.0 - 0.20 * ex * ex);
    float closeAmtSh = clamp(1.0 - uEyeOpen, 0.0, 1.0);
    float lashMask = (1.0 - smoothstep(lashThickness, lashThickness + 0.0032, lashDist))
      * (1.0 - smoothstep(0.76, 1.00, abs(ex)))
      * smoothstep(0.45, 0.82, closeAmtSh)
      * smoothstep(0.002, 0.016, qSymEye.z);
    vec3 lidBase = mix(baseFurColor, baseFurColor * vec3(0.98, 0.94, 0.91), 0.12);
    albedo = mix(lidBase, vec3(0.14, 0.07, 0.04), lashMask * 0.94);
    rimStrength = 0.22;
  } else if (matId == MAT_EAR_OUTER) {
    float earRimEdge = smoothstep(0.18, 0.68, 1.0 - abs(dot(n, -rd)));
    albedo = mix(vec3(0.24, 0.13, 0.088), vec3(0.41, 0.23, 0.155), detailNoise * 0.55 + earRimEdge * 0.45);
    rimStrength = 0.28;
    earSubsurface = 0.22;
  } else if (matId == MAT_EAR_INNER) {
    float earConchAO = smoothstep(0.36, 0.92, ao);
    float earSkinNoise = (detailNoise - 0.5) * 0.05;
    float edgeSoft = smoothstep(0.05, 0.35, dot(n, -rd));
    vec3 conchCol = mix(vec3(0.56, 0.28, 0.27), vec3(0.90, 0.61, 0.58), earConchAO) + earSkinNoise;
    albedo = mix(vec3(0.32, 0.17, 0.12), conchCol, edgeSoft);
    gloss = 0.05;
    rimStrength = 0.18;
    earSubsurface = 0.36;
  } else if (matId == MAT_PAW) {
    // Rich warm rosy hamster hand/foot skin with soft coral toe creases, fur wrist-cuff blend & pearl nail tips
    float skinGrain = (detailNoise - 0.5) * 0.04;
    float knuckleCrease = 1.0 - smoothstep(0.48, 0.88, ao);
    float dNBL = length(bodyP - uPawBL);
    float dNBR = length(bodyP - uPawBR);
    float dNFL = length(bodyP - uPawFL);
    float dNFR = length(bodyP - uPawFR);
    float nearPawZ = (dNBL <= dNBR && dNBL <= dNFL && dNBL <= dNFR) ? uPawBL.z
      : ((dNBR <= dNFL && dNBR <= dNFR) ? uPawBR.z
      : ((dNFL <= dNFR) ? uPawFL.z : uPawFR.z));
    float pawDistFwd = bodyP.z - nearPawZ;
    // Blend fur cuff only along the rear wrist/ankle junction, keeping palm & splayed digits rosy pink
    float cuffBlend = smoothstep(-0.020, -0.002, pawDistFwd);
    float nailTip = smoothstep(0.032, 0.047, pawDistFwd) * (1.0 - smoothstep(0.005, 0.025, abs(n.y))) * step(-0.2, n.y);
    vec3 pawPink = mix(vec3(0.96, 0.72, 0.69), vec3(0.75, 0.42, 0.43), knuckleCrease * 0.78) + skinGrain;
    pawPink = mix(pawPink, vec3(0.97, 0.92, 0.88), nailTip * 0.45);
    albedo = mix(vec3(0.96, 0.91, 0.86), pawPink, cuffBlend);
    gloss = 0.14;
    rimStrength = 0.18;
  } else if (matId == MAT_TAIL) {
    // Seamless blend from rump fur at tail base into soft warm peach-tan tail tip
    vec3 tailDirNorm = normalize(uTailDir + vec3(0.0, 0.0, -0.001));
    float tailT = smoothstep(0.012, 0.058, dot(bodyP - uTailPos, tailDirNorm));
    float tailGrain = (detailNoise - 0.5) * 0.05;
    vec3 tailTipCol = vec3(0.88, 0.64, 0.56) + tailGrain;
    albedo = mix(baseFurColor, tailTipCol, tailT * 0.82);
    gloss = 0.02 * tailT;
    rimStrength = 0.18;
  } else if (matId == MAT_NOSE) {
    // Soft warm rose-petal rhinarium with subtle terracotta-rose nostril clefts & gentle top fur bridge
    float sniffYN = 0.006 * uSniffBob;
    vec3 qN = headP - vec3(0.0, -0.017 + sniffYN, 0.192);
    float nostrilShadow = 1.0 - smoothstep(0.44, 0.84, ao);
    float topBridgeFade = smoothstep(0.005, 0.016, qN.y);
    float rhinariumBump = (detailNoise - 0.5) * 0.04;
    vec3 nosePink = mix(vec3(0.95, 0.60, 0.61), vec3(0.67, 0.28, 0.31), nostrilShadow * 0.82) + rhinariumBump;
    albedo = mix(nosePink, vec3(0.95, 0.79, 0.75), topBridgeFade * 0.56);
    gloss = mix(0.48, 0.08, topBridgeFade);
    rimStrength = 0.22;
  } else if (matId == MAT_EYE) {
    albedo = vec3(0.010, 0.008, 0.009);
    gloss = 1.0;
    rimStrength = 0.0;
  } else if (matId == MAT_SEED) {
    float torsoScaleS = clamp(1.0 - uSleepCurl, 0.0, 1.0);
    vec3 torsoRotS = uTorsoRot * torsoScaleS;
    vec3 upperPivotS = mix(vec3(0.0, 0.18, -0.04), vec3(0.0, 0.24, 0.0), uUpright);
    float frontArmTorsoWS = clamp((uUpright - 0.35) / 0.45, 0.0, 1.0);
    vec3 seedPosEff = mix(uHeldSeedPos, rotatePointAround(uHeldSeedPos, upperPivotS, torsoRotS.y, torsoRotS.x, torsoRotS.z), frontArmTorsoWS);
    vec3 qs = bodyP - seedPosEff;
    qs.xz = rot2(uHeldSeedSpin - torsoRotS.y * frontArmTorsoWS) * qs.xz;
    qs.xy = rot2(uHeldSeedTilt) * qs.xy;
    float stripe = sin(atan(qs.y, qs.z) * 5.0 + qs.x * 16.0);
    float sMask = smoothstep(-0.18, 0.18, stripe);
    albedo = mix(vec3(0.16, 0.15, 0.17), vec3(0.93, 0.91, 0.87), sMask);
    gloss = 0.20;
    rimStrength = 0.12;
  }

  // Soft wrap diffuse + warm fur subsurface-scatter AO (keeps cream & transition shadows bright warm peach-cream, never dirty grey)
  float wrapKey = clamp((dot(n, keyDir) + 0.36) / 1.36, 0.0, 1.0);
  float bounceFloor = max(-n.y, 0.0) * (1.0 - 0.65 * uDangle) * 0.14;
  float furAO = mix(0.62, 1.0, smoothstep(0.24, 0.96, ao));
  vec3 aoTint = isFurMat
    ? (mix(vec3(0.92, 0.72, 0.60), vec3(1.0), furAO) * mix(0.76, 1.0, furAO))
    : (mix(vec3(0.84, 0.69, 0.60), vec3(1.0), ao) * ao);
  float shadowTerm = isFurMat ? (0.48 * shadow + 0.52) : (0.64 * shadow + 0.36);

  vec3 lighting =
    vec3(1.04, 0.97, 0.89) * wrapKey * shadowTerm * 0.68 +
    vec3(0.92, 0.91, 0.93) * ndlFill * 0.20 +
    mix(vec3(0.76, 0.64, 0.56), vec3(1.00, 0.96, 0.91), hemi) * 0.34 +
    vec3(0.99, 0.90, 0.82) * bounceFloor;

  vec3 color = albedo * lighting * aoTint;

  // Velvet Fresnel fur sheen occluded cleanly inside recessed crevices
  float fresnel = pow(clamp(1.0 - max(dot(n, -rd), 0.0), 0.0, 1.0), 2.8);
  float backRim = max(dot(n, rimDir), 0.0);
  float guardRim = 1.0 + furStrandVal * 0.55;
  float fresnelOcc = smoothstep(0.46, 0.86, ao);
  color += albedo * fresnel * rimStrength * (0.55 + 0.45 * backRim) * (isFurMat ? furAO : ao) * fresnelOcc * guardRim;
  if (earSubsurface > 0.01) {
    float backlit = pow(max(dot(-rd, keyDir) * 0.5 + 0.5, 0.0), 2.0) * (0.35 + 0.65 * fresnel);
    color += vec3(0.92, 0.38, 0.34) * earSubsurface * backlit * 0.30;
  }

  // Glossy specular for eyes & subtle nose highlight
  if (gloss > 0.01) {
    vec3 hKey = normalize(keyDir - rd);
    if (matId == MAT_EYE) {
      float torsoScaleE = clamp(1.0 - uSleepCurl, 0.0, 1.0);
      vec3 gazeShift = applyRotYXZForward(
        vec3(uEyeGaze.x * 0.18, uEyeGaze.y * 0.18, 0.0),
        uHeadRot.y + (uNeckRot.y + uTorsoRot.y) * torsoScaleE,
        uHeadRot.x + (uNeckRot.x + uTorsoRot.x) * torsoScaleE,
        uHeadRot.z + uTorsoRot.z * torsoScaleE
      );
      gazeShift.yz = rot2(uPetPitch) * gazeShift.yz;
      gazeShift.xy = rot2(uPetTilt) * gazeShift.xy;
      gazeShift.xz = rot2(uPetYaw) * gazeShift.xz;
      vec3 nEye = normalize(n + gazeShift);

      vec3 eyeCenterLocal = vec3((headP.x < 0.0) ? -0.085 : 0.085, 0.025, 0.112);
      vec3 eyeUnit = normalize((headP - eyeCenterLocal) / vec3(0.0345, 0.0355, 0.0330));
      float sideSign = (headP.x < 0.0) ? -1.0 : 1.0;
      vec3 opticalAxis = normalize(vec3(sideSign * 0.22 + uEyeGaze.x, uEyeGaze.y + 0.02, 0.96));
      float irisMix = 1.0 - smoothstep(0.60, 0.92, dot(eyeUnit, opticalAxis));
      vec3 eyeBase = mix(vec3(0.007, 0.006, 0.007), vec3(0.042, 0.024, 0.015), irisMix);

      // Moist dielectric corneal reflection + crisp sparkling catchlight visible at both closeup and 165px desktop scale
      vec3 reflDir = reflect(rd, nEye);
      float corneaFresnel = 0.036 + 0.30 * pow(clamp(1.0 - max(dot(nEye, -rd), 0.0), 0.0, 1.0), 4.0);
      float skyRefl = smoothstep(-0.08, 0.68, reflDir.y) * (0.55 + 0.45 * smoothstep(-0.35, 0.35, reflDir.x));
      float catchDisc = smoothstep(0.955, 0.988, dot(reflDir, normalize(vec3(-0.46, 0.74, 0.49))));
      float catchPrimary = pow(max(dot(reflDir, keyDir), 0.0), 115.0);
      float catchSecondary = smoothstep(0.94, 0.985, dot(reflDir, normalize(vec3(0.56, -0.18, 0.80)))) * 0.25
        + pow(max(dot(reflDir, fillDir), 0.0), 72.0);

      float lidOcclusion = smoothstep(0.24, 0.68, ao);
      vec3 envBounce = vec3(0.82, 0.88, 0.96) * skyRefl * corneaFresnel * 0.58 * ao;
      vec3 catchLights =
        (vec3(1.00, 0.99, 0.96) * (catchPrimary * 0.80 + catchDisc * 0.92) +
         vec3(0.86, 0.91, 0.99) * (catchSecondary * 0.22)) * lidOcclusion;

      color = eyeBase * (0.45 + 0.55 * ao) + envBounce + catchLights;
    } else {
      float spec = pow(max(dot(n, hKey), 0.0), 28.0);
      color += vec3(1.0, 0.94, 0.92) * spec * gloss * 0.38;
    }
  }

  return color;
}

// --- Ray Setup Helper ---

void buildEntityRay(
  vec2 screenAnchor,
  float scalePx,
  float boundRadius,
  out vec3 ro,
  out vec3 rd,
  out bool hitBound,
  out vec2 tRange
) {
  vec2 pixelPos = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  // Bounding sphere is centered at target (0, 0.34, 0), so shift 2D screen reject center up by 0.34 * scalePx
  vec2 centerPx = screenAnchor - vec2(0.0, 0.34 * scalePx);
  vec2 deltaCenter = pixelPos - centerPx;
  float maxScreenRad = scalePx * boundRadius * 1.25;
  if (dot(deltaCenter, deltaCenter) > maxScreenRad * maxScreenRad) {
    ro = vec3(0.0);
    rd = vec3(0.0, 0.0, 1.0);
    hitBound = false;
    tRange = vec2(0.0);
    return;
  }

  vec2 deltaPx = pixelPos - screenAnchor;
  // Local coordinates in world units where anchor sits at (0,0,0) on ground plane
  vec2 localXY = vec2(deltaPx.x, -deltaPx.y) / max(scalePx, 1.0);

  // Subtle macro-perspective camera (18-deg telephoto look) pitched slightly downward ~12 deg
  float camPitch = -0.20;
  float camDist = 6.5;
  vec3 target = vec3(0.0, 0.34, 0.0);
  vec3 camFwd = normalize(vec3(0.0, sin(camPitch), -cos(camPitch)));
  vec3 camRight = vec3(1.0, 0.0, 0.0);
  vec3 camUp = cross(camRight, camFwd);

  // Ray origin tracks localXY cleanly with subtle perspective divergence
  vec3 camCenter = target - camFwd * camDist;
  vec3 planePos = target + camRight * localXY.x + camUp * (localXY.y - 0.34);
  ro = camCenter + (planePos - target) * 0.72;
  rd = normalize(planePos - ro);

  // Exact ray-sphere bounding test around entity center (0, 0.34, 0)
  vec3 oc = ro - target;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - boundRadius * boundRadius;
  float disc = b * b - c;
  hitBound = disc > 0.0;
  if (hitBound) {
    float s = sqrt(disc);
    tRange = vec2(max(0.0, -b - s), max(0.0, -b + s));
  } else {
    tRange = vec2(0.0);
  }
}

void buildOrbitRay(out vec3 ro, out vec3 rd) {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / min(uResolution.x, uResolution.y);
  vec3 target = vec3(0.0, 0.34, 0.0);
  float cy = cos(uCamYaw);
  float sy = sin(uCamYaw);
  float cp = cos(uCamPitch);
  float sp = sin(uCamPitch);
  ro = target + uCamDist * vec3(sy * cp, sp, cy * cp);
  vec3 fwd = normalize(target - ro);
  vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, fwd);
  rd = normalize(fwd * 2.1 + right * uv.x + up * uv.y);
}

// --- Raymarch Entity Passes ---

vec4 blendOver(vec4 fg, vec4 bg) {
  // Standard straight-alpha over compositing
  float outA = fg.a + bg.a * (1.0 - fg.a);
  if (outA < 1e-4) return vec4(0.0);
  vec3 outRGB = (fg.rgb * fg.a + bg.rgb * bg.a * (1.0 - fg.a)) / outA;
  return vec4(outRGB, outA);
}

vec4 renderHamsterPixel() {
  if (uVisible < 0.5) return vec4(0.0);

  vec3 ro, rd;
  bool hitBound = true;
  vec2 tRange = vec2(0.5, 12.0);
  if (uOrbitMode > 0.5) {
    buildOrbitRay(ro, rd);
  } else {
    buildEntityRay(uPetScreenPos, uPetScalePx, 0.90, ro, rd, hitBound, tRange);
    if (!hitBound) return vec4(0.0);
  }

  // Soft ground shadow beneath hamster
  float groundAlpha = 0.0;
  if (rd.y < -0.01) {
    float tg = -ro.y / rd.y;
    if (tg > 0.0) {
      vec3 gp = ro + rd * tg;
      vec3 localGp = gp;
      localGp.xz = rot2(-uPetYaw) * localGp.xz;
      float shadowScale = mix(1.0, 0.72, uDangle);
      float gd = length(localGp.xz / vec2(0.32 * shadowScale, mix(0.46, 0.32, uUpright) * shadowScale));
      groundAlpha = exp(-gd * gd * 2.2) * mix(0.28, 0.12, uDangle);
    }
  }

  int maxSteps = (uQuality == 2) ? 72 : ((uQuality == 1) ? 56 : 42);
  float t = (uOrbitMode > 0.5) ? 0.5 : max(4.7, tRange.x);
  float maxT = (uOrbitMode > 0.5) ? 12.0 : min(8.7, tRange.y);
  bool hit = false;
  vec3 hitBodyP = vec3(0.0);
  vec3 hitHeadP = vec3(0.0);
  float hitMat = MAT_FUR_BODY;
  float minDist = 1e6;
  float minT = t;
  vec3 minBodyP = vec3(0.0);
  vec3 minHeadP = vec3(0.0);
  float minMat = MAT_FUR_BODY;

  for (int i = 0; i < 72; i++) {
    if (i >= maxSteps) break;
    vec3 wp = ro + rd * t;
    vec2 res = mapHamster(wp, hitBodyP, hitHeadP);
    if (res.x < minDist) {
      minDist = res.x;
      minT = t;
      minBodyP = hitBodyP;
      minHeadP = hitHeadP;
      minMat = res.y;
    }
    if (res.x < 0.0009) {
      hit = true;
      hitMat = res.y;
      break;
    }
    t += res.x * 0.68;
    if (t > maxT) break;
  }

  float edgeWidth = (uOrbitMode > 0.5) ? 0.0042 : (1.15 / max(uPetScalePx, 60.0));
  if (!hit && minDist >= edgeWidth) {
    if (groundAlpha > 0.005) {
      return vec4(vec3(0.14, 0.09, 0.06), groundAlpha);
    }
    return vec4(0.0);
  }

  vec3 shadeWp;
  vec3 shadeBodyP = minBodyP;
  vec3 shadeHeadP = minHeadP;
  float shadeMat = minMat;
  float cov = 1.0;

  if (hit) {
    // Single exact surface refinement step eliminates grazing-angle ray-step ripples
    vec3 wp = ro + rd * t;
    vec2 ref1 = mapHamster(wp, shadeBodyP, shadeHeadP);
    t += ref1.x;
    shadeWp = ro + rd * t;
    shadeMat = ref1.y;
  } else {
    cov = 1.0 - smoothstep(0.0, edgeWidth, minDist);
    shadeWp = ro + rd * minT;
  }

  // Single shadeHamster call site prevents linker IR/register duplication
  vec3 col = shadeHamster(shadeWp, rd, shadeBodyP, shadeHeadP, shadeMat);
  if (cov < 0.999 && groundAlpha > 0.005) {
    return blendOver(vec4(col, cov), vec4(vec3(0.14, 0.09, 0.06), groundAlpha));
  }
  return vec4(col, cov);
}

vec4 renderHousePixel() {
  if (uHouseVisible < 0.5 || uOrbitMode > 0.5) return vec4(0.0);
  vec3 ro, rd;
  bool hitBound;
  vec2 tRange;
  vec2 anchor = uHouseScreenPos + vec2(0.0, -uHouseBounce * 10.0);
  buildEntityRay(anchor, uHouseScalePx, 1.18, ro, rd, hitBound, tRange);
  if (!hitBound) return vec4(0.0);

  // Place house behind Ponpon & ball (-Z) with its front threshold on the same y=0 ground line
  const vec3 houseOffset = vec3(0.0, 0.0, -0.30);

  // Rotate house gently ~15 deg for attractive 3/4 view matching reference video
  float t = max(4.9, tRange.x);
  float maxT = min(8.6, tRange.y);
  bool hit = false;
  float hitMat = MAT_HOUSE;
  for (int i = 0; i < 44; i++) {
    vec3 wp = ro + rd * t - houseOffset;
    wp.xz = rot2(-0.26) * wp.xz;
    vec2 res = mapHouse(wp);
    if (res.x < 0.0018) {
      hit = true;
      hitMat = res.y;
      break;
    }
    t += res.x;
    if (t > maxT) break;
  }

  // Ground shadow directly beneath house footprint on y = 0 plane
  if (!hit) {
    if (rd.y < -0.01) {
      float tg = -ro.y / rd.y;
      if (tg > 0.0) {
        vec3 gp = ro + rd * tg - houseOffset;
        gp.xz = rot2(-0.26) * gp.xz;
        float gd = length(gp.xz / vec2(0.56, 0.42));
        float ga = exp(-gd * gd * 2.4) * 0.22;
        if (ga > 0.005) return vec4(vec3(0.14, 0.09, 0.06), ga);
      }
    }
    return vec4(0.0);
  }

  vec3 wp = ro + rd * t - houseOffset;
  wp.xz = rot2(-0.26) * wp.xz;
  vec3 n = calcHouseNormal(wp);
  vec3 keyDir = normalize(vec3(-0.45, 0.80, 0.40));
  float ndl = max(dot(n, keyDir), 0.0);

  vec3 col;
  if (hitMat == MAT_HOUSE_DARK) {
    col = vec3(0.14, 0.09, 0.07) * (0.5 + 0.5 * ndl);
  } else {
    // Pale birch wood grain
    float grain = noise3(wp * vec3(4.0, 26.0, 6.0));
    vec3 wood = mix(vec3(0.84, 0.72, 0.57), vec3(0.75, 0.61, 0.46), grain);
    col = wood * (0.48 + 0.52 * ndl);
  }
  return vec4(col, 1.0);
}

vec4 renderLooseSeedPixel() {
  if (uSeedVisible < 0.5 || uOrbitMode > 0.5) return vec4(0.0);
  vec3 ro, rd;
  bool hitBound;
  vec2 tRange;
  buildEntityRay(uSeedScreenPos, uSeedScalePx, 0.48, ro, rd, hitBound, tRange);
  if (!hitBound) return vec4(0.0);

  float t = max(5.2, tRange.x);
  float maxT = min(7.8, tRange.y);
  bool hit = false;
  for (int i = 0; i < 32; i++) {
    vec3 wp = ro + rd * t;
    float d = mapLooseSeed(wp).x;
    if (d < 0.0015) {
      hit = true;
      break;
    }
    t += d;
    if (t > maxT) break;
  }

  if (!hit) {
    if (rd.y < -0.01) {
      float tg = -ro.y / rd.y;
      if (tg > 0.0) {
        vec3 gp = ro + rd * tg;
        float gd = length(gp.xz / vec2(0.19, 0.13));
        float ga = exp(-gd * gd * 2.5) * 0.22;
        if (ga > 0.005) return vec4(vec3(0.14, 0.09, 0.06), ga);
      }
    }
    return vec4(0.0);
  }

  vec3 wp = ro + rd * t;
  vec3 n = calcSeedNormal(wp);
  vec3 q = wp - vec3(0.0, 0.085, 0.0);
  q.xz = rot2(uSeedRot) * q.xz;
  q.xy = rot2(0.14) * q.xy;
  float stripe = sin(atan(q.y, q.z) * 5.0 + q.x * 16.0);
  vec3 albedo = mix(vec3(0.16, 0.15, 0.17), vec3(0.93, 0.91, 0.87), smoothstep(-0.18, 0.18, stripe));
  vec3 keyDir = normalize(vec3(-0.45, 0.82, 0.45));
  float ndl = max(dot(n, keyDir), 0.0);
  vec3 h = normalize(keyDir - rd);
  float spec = pow(max(dot(n, h), 0.0), 32.0);
  vec3 col = albedo * (0.45 + 0.62 * ndl) + vec3(0.28) * spec;
  return vec4(col, 1.0);
}

vec4 renderBallPixel() {
  if (uBallVisible < 0.5 || uOrbitMode > 0.5) return vec4(0.0);

  // Evaluate independent ground-plane shadow first so airborne / depth-projected trajectories keep shadow on floor
  vec2 pixelPos = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  float groundAlpha = 0.0;
  if (uBallShadowAlpha > 0.004) {
    vec2 sg = (pixelPos - uBallShadowPos) / max(uBallShadowRad, vec2(1.0));
    float gd2 = dot(sg, sg);
    if (gd2 < 3.6) {
      groundAlpha = exp(-gd2 * 2.5) * uBallShadowAlpha;
    }
  }

  vec3 ro, rd;
  bool hitBound;
  vec2 tRange;
  // Bound sphere in buildEntityRay is centered at target (0, 0.34, 0), so radius 0.58 keeps
  // the entire ball [y: 0..0.29] and squash deformation unclipped.
  buildEntityRay(uBallScreenPos, uBallScalePx, 0.58, ro, rd, hitBound, tRange);
  if (!hitBound) {
    if (groundAlpha > 0.004) return vec4(vec3(0.14, 0.09, 0.06), groundAlpha);
    return vec4(0.0);
  }

  float t = max(5.1, tRange.x);
  float maxT = min(7.8, tRange.y);
  bool hit = false;
  float minDist = 1e6;
  float minT = t;
  for (int i = 0; i < 44; i++) {
    vec3 wp = ro + rd * t;
    float d = mapBall(wp).x;
    if (d < minDist) {
      minDist = d;
      minT = t;
    }
    if (d < 0.0008) {
      hit = true;
      break;
    }
    t += d * 0.85;
    if (t > maxT) break;
  }

  float edgeWidth = 1.25 / max(uBallScalePx, 60.0);
  if (!hit && minDist >= edgeWidth) {
    if (groundAlpha > 0.004) return vec4(vec3(0.14, 0.09, 0.06), groundAlpha);
    return vec4(0.0);
  }

  float cov = hit ? 1.0 : (1.0 - smoothstep(0.0, edgeWidth, minDist));
  vec3 wp = ro + rd * (hit ? t : minT);
  vec3 sq = max(uBallSquash, vec3(0.5));
  vec3 localUnit = (wp - vec3(0.0, 0.145, 0.0)) / sq;
  vec3 n = normalize(localUnit / sq);
  vec3 rn = normalize(localUnit);
  rn.xz = rot2(uBallRotY) * rn.xz;
  rn.yz = rot2(uBallRot.x) * rn.yz;
  rn.xy = rot2(-uBallRot.y) * rn.xy;
  float ang = atan(rn.y, rn.x);
  float sector = floor(mod((ang + 3.14159265) / 1.5707963, 4.0));
  vec3 p0 = vec3(0.92, 0.23, 0.20); // Coral red
  vec3 p1 = vec3(0.96, 0.76, 0.18); // Sunshine gold
  vec3 p2 = vec3(0.22, 0.64, 0.90); // Sky blue
  vec3 p3 = vec3(0.95, 0.93, 0.87); // Cream white
  vec3 panelCol = (sector < 0.5) ? p0 : ((sector < 1.5) ? p1 : ((sector < 2.5) ? p2 : p3));
  float seamLine = 1.0 - smoothstep(0.015, 0.08, abs(sin(ang * 2.0)));
  float capMask = smoothstep(0.82, 0.91, abs(rn.z));
  vec3 albedo = mix(panelCol, vec3(0.96, 0.93, 0.88), max(seamLine * 0.65, capMask));
  vec3 keyDir = normalize(vec3(-0.45, 0.80, 0.45));
  float ndl = max(dot(n, keyDir), 0.0);
  float bounce = max(-n.y, 0.0) * 0.14;
  vec3 col = albedo * (0.46 + 0.60 * ndl + bounce);
  if (hit) {
    vec3 h = normalize(keyDir - rd);
    float spec = pow(max(dot(n, h), 0.0), 46.0);
    col += vec3(0.42) * spec;
  }
  if (cov < 0.999 && groundAlpha > 0.004) {
    return blendOver(vec4(col, cov), vec4(vec3(0.14, 0.09, 0.06), groundAlpha));
  }
  return vec4(col, cov);
}

vec4 renderDrawerBoxPixel() {
  float op = clamp(uDrawerOpacity, 0.0, 1.0);
  if (uDrawerVisible < 0.5 || op <= 0.005 || uDrawerScalePx < 4.0 || uOrbitMode > 0.5) return vec4(0.0);
  vec3 ro, rd;
  bool hitBound;
  vec2 tRange;
  buildEntityRay(uDrawerScreenPos, uDrawerScalePx, 0.72, ro, rd, hitBound, tRange);
  if (!hitBound) return vec4(0.0);

  // Soft ground shadow directly beneath the cabinet (stretching gently forward as top drawer opens)
  float groundAlpha = 0.0;
  if (rd.y < -0.01) {
    float tg = -ro.y / rd.y;
    if (tg > 0.0) {
      vec3 gp = ro + rd * tg;
      float yaw = -0.44 * uDrawerFacing;
      gp.xz = rot2(-yaw) * gp.xz;
      gp.z -= uDrawerOpen * 0.045;
      float gd = length(gp.xz / vec2(0.19, 0.20 + uDrawerOpen * 0.05));
      groundAlpha = exp(-gd * gd * 2.5) * (0.24 + 0.05 * uDrawerHover);
    }
  }

  float t = max(4.9, tRange.x);
  float maxT = min(8.2, tRange.y);
  bool hit = false;
  float minDist = 1e6;
  float minT = t;
  float hitMat = MAT_DRAWER_BODY;
  float minMat = MAT_DRAWER_BODY;

  for (int i = 0; i < 48; i++) {
    vec3 wp = ro + rd * t;
    vec2 res = mapDrawerBox(wp);
    if (res.x < minDist) {
      minDist = res.x;
      minT = t;
      minMat = res.y;
    }
    if (res.x < 0.0008) {
      hit = true;
      hitMat = res.y;
      break;
    }
    t += res.x * 0.72;
    if (t > maxT) break;
  }

  float edgeWidth = 1.2 / max(uDrawerScalePx, 60.0);
  if (!hit && minDist >= edgeWidth) {
    if (groundAlpha > 0.005) return vec4(vec3(0.14, 0.09, 0.06), groundAlpha * op);
    return vec4(0.0);
  }

  float cov = hit ? 1.0 : (1.0 - smoothstep(0.0, edgeWidth, minDist));
  vec3 wp = ro + rd * (hit ? t : minT);
  float matId = hit ? hitMat : minMat;
  vec3 n = calcDrawerNormal(wp);
  float ao = calcDrawerAO(wp, n);

  vec3 keyDir = normalize(vec3(-0.45, 0.80, 0.45));
  vec3 fillDir = normalize(vec3(0.65, 0.35, 0.55));
  float wrapKey = clamp((dot(n, keyDir) + 0.25) / 1.25, 0.0, 1.0);
  float ndlFill = max(dot(n, fillDir), 0.0);
  float hemi = 0.5 + 0.5 * n.y;

  vec3 albedo = vec3(0.66, 0.75, 0.84);
  float gloss = 0.24;
  float specPow = 28.0;

  if (matId == MAT_DRAWER_BODY) {
    // Cool pastel steel-blue outer housing, softly lighter on top plane
    float topMask = smoothstep(0.35, 0.85, n.y);
    albedo = mix(vec3(0.56, 0.67, 0.77), vec3(0.80, 0.87, 0.94), topMask * 0.85);
    gloss = 0.26;
    specPow = 32.0;
  } else if (matId == MAT_DRAWER_FRONT) {
    // Slightly brighter powder-coated drawer faces & side walls
    albedo = vec3(0.75, 0.83, 0.90);
    gloss = 0.30;
    specPow = 36.0;
  } else if (matId == MAT_DRAWER_CAVITY) {
    // Deep cool slate interior bay
    albedo = vec3(0.24, 0.30, 0.37);
    gloss = 0.06;
    specPow = 14.0;
  } else if (matId == MAT_DRAWER_HANDLE) {
    // Satin brushed pewter/chrome handles
    albedo = vec3(0.42, 0.49, 0.56);
    gloss = 0.72;
    specPow = 54.0;
  } else if (matId == MAT_DRAWER_PAPER) {
    // Warm cream & soft apricot-cream file folders tucked inside drawer
    vec3 lp = toDrawerLocal(wp);
    float sheetTint = smoothstep(0.015, 0.060, lp.z - clamp(uDrawerOpen, 0.0, 1.2) * 0.172);
    albedo = mix(vec3(0.96, 0.84, 0.68), vec3(0.98, 0.94, 0.85), sheetTint);
    gloss = 0.05;
    specPow = 12.0;
  }

  vec3 lighting =
    vec3(1.04, 0.99, 0.92) * wrapKey * 0.72 +
    vec3(0.78, 0.86, 0.96) * ndlFill * 0.24 +
    mix(vec3(0.46, 0.50, 0.56), vec3(0.92, 0.95, 0.99), hemi) * 0.34;

  vec3 col = albedo * lighting * ao;

  // Crisp studio specular & soft Fresnel rim sheen (plus warm drop-hover rim cue)
  vec3 hKey = normalize(keyDir - rd);
  float spec = pow(max(dot(n, hKey), 0.0), specPow);
  col += vec3(0.96, 0.98, 1.00) * spec * gloss * 0.48 * ao;

  float fresnel = pow(clamp(1.0 - max(dot(n, -rd), 0.0), 0.0, 1.0), 3.0);
  vec3 rimTint = mix(vec3(0.82, 0.90, 0.98), vec3(0.66, 0.94, 0.74), uDrawerHover * 0.65);
  col += rimTint * fresnel * (0.18 + 0.28 * uDrawerHover);

  if (cov < 0.999 && groundAlpha > 0.005) {
    vec4 combined = blendOver(vec4(col, cov), vec4(vec3(0.14, 0.09, 0.06), groundAlpha));
    return vec4(combined.rgb, combined.a * op);
  }
  return vec4(col, cov * op);
}

void main() {
  vec4 houseCol = renderHousePixel();
  vec4 drawerCol = renderDrawerBoxPixel();
  vec4 ballCol = renderBallPixel();
  vec4 seedCol = renderLooseSeedPixel();
  vec4 hamCol = renderHamsterPixel();

  // Composite in natural depth order:
  // House behind -> Miniature File Cabinet beside Ponpon -> Ball/Seed/Hamster
  vec4 outCol = houseCol;
  outCol = blendOver(drawerCol, outCol);
  if (uBallInFront < 0.5) {
    outCol = blendOver(ballCol, outCol);
  }
  if (uSeedInFront < 0.5) {
    outCol = blendOver(seedCol, outCol);
    outCol = blendOver(hamCol, outCol);
  } else {
    outCol = blendOver(hamCol, outCol);
    outCol = blendOver(seedCol, outCol);
  }
  if (uBallInFront >= 0.5) {
    outCol = blendOver(ballCol, outCol);
  }

  // Gentle sRGB gamma correction on RGB channels
  outCol.rgb = pow(max(outCol.rgb, vec3(0.0)), vec3(1.0 / 2.2));
  fragColor = outCol;
}
