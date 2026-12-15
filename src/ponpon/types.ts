export type HamsterState =
  | 'idle'
  | 'sniff'
  | 'lookAround'
  | 'walk'
  | 'turn'
  | 'run'
  | 'zoomies'
  | 'groom'
  | 'eat'
  | 'sleep'
  | 'wake'
  | 'pet'
  | 'flinch'
  | 'pickup'
  | 'drag'
  | 'fall'
  | 'land'
  | 'hide'
  | 'peek'
  | 'playBall'
  | 'kickBall'
  | 'greet';

export type FeedingPhase =
  | 'NONE'
  | 'SEED_SPAWNED'
  | 'NOTICING'
  | 'APPROACHING'
  | 'INSPECTING'
  | 'PICKING_UP'
  | 'HOLDING'
  | 'EATING'
  | 'FINISHING'
  | 'SATISFIED'
  | 'RETURNING';

export type HugAffectionPhase =
  | 'NONE'
  | 'NOTICE_AFFECTION'
  | 'RAISE_FOREPAWS'
  | 'OPEN_HUG_POSE'
  | 'AFFECTIONATE_WIGGLE'
  | 'HOLD_POSE'
  | 'LOWER_FOREPAWS'
  | 'RETURN_TO_IDLE';

export type PetRegion = 'none' | 'head' | 'chestBelly' | 'back' | 'side';

export type CameraPreset = 'auto' | 'side' | 'front' | 'threeQuarter' | 'rear' | 'orbit';

export type QualityTier = 'high' | 'balanced' | 'eco';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface HamsterPose {
  // Spine & torso anchors in hamster local space (ground = y=0, forward = +Z)
  upright: number; // 0 = quadruped, 1 = upright sitting
  sleepCurl: number; // 0 = awake, 1 = curled sleeping
  dangle: number; // 0 = grounded, 1 = scruff-dangled
  squash: number; // >0 squash, <0 stretch (volume preserving)

  rumpPos: Vec3;
  rumpRadius: Vec3;
  midPos: Vec3;
  midRadius: Vec3;
  chestPos: Vec3;
  chestRadius: Vec3;
  bellyPos: Vec3;
  bellyRadius: Vec3;

  headPos: Vec3;
  headYaw: number;
  headPitch: number;
  headRoll: number;
  neckYaw: number;
  neckPitch: number;
  torsoYaw: number;
  torsoPitch: number;
  torsoRoll: number;
  cheekPuff: number;

  earTwitchL: number;
  earTwitchR: number;

  eyeClose: number; // 0 = open, 1 = closed
  eyeOpen: number; // 0 = closed, 1 = normal open, >1 = alert wide
  eyeGazeX: number; // horizontal gaze angle in head space (rad)
  eyeGazeY: number; // vertical gaze angle in head space (rad)
  happyEyes: number; // 0 = neutral lid, 0.45 = soft relaxed petting warmth

  sniffBob: number;
  chewPhase: number;
  breathPhase: number;

  // Front paw targets (left/right) in local space
  frontShoulderL: Vec3;
  frontShoulderR: Vec3;
  frontElbowL: Vec3;
  frontElbowR: Vec3;
  frontPawL: Vec3;
  frontPawR: Vec3;
  frontPawInward: number; // 0 = neutral paw orientation, 1 = slightly inward-facing hug gesture

  // Hind paw targets (left/right) in local space
  hindHipL: Vec3;
  hindHipR: Vec3;
  hindPawL: Vec3;
  hindPawR: Vec3;

  tailPos: Vec3;
  tailDir: Vec3;

  // Held seed visibility, 3D local position, orientation, bite progression & chew mouth
  heldSeedAmount: number; // 0..1
  heldSeedSpin: number;
  heldSeedPos: Vec3;
  heldSeedTilt: number;
  seedBite: number; // 0 = intact, 1 = consumed
  mouthOpen: number; // 0..1 subtle nibble mouth animation
}

export interface SeedEntity {
  id: number;
  x: number; // screen px
  y: number; // screen px (from top)
  vx: number;
  vy: number;
  grounded: boolean;
  dragging: boolean;
  rotation: number;
  scale: number;
  eatenProgress: number; // 0..1
  state: 'spawning' | 'idle' | 'dragged' | 'targeted' | 'eating' | 'consumed';
  createdAt: number;
}

export type BallSessionPhase =
  | 'IDLE'
  | 'BALL_ENTERING'
  | 'NOTICE_BALL'
  | 'INSPECT_BALL'
  | 'PLAYING'
  | 'FINAL_PUSH'
  | 'BALL_EXITING'
  | 'CHASE_EDGE'
  | 'HIDE'
  | 'RETURN';

export type KickBallPhase =
  | 'IDLE'
  | 'CORNER_ENTER'
  | 'NOTICE_AND_APPROACH'
  | 'PREPARE_STANCE'
  | 'KICK_WINDUP'
  | 'KICK_STRIKE'
  | 'KICK_FOLLOW_THROUGH'
  | 'FLY_TO_SCREEN'
  | 'SCREEN_IMPACT'
  | 'REBOUND_BOUNCE_AND_ROLL'
  | 'PET_RECOVER';

export interface BallGlassImpactPulse {
  active: boolean;
  x: number;
  y: number;
  radiusPx: number;
  age: number;
  maxAge: number;
}

export interface BallEntity {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotX: number;
  rotZ: number;
  radiusPx: number;
  dragging: boolean;
  // Optional 3D perspective & physics render fields (used by Kick the Ball & compatible with Play with Ball)
  wx?: number;
  wy?: number;
  wz?: number;
  vz?: number;
  rotY?: number;
  renderScale?: number;
  squashX?: number;
  squashY?: number;
  squashZ?: number;
  shadowX?: number;
  shadowY?: number;
  shadowRx?: number;
  shadowRy?: number;
  shadowAlpha?: number;
  inFront?: boolean;
}

export interface HouseEntity {
  x: number; // screen px
  y: number; // baseline y from top
  visible: boolean;
  bounce: number;
}

export interface Particle2D {
  id: number;
  kind: 'heart' | 'zzz' | 'shaving' | 'husk' | 'sparkle' | 'exhale';
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  rotation: number;
  vr: number;
  age: number;
  maxAge: number;
  color: string;
}

export interface RenderDiagnostics {
  webgl2Supported: boolean;
  rendererName: string;
  vendorName: string;
  fps: number;
  frameTimeMs: number;
  qualityTier: QualityTier;
  dpr: number;
  shaderCompileMs: number;
  contextLostCount: number;
  fatalError: string | null;
}

export interface DesktopBridge {
  isElectron: boolean;
  versions?: {
    electron?: string;
    chrome?: string;
    node?: string;
  };
  setIgnoreMouseEvents: (ignore: boolean) => void;
  reportDiagnostics: (payload: Record<string, unknown>) => void;
  reportState: (payload: Record<string, unknown>) => void;
  requestAction: (action: string, value?: unknown) => void;
  loadBreakState?: () => Promise<unknown>;
  saveBreakState?: (payload: Record<string, unknown>) => Promise<boolean>;
  getFirstArrivalState?: () => Promise<unknown>;
  updateFirstArrivalState?: (patch: Record<string, unknown>) => Promise<unknown>;
  getReminders?: () => Promise<unknown>;
  createReminder?: (payload: Record<string, unknown>) => Promise<unknown>;
  updateReminder?: (payload: Record<string, unknown>) => Promise<unknown>;
  deleteReminder?: (id: string) => Promise<unknown>;
  setReminderSettings?: (payload: { desktopNotificationsEnabled: boolean }) => Promise<unknown>;
  dismissReminderBubble?: (bubbleId: string) => Promise<unknown>;
  acknowledgeMissedReminder?: (id?: string) => Promise<unknown>;
  onRemindersSync?: (cb: (snapshot: unknown) => void) => () => void;
  getPathForFile?: (file: File) => string | null;
  getFileDrawer?: () => Promise<unknown>;
  refreshFileDrawer?: () => Promise<unknown>;
  addDrawerFiles?: (paths: string[]) => Promise<unknown>;
  removeDrawerFile?: (id: string) => Promise<unknown>;
  startDrawerFileDrag?: (id: string) => Promise<{ ok: boolean; reason?: string; id?: string; snapshot?: unknown }>;
  onFileDrawerSync?: (cb: (snapshot: unknown) => void) => () => void;
  onDrawerDragEnd?: (cb: (info?: { ok?: boolean; reason?: string | null; id?: string | null }) => void) => () => void;
  getAntiDistractionSnapshot?: () => Promise<unknown>;
  startAntiDistractionPairing?: () => Promise<unknown>;
  unpairAntiDistractionExtension?: () => Promise<unknown>;
  addAntiDistractionSite?: (payload: Record<string, unknown>) => Promise<unknown>;
  updateAntiDistractionSite?: (payload: Record<string, unknown>) => Promise<unknown>;
  removeAntiDistractionSite?: (id: string) => Promise<unknown>;
  updateAntiDistractionSettings?: (payload: Record<string, unknown>) => Promise<unknown>;
  resetAntiDistractionUsage?: (domain?: string) => Promise<unknown>;
  deleteAntiDistractionHistory?: () => Promise<unknown>;
  dismissAntiDistractionWarning?: (options?: { id?: string; muteForToday?: boolean }) => Promise<unknown>;
  onAntiDistractionSync?: (cb: (snapshot: unknown) => void) => () => void;
  onAntiDistractionIntervene?: (cb: (bubble: unknown) => void) => () => void;
  getDisplays?: () => Promise<Array<{ id: number; label: string; bounds: { x: number; y: number; width: number; height: number }; isPrimary: boolean }>>;
  moveToDisplay?: (displayId: number) => Promise<boolean>;
  onCommand: (cb: (payload: { action: string; value?: unknown }) => void) => () => void;
}

declare global {
  interface Window {
    ponponDesktop?: DesktopBridge;
  }
}
