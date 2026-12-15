import { PONPON_CONFIG } from '../config';
import { EyeBehaviorController, type AttentionStage } from './eyes';
import { applyQuadrupedGait, applyZoomiesRunGait } from './locomotion';
import {
  applySteppedTurnPose,
  createDanglePose,
  createEatingPose,
  createFinishingPose,
  createGroomingPose,
  createHoldingPose,
  createHugAffectionPose,
  createInspectingPose,
  createKickPose,
  createPettingPose,
  createPickingUpPose,
  createQuadrupedPose,
  createSatisfiedPose,
  createSleepPose,
  createStretchPose,
  createStudyPose,
  createUprightPose,
  TURN_STEP_ARC_RAD,
  v3,
} from './poses';
import { clamp, lerp, lerpAngle, lerpPose, lerpVec3, normalizeAngle, smoothFactor } from './transitions';
import { AutonomousScheduler } from '../behaviour/autonomous';
import { BallPlayController, type BallPlayOutput } from '../behaviour/ballPlay';
import { KickBallController, type KickBallOutput } from '../behaviour/kickBall';
import {
  computeSeedTargetRelative,
  FeedingManager,
  type SeedRelativeResult,
  type SeedSideMode,
} from '../behaviour/feeding';
import { InteractionTracker } from '../behaviour/interaction';
import { SleepController } from '../behaviour/sleeping';
import { ZoomiesController, type ZoomiesStepOutput } from '../behaviour/zoomies';
import {
  SignpostAnchorController,
  type SignpostAnchor,
} from '../breakTogether/signpostAnchor';
import { DrawerAnchorController, type DrawerRepositionPhase } from '../fileDrawer/drawerAnchor';
import type { BreakPhase, FocusPersonality } from '../breakTogether/types';
import type { FirstArrivalBehaviorMode } from '../firstArrival/types';
import type {
  BallEntity,
  BallGlassImpactPulse,
  BallSessionPhase,
  FeedingPhase,
  HamsterPose,
  HamsterState,
  HouseEntity,
  HugAffectionPhase,
  KickBallPhase,
  Particle2D,
  PetRegion,
  Vec3,
} from '../types';

export type BreakCueKind =
  | 'none'
  | 'focus_complete_stretch'
  | 'break_start_hop'
  | 'break_complete_settle'
  | 'reminder_perk';

export interface BreakBehaviorInput {
  active: boolean;
  phase: BreakPhase;
  paused: boolean;
  personality: FocusPersonality;
  enableBreakActivities: boolean;
  floatingTimerEnabled?: boolean;
}

export interface DrawerBoxSnapshot {
  visible: boolean;
  visibilityAmt: number;
  x: number;
  y: number;
  side: 'left' | 'right';
  scale: number;
  openAmount: number;
  hoverAmount: number;
  bounceAmount: number;
  tilt: number;
  fileCount: number;
  paperPop: number;
  repositionPhase: DrawerRepositionPhase;
  transitionOpacity: number;
  manualMoved: boolean;
}

export interface WorldSnapshot {
  width: number;
  height: number;
  floorY: number;
  scale: number;
  totalTime: number;
  state: HamsterState;
  stateTime: number;
  x: number;
  y: number;
  yaw: number;
  tilt: number;
  pitch: number;
  visible: boolean;
  pose: HamsterPose;
  house: HouseEntity;
  ball: BallEntity;
  feeding: FeedingManager;
  feedingPhase: FeedingPhase;
  ballSessionPhase: BallSessionPhase;
  kickBallPhase: KickBallPhase;
  ballGlassImpact: BallGlassImpactPulse;
  hugPhase: HugAffectionPhase;
  petRegion: PetRegion;
  attentionStage: AttentionStage;
  particles: Particle2D[];
  sleepInactivitySec: number;
  sleepNestAmount: number;
  seedInFront: boolean;
  ballInFront: boolean;
  breakActive: boolean;
  breakPhase: BreakPhase;
  breakPaused: boolean;
  breakPersonality: FocusPersonality;
  studyPropAmount: number;
  studyClockGlance: number;
  studyPageFlip: number;
  breakCue: BreakCueKind;
  signpostAnchor: SignpostAnchor;
  drawerBox: DrawerBoxSnapshot;
}

export class PonponStateMachine {
  public width: number;
  public height: number;
  public floorY: number;
  public scale = 1.0;

  public state: HamsterState = 'idle';
  public stateTime = 0;
  public stateDuration = 3.0;
  public totalTime = 0;

  public x: number;
  public y: number;
  public vx = 0;
  public vy = 0;
  public yaw = 0; // 0 = front (+Z), +PI/2 = facing right, -PI/2 = facing left
  public targetYaw = 0;
  public tilt = 0;
  public pitch = 0;
  public visible = true;

  public pose: HamsterPose = createUprightPose();
  public gaitPhase = 0;

  // Articulated stepped turning & attention hysteresis state (eliminates root sliding)
  private turnGoalYaw = 0;
  private turnStepPhase = 0;
  private turnActivity = 0;
  private lastTurnDir: -1 | 1 = 1;
  public attentionStage: AttentionStage = 'IDLE';

  // Navigation & hiding targets
  public moveTargetX: number | null = null;
  public hideSide: 'left' | 'right' = 'left';

  // Explicit 10-phase lifelike feeding state machine
  public feedingPhase: FeedingPhase = 'NONE';
  public feedingPhaseTime = 0;
  private feedingPhaseDuration = 0;
  private preFeedState: HamsterState = 'idle';
  private preFeedMoveTargetX: number | null = null;
  private preFeedSleepInactivitySec = 0;
  private feedStopDir: -1 | 1 = 1;
  private pickupSeedLocalPos: Vec3 = v3(0, 0.066, 0.32);
  private pickupSeedStartRot = 0;
  private pickupStartX = 0;
  private satisfiedHeartIssued = false;
  private seedHandoverProgress = 1;
  private seedCommittedSideMode: SeedSideMode = 0;
  private seedSpinSide: -1 | 1 = 1;
  private seedTurnActive = false;
  private seedTurnDwellSec = 0;

  // Squash & stretch impulse on landing
  private squashVel = 0;
  private squashVal = 0;

  // Cursor & affectionate hugging state
  public cursorX = 0;
  public cursorY = 0;
  public cursorInsidePet = false;
  private cursorApproachCooldown = 0;
  public hugPhase: HugAffectionPhase = 'NONE';
  public hugPhaseTime = 0;
  private hugPhaseDuration = 0;
  private hugWiggleTime = 0;
  private hugVariationSeed = 0;
  private hugRubbingTimer = 0;
  private pendingHugAfterWake = false;
  public petRegion: PetRegion = 'none';

  // Drag physics
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private dragSmoothedVx = 0;
  private ballDragOffsetX = 0;
  private ballDragOffsetY = 0;
  private ballDragSmoothedVx = 0;
  private ballDragSmoothedVy = 0;
  private ballDragMovedPx = 0;

  // Sub-controllers
  public autonomous = new AutonomousScheduler();
  public feeding = new FeedingManager();
  public sleep = new SleepController();
  public interaction = new InteractionTracker();
  public eyes = new EyeBehaviorController();
  public zoomies = new ZoomiesController();
  public ballPlay = new BallPlayController();
  public kickBall = new KickBallController();
  private zoomiesOut: ZoomiesStepOutput | null = null;
  private ballPlayOut: BallPlayOutput | null = null;
  private kickBallOut: KickBallOutput | null = null;

  // Props
  public house: HouseEntity;
  public ball: BallEntity;

  // 2D Particles & Sleep Nest Fade
  public particles: Particle2D[] = [];
  private nextParticleId = 1;
  public sleepNestAmount = 0;
  private sleepNestHoldTimer = 0;

  // Break Together Companion Integration
  public breakActive = false;
  public breakPhase: BreakPhase = 'idle';
  public breakPaused = false;
  public breakPersonality: FocusPersonality = 'sleepy';
  public breakActivitiesEnabled = true;
  public studyPropAmount = 0;
  public studyClockGlance = 0;
  public studyPageFlip = 0;
  private studyClockCycleTimer = 8.5;
  private studyPageFlipTimer = 5.5;
  private quietGroomTimer = 20.0;
  private breakActivityTimer = 3.2;
  private breakZoomiesUsed = 0;
  private breakBallUsed = false;
  public breakCue: BreakCueKind = 'none';
  private breakCueTimer = 0;
  private breakCueDuration = 0;
  private pendingBreakCue: BreakCueKind = 'none';
  private pendingFocusSettle = false;
  public breakFloatingTimerEnabled = true;
  public signpostController: SignpostAnchorController;

  // File Drawer independent screen anchor, drop-target & 3D cabinet spring animation
  public drawerAnchorController: DrawerAnchorController;
  public fileDropHover = false;
  public fileDropReactionTimer = 0;
  private drawerPanelOpen = false;
  private drawerFileCount = 0;
  private drawerBoxHovered = false;
  private drawerDragOver = false;
  private drawerVisAmt = 0;
  private drawerVisProgress = 0;
  private drawerWasDesired = false;
  private drawerOpenAmt = 0;
  private drawerOpenVel = 0;
  private drawerHoverAmt = 0;
  private drawerBounceAmt = 0;
  private drawerBounceVel = 0;
  private drawerTilt = 0;
  private drawerPaperPop = 0;
  private drawerDropWave = 0;

  // Authoritative manual user pickup/drop tracking (never fires on autonomous motion)
  private activeManualPickup = false;
  private manualDropPendingLand = false;
  private manualPickupDragged = false;
  private manualPickupStartX = 0;
  private manualPickupStartY = 0;
  private manualPickupSessionId = 0;

  // One-time first-installation arrival state
  private firstArrivalActive = false;
  private firstArrivalMode: FirstArrivalBehaviorMode = 'none';
  private firstArrivalIdleTimer = 1.4;
  private firstArrivalCycleStep = 0;
  private firstArrivalHoverSec = 0;
  private firstArrivalContactMovedPx = 0;
  private firstArrivalLastPx = -1;
  private firstArrivalLastPy = -1;
  private firstArrivalLastMoveTime = 0;
  private firstArrivalMeaningfulContact = false;

  constructor(width = 1280, height = 720) {
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
    this.floorY = this.height - 28;
    this.x = Math.round(this.width * 0.52);
    this.y = this.floorY;
    this.signpostController = new SignpostAnchorController(this.x + 104, this.floorY);
    this.drawerAnchorController = new DrawerAnchorController();

    this.house = {
      x: Math.round(this.width * 0.72),
      y: this.floorY,
      visible: true,
      bounce: 0,
    };

    this.ball = {
      active: false,
      x: Math.round(this.width * 0.34),
      y: this.floorY,
      vx: 0,
      vy: 0,
      rotX: 0,
      rotZ: 0,
      radiusPx: PONPON_CONFIG.BALL_RADIUS_PX,
      dragging: false,
    };
  }

  public resize(width: number, height: number): void {
    const oldFloor = this.floorY;
    this.width = Math.max(320, width);
    this.height = Math.max(240, height);
    this.floorY = this.height - 28;

    if (Math.abs(this.y - oldFloor) < 6) {
      this.y = this.floorY;
    } else {
      this.y = Math.min(this.y, this.floorY);
    }

    this.x = clamp(this.x, 24, this.width - 24);
    this.house.y = this.floorY;
    this.house.x = clamp(this.house.x, 90, this.width - 90);
    if (!this.kickBall.isActive()) {
      this.ball.y = Math.min(this.ball.y, this.floorY);
    }
    if (
      this.ball.active &&
      !this.kickBall.isActive() &&
      this.ballPlay.phase !== 'BALL_ENTERING' &&
      this.ballPlay.phase !== 'BALL_EXITING'
    ) {
      this.ball.x = clamp(this.ball.x, 30, this.width - 30);
    }
  }

  public setScale(nextScale: number): void {
    this.scale = clamp(nextScale, 0.5, 2.0);
  }

  public restoreToCenter(): void {
    this.visible = true;
    this.x = Math.round(this.width * 0.5);
    this.y = this.floorY;
    this.vx = 0;
    this.vy = 0;
    this.house.x = clamp(Math.round(this.width * 0.68), 90, this.width - 90);
    this.house.y = this.floorY;
    this.ball.active = false;
    this.ball.dragging = false;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.x = clamp(Math.round(this.width * 0.34), 30, this.width - 30);
    this.ball.y = this.floorY;
    this.ballPlay.cancelCleanly();
    this.ballPlayOut = null;
    this.kickBall.cancelCleanly(this.ball);
    this.kickBallOut = null;
    this.transitionTo('idle', 2.8);
    this.targetYaw = 0;
    this.signpostController.snapToPet({
      petX: this.x,
      petY: this.y,
      floorY: this.floorY,
      vx: this.vx,
      scale: this.scale,
      width: this.width,
      visible: this.visible,
      state: this.state,
      feedingPhase: this.feedingPhase,
      houseX: this.house.x,
      houseVisible: this.house.visible,
    });
  }

  public transitionTo(nextState: HamsterState, durationSec = 3.0): void {
    if (this.state === nextState && nextState !== 'walk' && nextState !== 'zoomies') return;
    if (this.state === 'sleep' && nextState !== 'sleep') {
      this.sleep.exitSleep();
    }
    if (this.state === 'pet' && nextState !== 'pet' && this.hugPhase !== 'NONE') {
      this.cancelHugPose(true);
    }
    if (nextState !== 'wake') {
      this.pendingHugAfterWake = false;
    }
    if (this.state === 'zoomies' && nextState !== 'zoomies') {
      this.zoomies.stop();
      this.zoomiesOut = null;
      this.y = Math.min(this.y, this.floorY);
    }
    this.state = nextState;
    this.stateTime = 0;
    this.stateDuration = durationSec;
  }

  public isInFocusQuietMode(): boolean {
    return this.breakActive && this.breakPhase === 'focus' && !this.breakPaused;
  }

  public isFocusPlayRestricted(): boolean {
    return this.breakActive && this.breakPhase === 'focus';
  }

  public setBreakBehavior(next: BreakBehaviorInput): void {
    const prevActive = this.breakActive;
    const prevPhase = this.breakPhase;
    const prevPaused = this.breakPaused;
    const prevPersonality = this.breakPersonality;

    this.breakActive = next.active;
    this.breakPhase = next.phase;
    this.breakPaused = next.paused;
    this.breakPersonality = next.personality;
    this.breakActivitiesEnabled = next.enableBreakActivities;
    if (typeof next.floatingTimerEnabled === 'boolean') {
      this.breakFloatingTimerEnabled = next.floatingTimerEnabled;
    }

    if (!next.active || next.phase === 'idle') {
      this.breakCue = 'none';
      this.pendingBreakCue = 'none';
      this.pendingFocusSettle = false;
      this.breakZoomiesUsed = 0;
      this.breakBallUsed = false;
      return;
    }

    const phaseChanged = prevPhase !== next.phase || prevActive !== next.active;
    const resumedFromPause = prevPaused && !next.paused;
    const personalityChanged = prevPersonality !== next.personality;

    if (next.paused && !prevPaused) {
      // Settle calmly when paused
      this.moveTargetX = null;
      if (this.state === 'zoomies' || this.state === 'walk' || this.state === 'run') {
        this.vx = 0;
        this.y = this.floorY;
        this.zoomies.stop();
        this.zoomiesOut = null;
        this.targetYaw = 0;
        this.transitionTo('idle', 2.8);
      }
      return;
    }

    if (next.phase === 'focus' && !next.paused) {
      if (phaseChanged || resumedFromPause || personalityChanged) {
        this.breakCue = 'none';
        this.pendingBreakCue = 'none';
        this.stopPlayfulBehaviorsForFocus();
        this.settleIntoFocusPersonality();
      }
    } else if (next.phase === 'focus_complete' && phaseChanged) {
      this.pendingFocusSettle = false;
      this.pendingBreakCue = 'focus_complete_stretch';
      this.tryStartPendingBreakCue();
    } else if (next.phase === 'break' && !next.paused && (phaseChanged || resumedFromPause)) {
      this.pendingFocusSettle = false;
      if (phaseChanged) {
        this.breakZoomiesUsed = 0;
        this.breakBallUsed = false;
      }
      this.breakActivityTimer = 2.8;
      this.pendingBreakCue = 'break_start_hop';
      this.tryStartPendingBreakCue();
    } else if (next.phase === 'break_complete' && phaseChanged) {
      this.pendingFocusSettle = false;
      this.moveTargetX = null;
      if (this.ballPlay.isActive() || this.kickBall.isActive()) {
        this.commandDismissBall();
      }
      if (this.state === 'zoomies' || this.state === 'walk' || this.state === 'run' || this.state === 'hide' || this.state === 'peek') {
        this.vx = 0;
        this.y = this.floorY;
        this.zoomies.stop();
        this.zoomiesOut = null;
        this.targetYaw = 0;
        this.transitionTo('idle', 2.5);
      }
      this.pendingBreakCue = 'break_complete_settle';
      this.tryStartPendingBreakCue();
    }
  }

  public triggerBreakReminder(): void {
    if (!this.breakActive) return;
    if (this.breakPhase !== 'focus_complete' && this.breakPhase !== 'break_complete') return;
    if (['pickup', 'drag', 'fall', 'eat', 'pet'].includes(this.state)) return;
    this.startBreakCue('reminder_perk', 0.9);
  }

  public setFirstArrivalState(input: { active: boolean; mode: FirstArrivalBehaviorMode }): void {
    const wasActive = this.firstArrivalActive;
    this.firstArrivalActive = Boolean(input.active);
    this.firstArrivalMode = this.firstArrivalActive ? input.mode : 'none';
    if (!wasActive && this.firstArrivalActive) {
      this.firstArrivalIdleTimer = 1.1;
      this.firstArrivalCycleStep = 0;
      this.firstArrivalHoverSec = 0;
      this.firstArrivalContactMovedPx = 0;
      this.firstArrivalMeaningfulContact = false;
      this.sleep.resetInactivity();
    } else if (!this.firstArrivalActive) {
      this.firstArrivalMeaningfulContact = false;
      this.firstArrivalHoverSec = 0;
      this.firstArrivalContactMovedPx = 0;
    }
  }

  public triggerFirstArrivalNotice(): void {
    this.sleep.resetInactivity();
    this.eyes.triggerCuriousPerk();
  }

  public hasMeaningfulFirstArrivalContact(): boolean {
    return this.firstArrivalMeaningfulContact;
  }

  public setFileDropHover(active: boolean): void {
    this.fileDropHover = Boolean(active);
    if (this.fileDropHover && this.state === 'walk') {
      this.vx = 0;
      this.moveTargetX = null;
      this.transitionTo('idle', 2.0);
    }
  }

  public setFileDrawerVisualState(input: {
    open: boolean;
    fileCount: number;
    dragOverActive: boolean;
    boxHovered: boolean;
  }): void {
    this.drawerPanelOpen = Boolean(input.open);
    this.drawerFileCount = Math.max(0, Math.round(input.fileCount));
    this.drawerDragOver = Boolean(input.dragOverActive);
    this.drawerBoxHovered = Boolean(input.boxHovered);
  }

  public triggerFileDropReaction(): void {
    this.fileDropHover = false;
    this.fileDropReactionTimer = 1.1;
    this.drawerDropWave = 1.0;
    this.drawerBounceVel = 3.2;
    this.drawerPaperPop = 1.0;
    this.drawerTilt = this.drawerAnchorController.side === 'left' ? -0.10 : 0.10;
    const s = this.scale;
    this.emitParticle('sparkle', this.x - 24 * s, this.y - 102 * s);
    this.emitParticle('sparkle', this.x + 24 * s, this.y - 108 * s);
    this.emitParticle('sparkle', this.drawerAnchorController.x, this.drawerAnchorController.y - 46 * s);
  }

  public moveDrawerBoxManual(nextX: number, nextY: number): void {
    this.drawerAnchorController.moveManualTo(nextX, nextY, {
      width: this.width,
      height: this.height,
      floorY: this.floorY,
      scale: this.scale,
    });
  }

  private commitManualPetDropDrawerCheck(): void {
    const isDrawerVisible =
      this.visible &&
      (this.drawerPanelOpen || this.drawerFileCount > 0 || this.drawerDragOver || this.fileDropHover);
    this.drawerAnchorController.onManualPetDropCommitted({
      sessionId: this.manualPickupSessionId,
      petX: this.x,
      petY: this.y,
      floorY: this.floorY,
      scale: this.scale,
      width: this.width,
      height: this.height,
      isDrawerVisible,
      signpostAnchor: {
        x: this.signpostController.currentX,
        y: this.signpostController.currentY,
        scale: this.scale,
        visible: this.signpostController.visible,
        mode: this.signpostController.mode,
        side: this.signpostController.side,
      },
      houseX: this.house.x,
      houseVisible: this.house.visible,
    });
  }

  private stopPlayfulBehaviorsForFocus(): void {
    this.moveTargetX = null;
    if (this.hugPhase !== 'NONE') {
      this.cancelHugPose(true);
    }
    if (this.ballPlay.isActive() || this.kickBall.isActive() || this.ball.active) {
      this.commandDismissBall();
    }
    if (this.feedingPhase !== 'NONE' || this.feeding.hasActiveSeed()) {
      this.feeding.seeds = [];
      this.feedingPhase = 'NONE';
      this.feedingPhaseTime = 0;
    }
    if (['zoomies', 'walk', 'run', 'hide', 'peek', 'playBall', 'kickBall', 'eat'].includes(this.state)) {
      this.vx = 0;
      this.y = this.floorY;
      this.zoomies.stop();
      this.zoomiesOut = null;
      this.targetYaw = 0;
      this.transitionTo('idle', 2.5);
    }
  }

  private settleIntoFocusPersonality(): void {
    const busyUser =
      ['pickup', 'drag', 'fall', 'eat'].includes(this.state) ||
      FeedingManager.isSeedHeldPhase(this.feedingPhase);
    if (busyUser) {
      this.pendingFocusSettle = true;
      return;
    }
    this.pendingFocusSettle = false;
    this.vx = 0;
    this.moveTargetX = null;
    this.targetYaw = 0;

    if (this.breakPersonality === 'sleepy') {
      if (this.state !== 'sleep') {
        this.sleep.enterSleep(true);
        this.transitionTo('sleep', 9999);
      }
    } else {
      if (this.state === 'sleep' || this.state === 'hide' || this.state === 'peek') {
        this.sleep.exitSleep();
        this.transitionTo('wake', 0.65);
      } else if (this.state !== 'idle') {
        this.transitionTo('idle', 3.0);
      }
      this.studyClockCycleTimer = 7.5;
      this.studyPageFlipTimer = 4.5;
      this.quietGroomTimer = 18.0;
    }
  }

  private tryStartPendingBreakCue(): void {
    if (this.pendingBreakCue === 'none') return;
    const userBusy =
      ['pickup', 'drag', 'fall', 'eat'].includes(this.state) ||
      FeedingManager.isSeedHeldPhase(this.feedingPhase);
    if (userBusy) return;

    const cue = this.pendingBreakCue;
    this.pendingBreakCue = 'none';
    if (cue === 'focus_complete_stretch') {
      this.startBreakCue('focus_complete_stretch', 1.25);
    } else if (cue === 'break_start_hop') {
      this.startBreakCue('break_start_hop', 0.95);
    } else if (cue === 'break_complete_settle') {
      this.startBreakCue('break_complete_settle', 0.95);
    }
  }

  private startBreakCue(cue: BreakCueKind, durationSec: number): void {
    if (this.state === 'sleep' || this.state === 'hide' || this.state === 'peek') {
      this.sleep.exitSleep();
    }
    this.vx = 0;
    this.y = this.floorY;
    this.moveTargetX = null;
    this.targetYaw = 0;
    this.breakCue = cue;
    this.breakCueTimer = 0;
    this.breakCueDuration = durationSec;
    this.transitionTo('idle', Math.max(2.6, durationSec + 1.2));

    if (cue === 'focus_complete_stretch' || cue === 'break_start_hop') {
      this.emitParticle('sparkle', this.x, this.y - 118 * this.scale);
    } else if (cue === 'reminder_perk') {
      this.emitParticle('heart', this.x, this.y - 122 * this.scale);
    }
  }

  private scheduleBreakActivity(): void {
    this.breakActivityTimer = 4.6 + Math.random() * 3.8;
    const roll = Math.random();

    if (!this.breakBallUsed && !this.ballPlay.isActive() && roll < 0.22) {
      if (this.commandPlayBall()) {
        this.breakBallUsed = true;
        return;
      }
    }

    if (this.breakZoomiesUsed < 2 && roll >= 0.22 && roll < 0.40) {
      this.breakZoomiesUsed += 1;
      this.commandZoomies();
      return;
    }

    if (roll < 0.62) {
      // Stroll near house or explore room
      const margin = 90 * this.scale;
      const target =
        this.house.visible && Math.random() < 0.42
          ? clamp(this.house.x - 75 * this.scale, margin, this.width - margin)
          : clamp(margin + Math.random() * Math.max(80, this.width - margin * 2), margin, this.width - margin);
      this.moveTargetX = target;
      this.transitionTo('walk', 3.4);
      return;
    }

    if (roll < 0.76) {
      this.transitionTo('sniff', 2.4);
      return;
    }

    if (roll < 0.88) {
      this.transitionTo('groom', 2.6);
      return;
    }

    if (roll < 0.95) {
      this.transitionTo('lookAround', 2.4);
      return;
    }

    this.commandHideAtEdge();
  }

  // --- External Commands (Tray / House / UI) ---

  public commandFeedSeed(spawnNearHouse = true): void {
    if (this.isFocusPlayRestricted() || this.kickBall.isActive()) {
      return;
    }
    // Do not spawn multiple seeds from rapid repeated clicks or interrupt active eating
    if (this.feeding.hasActiveSeed() || this.feedingPhase !== 'NONE') {
      if (spawnNearHouse && this.house.visible) {
        this.house.bounce = Math.max(this.house.bounce, 0.45);
      }
      return;
    }

    // If Ponpon is asleep, leave it sleeping and let the seed remain visibly on the floor until waking naturally
    if (this.state !== 'sleep') {
      this.sleep.resetInactivity();
    }

    const sx =
      spawnNearHouse && this.house.visible
        ? clamp(this.house.x - 42 * this.scale, 40, this.width - 40)
        : clamp(this.x + (this.x < this.width * 0.5 ? 110 : -110) * this.scale, 40, this.width - 40);
    const sy =
      spawnNearHouse && this.house.visible
        ? this.house.y - 18 * this.scale
        : this.floorY - 48 * this.scale;
    const vx = spawnNearHouse && this.house.visible ? -42 * this.scale : 0;
    const vy = spawnNearHouse && this.house.visible ? -125 : -145;

    if (spawnNearHouse && this.house.visible) {
      this.house.bounce = 1.0;
    }
    this.feeding.spawnSeed(sx, sy, this.totalTime, vx, vy);
    this.enterFeedingPhase('SEED_SPAWNED', 0.35);
  }

  public commandNap(): void {
    this.interruptFeeding(false);
    if (this.kickBall.isActive()) {
      this.kickBall.cancelCleanly(this.ball);
      this.kickBallOut = null;
    }
    if (this.ballPlay.isActive()) {
      this.ballPlay.cancelCleanly();
      this.ballPlayOut = null;
      this.ball.active = false;
      this.ball.dragging = false;
    }
    this.moveTargetX = null;
    this.sleep.enterSleep(true);
    this.transitionTo('sleep', 9999);
  }

  public commandWake(): void {
    if (this.state === 'sleep' || this.state === 'hide' || this.state === 'peek') {
      this.sleep.exitSleep();
      this.transitionTo('wake', 0.8);
      this.targetYaw = 0;
    } else {
      this.sleep.resetInactivity();
      this.transitionTo('greet', 1.4);
      this.targetYaw = 0;
    }
  }

  public commandZoomies(rng?: () => number): void {
    if (this.isFocusPlayRestricted()) {
      return;
    }
    if (['eat', 'pickup', 'drag', 'fall'].includes(this.state) || FeedingManager.isSeedHeldPhase(this.feedingPhase)) {
      return;
    }
    if (this.kickBall.isActive()) {
      this.kickBall.cancelCleanly(this.ball);
      this.kickBallOut = null;
    }
    this.interruptFeeding(false);
    this.sleep.resetInactivity();
    if (this.state === 'sleep') {
      this.sleep.exitSleep();
    }
    this.y = this.floorY;
    this.vy = 0;
    this.zoomies.start({
      x: this.x,
      yaw: this.yaw,
      width: this.width,
      scale: this.scale,
      rng,
    });
    this.zoomiesOut = null;
    this.transitionTo('zoomies', this.zoomies.totalDuration + 2.5);
    this.emitParticle('sparkle', this.x, this.y - 105 * this.scale);
  }

  public commandHideAtEdge(side?: 'left' | 'right'): void {
    if (this.kickBall.isActive()) {
      this.kickBall.cancelCleanly(this.ball);
      this.kickBallOut = null;
    }
    this.sleep.resetInactivity();
    this.hideSide = side ?? (this.x < this.width * 0.5 ? 'left' : 'right');
    this.transitionTo('hide', 7.0);
  }

  public commandPlayBall(rng?: () => number): boolean {
    if (this.isFocusPlayRestricted() || this.kickBall.isActive()) {
      return false;
    }
    if (this.ballPlay.isActive()) {
      // Prevent duplicate ball spawns when session is already active
      return false;
    }
    this.sleep.resetInactivity();
    if (this.state === 'sleep' || this.state === 'hide' || this.state === 'peek') {
      this.sleep.exitSleep();
      this.transitionTo('idle', 1.2);
    }
    const started = this.ballPlay.startSession({
      petX: this.x,
      width: this.width,
      floorY: this.floorY,
      scale: this.scale,
      ball: this.ball,
      rng,
    });
    if (started) {
      this.ballPlayOut = null;
    }
    return started;
  }

  public getKickBallPhase(): KickBallPhase {
    return this.kickBall.phase;
  }

  public isBusyForIntervention(): boolean {
    return (
      !this.visible ||
      this.kickBall.isActive() ||
      this.feedingPhase !== 'NONE' ||
      this.hugPhase !== 'NONE' ||
      ['pickup', 'drag', 'fall', 'land', 'zoomies', 'pet', 'flinch', 'kickBall', 'eat'].includes(
        this.state
      )
    );
  }

  public commandAntiDistractionKickBall(rng?: () => number): boolean {
    if (this.isBusyForIntervention()) {
      return false;
    }
    return this.startKickBallInternal(rng);
  }

  public commandKickBall(rng?: () => number): boolean {
    if (this.isFocusPlayRestricted() || !this.visible || this.kickBall.isActive()) {
      return false;
    }
    return this.startKickBallInternal(rng);
  }

  private startKickBallInternal(rng?: () => number): boolean {
    if (this.ballPlay.isActive()) {
      this.ballPlay.cancelCleanly();
      this.ballPlayOut = null;
    }
    this.interruptFeeding(false);
    if (this.hugPhase !== 'NONE') {
      this.cancelHugPose(true);
    }
    this.sleep.resetInactivity();
    if (this.state === 'sleep' || this.state === 'hide' || this.state === 'peek') {
      this.sleep.exitSleep();
      this.transitionTo('idle', 1.2);
    }
    if (!['pickup', 'drag', 'fall'].includes(this.state)) {
      this.vx = 0;
      this.vy = 0;
      this.moveTargetX = null;
      this.y = this.floorY;
    }
    const started = this.kickBall.startSession({
      petX: this.x,
      width: this.width,
      height: this.height,
      floorY: this.floorY,
      scale: this.scale,
      ball: this.ball,
      rng,
    });
    if (started) {
      this.kickBallOut = null;
    }
    return started;
  }

  public commandDismissBall(): void {
    if (!this.ball.active && !this.ballPlay.isActive() && !this.kickBall.isActive()) return;
    this.ball.active = false;
    this.ball.dragging = false;
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ballPlay.cancelCleanly();
    this.ballPlayOut = null;
    this.kickBall.cancelCleanly(this.ball);
    this.kickBallOut = null;
    if (['playBall', 'kickBall', 'walk', 'run', 'hide', 'peek', 'sniff'].includes(this.state)) {
      this.vx = 0;
      this.moveTargetX = null;
      this.targetYaw = 0;
      this.transitionTo('lookAround', 1.5);
    }
  }

  // --- Pointer Interactions ---

  public onPointerMove(px: number, py: number, overPet: boolean): void {
    const prevX = this.cursorX;
    this.cursorX = px;
    this.cursorY = py;
    this.cursorInsidePet = overPet;

    if (!overPet) {
      this.firstArrivalHoverSec = 0;
      this.firstArrivalContactMovedPx = 0;
      this.firstArrivalLastPx = -1;
      this.firstArrivalLastPy = -1;
      this.firstArrivalLastMoveTime = this.totalTime;
    } else if (this.firstArrivalActive) {
      if (this.firstArrivalLastPx >= 0) {
        const dist = Math.hypot(px - this.firstArrivalLastPx, py - this.firstArrivalLastPy);
        const dtMove = Math.max(0.008, this.totalTime - this.firstArrivalLastMoveTime);
        const speedPxPerSec = dist / dtMove;
        if (speedPxPerSec < 760) {
          this.firstArrivalContactMovedPx += dist;
          if (this.firstArrivalContactMovedPx >= 14 * this.scale && this.firstArrivalHoverSec >= 0.08) {
            this.firstArrivalMeaningfulContact = true;
          }
        }
      }
      this.firstArrivalLastPx = px;
      this.firstArrivalLastPy = py;
      this.firstArrivalLastMoveTime = this.totalTime;
    }

    const inFocusQuiet = this.isInFocusQuietMode();
    const { shouldGreet } = this.interaction.notifyCursorActive();
    if (
      shouldGreet &&
      !inFocusQuiet &&
      this.state !== 'sleep' &&
      this.state !== 'pickup' &&
      this.state !== 'drag' &&
      this.state !== 'eat'
    ) {
      this.transitionTo('greet', 2.0);
      this.emitParticle('heart', this.x, this.y - 125 * this.scale);
    }

    if (this.ball.dragging && this.ball.active) {
      const r = this.ball.radiusPx * this.scale;
      const prevBx = this.ball.x;
      const prevBy = this.ball.y;
      const nextBx = clamp(px - this.ballDragOffsetX, r + 4, this.width - r - 4);
      const nextBy = clamp(py - this.ballDragOffsetY, r + 8, this.floorY);
      this.ball.x = nextBx;
      this.ball.y = nextBy;
      const instVx = (nextBx - prevBx) * 34;
      const instVy = (nextBy - prevBy) * 34;
      this.ballDragSmoothedVx = lerp(this.ballDragSmoothedVx, instVx, 0.32);
      this.ballDragSmoothedVy = lerp(this.ballDragSmoothedVy, instVy, 0.32);
      this.ballDragMovedPx += Math.hypot(nextBx - prevBx, nextBy - prevBy);
      this.ball.rotZ += (nextBx - prevBx) / Math.max(r, 8);
      this.ballPlay.notifyUserInteraction({ isDragging: true, ball: this.ball });
      this.sleep.resetInactivity();
      return;
    }

    if (this.feeding.getDraggedSeed()) {
      this.feeding.moveDraggedSeed(px, py);
      this.sleep.resetInactivity();
      return;
    }

    if (this.state === 'pickup' || this.state === 'drag') {
      this.transitionTo('drag', 999);
      const nextX = clamp(px - this.dragOffsetX, 24, this.width - 24);
      const nextY = clamp(py - this.dragOffsetY, 65 * this.scale, this.floorY);
      const instVx = (nextX - this.x) * 30;
      this.dragSmoothedVx = lerp(this.dragSmoothedVx, instVx, 0.25);
      this.x = nextX;
      this.y = nextY;
      if (this.activeManualPickup && Math.hypot(nextX - this.manualPickupStartX, nextY - this.manualPickupStartY) >= 4) {
        this.manualPickupDragged = true;
      }
      this.sleep.resetInactivity();
      return;
    }

    const zoneEval = this.interaction.evaluatePointer({
      px,
      py,
      overPet,
      petX: this.x,
      petY: this.y,
      petYaw: this.yaw,
      petScale: this.scale,
      pose: this.pose,
      totalTime: this.totalTime,
    });

    if (this.state === 'sleep') {
      if (inFocusQuiet) {
        // Restrained petting response while sleeping in focus: emit occasional warm heart without waking out of focus
        if (overPet && zoneEval.isPetting && zoneEval.emitHeart) {
          this.emitParticle('heart', this.x + (Math.random() - 0.5) * 20, this.y - 82 * this.scale);
        }
        return;
      }
      if (overPet && (zoneEval.shouldTriggerHug || zoneEval.isPetting)) {
        this.sleep.resetInactivity();
        this.pendingHugAfterWake = zoneEval.zone === 'chestBelly';
        this.interaction.resetHugAccumulators();
        this.transitionTo('wake', 0.9);
      }
      return;
    }

    if (this.state === 'wake') {
      if (
        !inFocusQuiet &&
        this.pendingHugAfterWake &&
        this.stateTime >= 0.72 &&
        (zoneEval.isNearChestBelly || zoneEval.shouldTriggerHug)
      ) {
        this.sleep.resetInactivity();
        this.pendingHugAfterWake = false;
        this.startHugAffection();
      }
      return;
    }

    const hugBlocked =
      inFocusQuiet ||
      [
        'sleep',
        'wake',
        'eat',
        'zoomies',
        'pickup',
        'drag',
        'fall',
        'land',
        'hide',
        'peek',
        'flinch',
        'groom',
        'kickBall',
        'playBall',
      ].includes(this.state) ||
      this.feedingPhase !== 'NONE' ||
      FeedingManager.isSeedHeldPhase(this.feedingPhase) ||
      this.kickBall.isActive() ||
      (this.ballPlay.isActive() && !this.ballPlay.isCommittedToEdgeExit());

    if (!hugBlocked && this.hugPhase !== 'NONE') {
      if (zoneEval.isNearChestBelly && (zoneEval.zone === 'chestBelly' || zoneEval.zone === 'none')) {
        this.sleep.resetInactivity();
        this.petRegion = 'chestBelly';
        if (zoneEval.isChestBellyRubbing) {
          this.hugRubbingTimer = 0.45;
        }
        if (this.hugPhase === 'HOLD_POSE' && zoneEval.isChestBellyRubbing) {
          this.hugVariationSeed += 1.23;
          this.enterHugPhase('AFFECTIONATE_WIGGLE', 3.0);
        } else if (
          (this.hugPhase === 'LOWER_FOREPAWS' || this.hugPhase === 'RETURN_TO_IDLE') &&
          (zoneEval.shouldTriggerHug || zoneEval.isChestBellyRubbing)
        ) {
          this.enterHugPhase('RAISE_FOREPAWS', 0.28);
        }
        if (zoneEval.isChestBellyRubbing && zoneEval.emitHeart) {
          this.emitParticle('heart', this.x + (Math.random() - 0.5) * 28, this.y - 125 * this.scale);
        }
      } else if (
        overPet &&
        zoneEval.isPetting &&
        (zoneEval.zone === 'head' || zoneEval.zone === 'back' || zoneEval.zone === 'side')
      ) {
        this.sleep.resetInactivity();
        this.petRegion = zoneEval.zone;
        if (
          this.hugPhase === 'NOTICE_AFFECTION' ||
          this.hugPhase === 'RAISE_FOREPAWS' ||
          this.hugPhase === 'OPEN_HUG_POSE' ||
          this.hugPhase === 'AFFECTIONATE_WIGGLE' ||
          this.hugPhase === 'HOLD_POSE'
        ) {
          this.enterHugPhase('LOWER_FOREPAWS', 0.42);
        }
        if (zoneEval.emitHeart) {
          this.emitParticle('heart', this.x + (Math.random() - 0.5) * 28, this.y - 125 * this.scale);
        }
      }
      return;
    }

    if (!hugBlocked && zoneEval.shouldTriggerHug && this.feedingPhase === 'NONE') {
      this.sleep.resetInactivity();
      this.hugRubbingTimer = zoneEval.isChestBellyRubbing ? 0.45 : 0;
      this.startHugAffection();
      if (zoneEval.isChestBellyRubbing && zoneEval.emitHeart) {
        this.emitParticle('heart', this.x + (Math.random() - 0.5) * 28, this.y - 125 * this.scale);
      }
      return;
    }

    if (overPet && Math.abs(px - prevX) + Math.abs(py - this.cursorY) > 0.5) {
      if (zoneEval.isPetting) {
        this.sleep.resetInactivity();
        if (this.state !== 'eat' && this.state !== 'zoomies') {
          this.petRegion = zoneEval.zone !== 'none' ? zoneEval.zone : 'head';
          this.transitionTo('pet', 1.2);
          if (zoneEval.emitHeart) {
            this.emitParticle('heart', this.x + (Math.random() - 0.5) * 28, this.y - 125 * this.scale);
          }
        }
      }
    }
  }

  public onPointerDown(px: number, py: number, overPet: boolean): 'pet' | 'seed' | 'ball' | 'none' {
    this.sleep.resetInactivity();

    const seed = this.feeding.findSeedAt(px, py, this.scale);
    if (seed) {
      this.feeding.startDraggingSeed(seed.id);
      return 'seed';
    }

    if (overPet) {
      if (this.firstArrivalActive) {
        this.firstArrivalMeaningfulContact = true;
      }
      const wasProtectedState = ['sleep', 'eat', 'pickup', 'drag', 'fall'].includes(this.state);

      // Wake or exit hiding on interaction
      if (this.state === 'sleep' || this.state === 'hide' || this.state === 'peek') {
        if (this.state === 'sleep') {
          this.interaction.resetClicks();
        }
        this.transitionTo('wake', 0.65);
      }

      if (this.state === 'eat') {
        // Allow picking up Ponpon even while eating, resolving feeding gracefully
        this.interaction.resetClicks();
        this.interruptFeeding(true);
        this.dragOffsetX = px - this.x;
        this.dragOffsetY = py - this.y;
        this.dragSmoothedVx = 0;
        this.activeManualPickup = true;
        this.manualDropPendingLand = false;
        this.manualPickupDragged = false;
        this.manualPickupStartX = this.x;
        this.manualPickupStartY = this.y;
        this.manualPickupSessionId += 1;
        this.transitionTo('pickup', 0.3);
        this.eyes.triggerStartle();
        this.squashVel = -1.8;
        return 'pet';
      }

      if (wasProtectedState) {
        this.interaction.resetClicks();
        return 'pet';
      }

      const clickType = this.interaction.registerClick(this.totalTime);
      if (clickType === 'triple' && !this.isFocusPlayRestricted()) {
        this.commandZoomies();
        return 'pet';
      }

      // Picking up during noticing/approaching/inspecting safely pauses feeding
      if (this.feedingPhase !== 'NONE') {
        this.interruptFeeding(false);
      }
      if (this.hugPhase !== 'NONE') {
        this.cancelHugPose(true);
      }

      // Prepare for potential pickup/drag
      this.dragOffsetX = px - this.x;
      this.dragOffsetY = py - this.y;
      this.dragSmoothedVx = 0;
      this.activeManualPickup = true;
      this.manualDropPendingLand = false;
      this.manualPickupDragged = false;
      this.manualPickupStartX = this.x;
      this.manualPickupStartY = this.y;
      this.manualPickupSessionId += 1;
      this.transitionTo('pickup', 0.3);
      this.eyes.triggerStartle();
      this.squashVel = -1.8;
      return 'pet';
    }

    // Check interactive ball pickup / drag / nudge (disabled during Kick the Ball foreground flight)
    if (this.ball.active && !this.kickBall.isActive() && !this.ballPlay.isCommittedToEdgeExit()) {
      const r = this.ball.radiusPx * this.scale;
      const dx = px - this.ball.x;
      const dy = py - (this.ball.y - r);
      if (Math.hypot(dx, dy) <= r * 1.7) {
        this.ball.dragging = true;
        this.ball.vx = 0;
        this.ball.vy = 0;
        this.ballDragOffsetX = px - this.ball.x;
        this.ballDragOffsetY = py - this.ball.y;
        this.ballDragSmoothedVx = 0;
        this.ballDragSmoothedVy = 0;
        this.ballDragMovedPx = 0;
        this.ballPlay.notifyUserInteraction({ isDragging: true, ball: this.ball });
        return 'ball';
      }
    }

    return 'none';
  }

  public onPointerUp(): void {
    if (this.ball.dragging) {
      this.ball.dragging = false;
      if (this.ball.active) {
        if (this.ballDragMovedPx > 6) {
          this.ball.vx = clamp(this.ballDragSmoothedVx * 0.62, -740, 740);
          this.ball.vy = clamp(this.ballDragSmoothedVy * 0.45, -620, 220);
        } else {
          const dx = this.cursorX - this.ball.x;
          this.ball.vx = (dx >= 0 ? -1 : 1) * 240;
          this.ball.vy = -190;
        }
        this.ballPlay.notifyUserInteraction({ isDragging: false, ball: this.ball });
      }
      return;
    }

    if (this.feeding.getDraggedSeed()) {
      this.feeding.releaseDraggedSeed(this.floorY);
      return;
    }

    if (this.state === 'pickup' || this.state === 'drag') {
      const movedDuringDrag =
        this.manualPickupDragged ||
        Math.hypot(this.x - this.manualPickupStartX, this.y - this.manualPickupStartY) >= 6;
      const wasManual = this.activeManualPickup && movedDuringDrag;
      this.activeManualPickup = false;

      // If released immediately near floor without dragging high -> brief flinch!
      if (this.state === 'pickup' && this.stateTime < 0.22 && Math.abs(this.y - this.floorY) < 12) {
        this.manualDropPendingLand = false;
        this.y = this.floorY;
        this.transitionTo('flinch', 0.45);
        this.eyes.triggerStartle();
        this.squashVel = 2.8;
      } else if (this.y < this.floorY - 4) {
        this.manualDropPendingLand = wasManual;
        this.vx = clamp(this.dragSmoothedVx * 0.35, -360, 360);
        this.vy = 0;
        this.transitionTo('fall', 5.0);
      } else {
        this.manualDropPendingLand = false;
        this.y = this.floorY;
        this.transitionTo('land', 0.42);
        this.squashVel = 3.2;
        if (wasManual) {
          this.commitManualPetDropDrawerCheck();
        }
      }
    }
  }

  // --- Main Deterministic Simulation Step ---

  public update(rawDt: number): WorldSnapshot {
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
    this.totalTime += dt;
    this.stateTime += dt;
    this.cursorApproachCooldown = Math.max(0, this.cursorApproachCooldown - dt);
    this.hugRubbingTimer = Math.max(0, this.hugRubbingTimer - dt);
    this.house.bounce = Math.max(0, this.house.bounce - dt * 3.8);

    this.interaction.tick(dt);
    if (this.firstArrivalActive && this.cursorInsidePet && this.visible) {
      this.firstArrivalHoverSec += dt;
      if (this.firstArrivalHoverSec >= 0.22) {
        this.firstArrivalMeaningfulContact = true;
      }
    }
    this.feeding.updatePhysics(dt, this.floorY, this.width, this.scale);
    if (!this.kickBall.isActive()) {
      this.updateBallPhysics(dt);
    }
    this.updateParticles(dt);

    const isPickedState = this.state === 'pickup' || this.state === 'drag';
    if (isPickedState) {
      this.dragSmoothedVx *= Math.exp(-8.5 * dt);
    }

    // Gentle squash & stretch spring recovery (subtle ~5.5% volume-preserving stretch while suspended)
    if (this.state === 'zoomies' && this.zoomiesOut) {
      this.squashVal = lerp(this.squashVal, this.zoomiesOut.squash, smoothFactor(16, dt));
      this.squashVel = 0;
    } else {
      const targetSquash = isPickedState ? -0.055 - 0.010 * Math.sin(this.totalTime * 6.5) : 0;
      const springF = -78 * (this.squashVal - targetSquash) - 13 * this.squashVel;
      this.squashVel += springF * dt;
      this.squashVal = clamp(this.squashVal + this.squashVel * dt, -0.14, 0.16);
    }

    // Priority check: Explicit Feeding State Machine (respects sleep, drag, zoomies, fall, and active kickBall)
    const targetSeed = this.feeding.getActiveTargetSeed();
    const feedingBlockedByState =
      this.kickBall.isActive() ||
      ['sleep', 'pickup', 'drag', 'fall', 'land', 'zoomies', 'pet', 'flinch', 'kickBall'].includes(
        this.state
      );
    const ballBlockedByState = ['sleep', 'pickup', 'drag', 'fall', 'land', 'zoomies', 'pet', 'flinch'].includes(
      this.state
    );

    if (!feedingBlockedByState && !this.isFocusPlayRestricted() && (this.feedingPhase !== 'NONE' || targetSeed)) {
      if (this.feedingPhase === 'NONE' && targetSeed) {
        this.enterFeedingPhase('SEED_SPAWNED', 0.25);
      }
      if (this.state === 'hide' || this.state === 'peek') {
        this.transitionTo('wake', 0.45);
      } else {
        this.runFeedingStateMachine(dt, targetSeed);
      }
    } else if (this.kickBall.isActive()) {
      if (ballBlockedByState) {
        this.kickBallOut = this.kickBall.step(dt, {
          petX: this.x,
          petY: this.y,
          petYaw: this.yaw,
          floorY: this.floorY,
          width: this.width,
          height: this.height,
          scale: this.scale,
          ball: this.ball,
          suspendedByUser: true,
        });
        this.updateStateBehavior(dt);
      } else {
        this.runKickBallBehavior(dt);
      }
    } else if (this.ballPlay.isActive()) {
      this.kickBallOut = null;
      if (ballBlockedByState) {
        // Keep ball timer/physics clean while Ponpon is held/sleeping/zoomies
        this.ballPlayOut = this.ballPlay.step(dt, {
          petX: this.x,
          petY: this.y,
          petYaw: this.yaw,
          floorY: this.floorY,
          width: this.width,
          scale: this.scale,
          ball: this.ball,
          suspendedByUser: true,
        });
        this.updateStateBehavior(dt);
      } else {
        this.runBallPlayBehavior(dt);
      }
    } else {
      this.ballPlayOut = null;
      this.kickBallOut = null;
      this.updateStateBehavior(dt);
    }

    if (this.state === 'pet' && this.hugPhase !== 'NONE') {
      this.runHugStateMachine(dt);
    }

    if (this.fileDropReactionTimer > 0) {
      this.fileDropReactionTimer = Math.max(0, this.fileDropReactionTimer - dt);
    }

    // Update Study Buddy prop transitions, Focus settling, and Break cues
    const inFocusQuiet = this.isInFocusQuietMode();
    if (this.pendingFocusSettle && inFocusQuiet) {
      this.settleIntoFocusPersonality();
    }
    if (this.pendingBreakCue !== 'none') {
      this.tryStartPendingBreakCue();
    }

    if (this.breakCue !== 'none') {
      this.breakCueTimer += dt;
      if (this.breakCue === 'break_start_hop') {
        const hopU = clamp(this.breakCueTimer / Math.max(0.2, this.breakCueDuration), 0, 1);
        const hopSin = hopU > 0.35 && hopU < 0.85 ? Math.sin(((hopU - 0.35) / 0.5) * Math.PI) : 0;
        if (!['pickup', 'drag', 'fall'].includes(this.state)) {
          this.y = this.floorY - hopSin * 16 * this.scale;
        }
      }
      if (this.breakCueTimer >= this.breakCueDuration) {
        const finishedCue = this.breakCue;
        this.breakCue = 'none';
        this.breakCueTimer = 0;
        if (!['pickup', 'drag', 'fall'].includes(this.state)) {
          this.y = this.floorY;
        }
        if (finishedCue === 'focus_complete_stretch') {
          this.transitionTo('greet', 1.6);
        }
      }
    }

    const showStudyProps =
      this.breakActive &&
      this.breakPhase === 'focus' &&
      this.breakPersonality === 'study' &&
      ['idle', 'pet', 'lookAround', 'wake'].includes(this.state) &&
      this.feedingPhase === 'NONE' &&
      this.breakCue === 'none';

    if (showStudyProps) {
      this.studyPropAmount = lerp(this.studyPropAmount, 1, smoothFactor(5.5, dt));
      if (!this.breakPaused) {
        this.studyClockCycleTimer -= dt;
        if (this.studyClockCycleTimer <= 0) {
          this.studyClockCycleTimer = 14.5;
        }
        const inClockGlance = this.studyClockCycleTimer > 12.6;
        this.studyClockGlance = lerp(this.studyClockGlance, inClockGlance ? 1 : 0, smoothFactor(5.0, dt));

        this.studyPageFlipTimer -= dt;
        if (this.studyPageFlipTimer <= 0) {
          this.studyPageFlipTimer = 9.5;
          this.studyPageFlip = 0.001;
        }
        if (this.studyPageFlip > 0) {
          this.studyPageFlip += dt * 1.45;
          if (this.studyPageFlip >= 1) {
            this.studyPageFlip = 0;
          }
        }
      } else {
        this.studyClockGlance = lerp(this.studyClockGlance, 0, smoothFactor(5.0, dt));
      }
    } else {
      this.studyPropAmount = Math.max(0, this.studyPropAmount - dt * 3.8);
      this.studyClockGlance = 0;
      this.studyPageFlip = 0;
    }

    // Check 75s inactivity auto-sleep (respect Focus personalities & Break states)
    const blockAutoSleepByBreak =
      this.breakActive &&
      (this.breakPhase !== 'idle' && !(this.breakPhase === 'focus' && this.breakPersonality === 'sleepy'));
    const canAutoSleep =
      !this.firstArrivalActive &&
      !blockAutoSleepByBreak &&
      ['idle', 'sniff', 'lookAround', 'groom'].includes(this.state) &&
      this.feedingPhase === 'NONE' &&
      !this.ballPlay.isActive() &&
      !this.kickBall.isActive();
    if (this.sleep.tickAwake(dt, canAutoSleep)) {
      this.sleep.enterSleep(false);
      this.transitionTo('sleep', 9999);
    }

    if (this.state === 'sleep') {
      const targetNest = this.stateTime > 0.12 ? clamp((this.stateTime - 0.12) / 0.72, 0, 1) : 0;
      this.sleepNestAmount = lerp(this.sleepNestAmount, targetNest, smoothFactor(5.8, dt));
      this.sleepNestHoldTimer = 0.24;
    } else if (this.state === 'wake' && this.sleepNestAmount > 0.001) {
      if (this.sleepNestHoldTimer > 0) {
        this.sleepNestHoldTimer = Math.max(0, this.sleepNestHoldTimer - dt);
      } else {
        this.sleepNestAmount = Math.max(0, this.sleepNestAmount - dt * 1.65);
      }
    } else if (this.sleepNestAmount > 0) {
      this.sleepNestAmount = Math.max(0, this.sleepNestAmount - dt * 3.5);
    }

    // Update 3D Pose & Orientation
    this.updatePoseAndOrientation(dt);

    const activeLooseSeed = this.feeding.seeds.find(
      (s) => s.state !== 'consumed' && !FeedingManager.isSeedHeldPhase(this.feedingPhase)
    );
    const seedInFront = Boolean(
      activeLooseSeed &&
        (activeLooseSeed.dragging || Math.abs(activeLooseSeed.x - this.x) < 130 * this.scale)
    );

    const ballInFront = this.kickBall.isActive()
      ? Boolean(this.ball.active && (this.ball.inFront ?? true))
      : Boolean(
          this.ball.active &&
            (this.ball.dragging ||
              Math.abs(this.ball.x - this.x) < (this.ball.radiusPx + 66) * this.scale)
        );

    const signpostAnchor = this.signpostController.step({
      dt,
      petX: this.x,
      petY: this.y,
      floorY: this.floorY,
      vx: this.vx,
      scale: this.scale,
      width: this.width,
      visible: this.visible,
      state: this.state,
      feedingPhase: this.feedingPhase,
      houseX: this.house.x,
      houseVisible: this.house.visible,
      breakActive: this.breakActive,
      breakPhase: this.breakPhase,
      floatingTimerEnabled: this.breakFloatingTimerEnabled,
      ballActive: this.ball.active || this.ballPlay.isActive() || this.kickBall.isActive(),
    });

    // Update 3D File Drawer miniature cabinet placement (stationary in screen space except after committed pet drop)
    const drawerDesired =
      this.visible &&
      (this.drawerPanelOpen || this.drawerFileCount > 0 || this.drawerDragOver || this.fileDropHover);
    const prevVis = this.drawerVisAmt;
    if (drawerDesired !== this.drawerWasDesired) {
      this.drawerVisProgress = drawerDesired
        ? 1 - Math.pow(Math.max(0, 1 - this.drawerVisAmt), 1 / 2.35)
        : Math.pow(Math.max(0, this.drawerVisAmt), 1 / 2.35);
      this.drawerWasDesired = drawerDesired;
    }
    if (drawerDesired) {
      this.drawerVisProgress = Math.min(1, this.drawerVisProgress + dt / 0.28);
      this.drawerVisAmt = 1 - Math.pow(1 - this.drawerVisProgress, 2.35);
    } else {
      this.drawerVisProgress = Math.max(0, this.drawerVisProgress - dt / 0.28);
      this.drawerVisAmt = Math.pow(this.drawerVisProgress, 2.35);
    }
    if (drawerDesired && prevVis < 0.05 && this.drawerVisAmt >= 0.05) {
      this.drawerBounceVel = Math.max(this.drawerBounceVel, 2.2);
    }
    if (!drawerDesired && this.drawerVisAmt < 0.008) {
      this.drawerVisAmt = 0;
      this.drawerVisProgress = 0;
    }

    const anchorRes = this.drawerAnchorController.step({
      dt,
      desiredVisible: drawerDesired,
      petX: this.x,
      petY: this.y,
      floorY: this.floorY,
      scale: this.scale,
      width: this.width,
      height: this.height,
      signpostAnchor,
      houseX: this.house.x,
      houseVisible: this.house.visible,
    });
    if (this.drawerAnchorController.consumeJustAppearedBounce()) {
      this.drawerBounceVel = Math.max(this.drawerBounceVel, 2.1);
    }

    if (this.drawerDropWave > 0) {
      this.drawerDropWave = Math.max(0, this.drawerDropWave - dt * 1.15);
    }
    if (this.drawerPaperPop > 0) {
      this.drawerPaperPop = Math.max(0, this.drawerPaperPop - dt * 1.9);
    }

    const activeHover = this.drawerDragOver || this.fileDropHover;
    const dropWaveOpen =
      this.drawerDropWave > 0.04 ? Math.sin(Math.min(1, this.drawerDropWave) * Math.PI) * 0.92 : 0;
    const targetOpen = this.drawerPanelOpen
      ? 1.0
      : activeHover
      ? 0.82
      : dropWaveOpen > 0.02
      ? dropWaveOpen
      : this.drawerBoxHovered
      ? 0.24
      : 0.0;

    const openForce = -150 * (this.drawerOpenAmt - targetOpen) - 16.5 * this.drawerOpenVel;
    this.drawerOpenVel += openForce * dt;
    this.drawerOpenAmt = clamp(this.drawerOpenAmt + this.drawerOpenVel * dt, 0, 1.16);

    const targetHover = activeHover ? 1.0 : this.drawerBoxHovered ? 0.45 : 0.0;
    this.drawerHoverAmt = lerp(this.drawerHoverAmt, targetHover, smoothFactor(14, dt));

    const bounceForce = -185 * this.drawerBounceAmt - 13.5 * this.drawerBounceVel;
    this.drawerBounceVel += bounceForce * dt;
    this.drawerBounceAmt = clamp(this.drawerBounceAmt + this.drawerBounceVel * dt, -0.22, 0.28);

    const targetTilt = activeHover
      ? (anchorRes.side === 'left' ? -0.045 : 0.045) + Math.sin(this.totalTime * 5.0) * 0.025
      : 0;
    this.drawerTilt = lerp(this.drawerTilt, targetTilt, smoothFactor(11, dt));

    const combinedDrawerVis = this.drawerVisAmt * anchorRes.transitionOpacity;
    const drawerBox: DrawerBoxSnapshot = {
      visible: combinedDrawerVis > 0.015 || anchorRes.repositionPhase !== 'idle',
      visibilityAmt: combinedDrawerVis,
      x: anchorRes.x,
      y: anchorRes.y,
      side: anchorRes.side,
      scale: anchorRes.scale,
      openAmount: this.drawerOpenAmt,
      hoverAmount: this.drawerHoverAmt,
      bounceAmount: this.drawerBounceAmt,
      tilt: this.drawerTilt,
      fileCount: this.drawerFileCount,
      paperPop: this.drawerPaperPop,
      repositionPhase: anchorRes.repositionPhase,
      transitionOpacity: anchorRes.transitionOpacity,
      manualMoved: anchorRes.manualMoved,
    };

    return {
      width: this.width,
      height: this.height,
      floorY: this.floorY,
      scale: this.scale,
      totalTime: this.totalTime,
      state: this.state,
      stateTime: this.stateTime,
      x: this.x,
      y: this.y,
      yaw: this.yaw,
      tilt: this.tilt,
      pitch: this.pitch,
      visible: this.visible,
      pose: this.pose,
      house: { ...this.house },
      ball: { ...this.ball },
      feeding: this.feeding,
      feedingPhase: this.feedingPhase,
      ballSessionPhase: this.ballPlay.phase,
      kickBallPhase: this.kickBall.phase,
      ballGlassImpact: { ...this.kickBall.glassImpactPulse },
      hugPhase: this.hugPhase,
      petRegion: this.petRegion,
      attentionStage: this.attentionStage,
      particles: this.particles,
      sleepInactivitySec: this.sleep.inactivitySec,
      sleepNestAmount: this.sleepNestAmount,
      seedInFront,
      ballInFront,
      breakActive: this.breakActive,
      breakPhase: this.breakPhase,
      breakPaused: this.breakPaused,
      breakPersonality: this.breakPersonality,
      studyPropAmount: this.studyPropAmount,
      studyClockGlance: this.studyClockGlance,
      studyPageFlip: this.studyPageFlip,
      breakCue: this.breakCue,
      signpostAnchor,
      drawerBox,
    };
  }

  private enterHugPhase(phase: HugAffectionPhase, durationSec: number): void {
    this.hugPhase = phase;
    this.hugPhaseTime = 0;
    this.hugPhaseDuration = durationSec;
  }

  public startHugAffection(): void {
    this.vx = 0;
    this.moveTargetX = null;
    this.targetYaw = this.yaw; // Never spin body root to face cursor
    this.petRegion = 'chestBelly';
    this.hugWiggleTime = 0;
    this.hugVariationSeed += 0.73;
    this.transitionTo('pet', 8.0);
    this.enterHugPhase('NOTICE_AFFECTION', 0.30);
  }

  public cancelHugPose(applyCooldown = true): void {
    if (this.hugPhase === 'NONE') return;
    this.hugPhase = 'NONE';
    this.hugPhaseTime = 0;
    this.hugPhaseDuration = 0;
    this.hugRubbingTimer = 0;
    this.petRegion = 'none';
    if (applyCooldown) {
      this.interaction.startHugCooldown(PONPON_CONFIG.HUG_COOLDOWN_SEC);
      this.interaction.lockHugUntilExit();
    }
  }

  private runHugStateMachine(dt: number): void {
    this.hugPhaseTime += dt;
    if (
      this.hugPhase === 'NOTICE_AFFECTION' ||
      this.hugPhase === 'RAISE_FOREPAWS' ||
      this.hugPhase === 'OPEN_HUG_POSE' ||
      this.hugPhase === 'AFFECTIONATE_WIGGLE'
    ) {
      this.hugWiggleTime += dt;
    }

    switch (this.hugPhase) {
      case 'NOTICE_AFFECTION':
        if (this.hugPhaseTime >= this.hugPhaseDuration) {
          this.enterHugPhase('RAISE_FOREPAWS', 0.28);
        }
        break;

      case 'RAISE_FOREPAWS':
        if (this.hugPhaseTime >= this.hugPhaseDuration) {
          this.enterHugPhase('OPEN_HUG_POSE', 0.28);
        }
        break;

      case 'OPEN_HUG_POSE':
        if (this.hugPhaseTime >= this.hugPhaseDuration) {
          this.enterHugPhase('AFFECTIONATE_WIGGLE', this.hugRubbingTimer > 0 ? 3.0 : 1.8);
        }
        break;

      case 'AFFECTIONATE_WIGGLE': {
        const awaySec = this.interaction.getChestAwaySec();
        const minWiggleSec = this.hugRubbingTimer > 0 ? 0.75 : 0.45;
        if ((this.hugPhaseTime >= minWiggleSec && awaySec >= 0.36) || this.hugPhaseTime >= this.hugPhaseDuration) {
          this.enterHugPhase('HOLD_POSE', 0.65);
        }
        break;
      }

      case 'HOLD_POSE':
        if (this.hugPhaseTime >= this.hugPhaseDuration) {
          this.enterHugPhase('LOWER_FOREPAWS', 0.48);
        }
        break;

      case 'LOWER_FOREPAWS':
        if (this.hugPhaseTime >= this.hugPhaseDuration) {
          if (
            this.petRegion !== 'chestBelly' &&
            this.petRegion !== 'none' &&
            this.interaction.isActivelyPetting()
          ) {
            this.hugPhase = 'NONE';
            this.hugPhaseTime = 0;
            this.hugRubbingTimer = 0;
            this.interaction.startHugCooldown(1.8);
            this.stateTime = 0;
            this.stateDuration = 1.2;
          } else {
            this.enterHugPhase('RETURN_TO_IDLE', 0.24);
          }
        }
        break;

      case 'RETURN_TO_IDLE':
        if (this.hugPhaseTime >= this.hugPhaseDuration) {
          this.hugPhase = 'NONE';
          this.hugPhaseTime = 0;
          this.hugRubbingTimer = 0;
          this.petRegion = 'none';
          this.interaction.startHugCooldown(PONPON_CONFIG.HUG_COOLDOWN_SEC);
          this.interaction.lockHugUntilExit();
          this.transitionTo('idle', 2.6);
        }
        break;

      default:
        break;
    }
  }

  private runBallPlayBehavior(dt: number): void {
    const out = this.ballPlay.step(dt, {
      petX: this.x,
      petY: this.y,
      petYaw: this.yaw,
      floorY: this.floorY,
      width: this.width,
      scale: this.scale,
      ball: this.ball,
      suspendedByUser: false,
    });
    this.ballPlayOut = out;

    if (out.emitSparkle) {
      this.emitParticle('sparkle', this.ball.x, this.ball.y - 24 * this.scale);
    }
    if (out.emitHeart) {
      this.emitParticle('heart', this.x, this.y - 122 * this.scale);
    }

    if (out.finishedToIdle) {
      this.vx = 0;
      this.y = this.floorY;
      this.targetYaw = 0;
      this.ballPlayOut = null;
      this.transitionTo('idle', 2.8);
      return;
    }

    if (out.phase === 'HIDE') {
      this.hideSide = this.ballPlay.exitSide;
    }

    if (this.state !== out.desiredPetState) {
      this.transitionTo(out.desiredPetState, 12.0);
    }

    if (out.targetYaw !== null) {
      this.targetYaw = out.targetYaw;
    }

    // Apply playful mini-hop offset or grounded locomotion
    if (out.ballHopOffsetY < 0) {
      this.y = this.floorY + out.ballHopOffsetY;
    } else if (this.state !== 'pickup' && this.state !== 'drag' && this.state !== 'fall') {
      this.y = this.floorY;
    }

    if (out.phase === 'HIDE' && out.moveTargetX !== null) {
      // Smoothly slide from peek stance into edge hiding tuck without teleporting
      this.vx = 0;
      this.x = lerp(this.x, out.moveTargetX, smoothFactor(5.2, dt));
    } else if (
      out.moveTargetX !== null &&
      (out.desiredPetState === 'walk' || out.desiredPetState === 'run' || out.desiredPetState === 'playBall')
    ) {
      const rem = out.moveTargetX - this.x;
      if (Math.abs(rem) > 4) {
        const dir = rem >= 0 ? 1 : -1;
        const walkYaw = dir > 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
        const turnErr = Math.abs(normalizeAngle(walkYaw - this.yaw));
        const turnSlow = clamp(Math.cos(turnErr * 0.65), 0.12, 1.0);
        const distEase = clamp(Math.abs(rem) / (26 * this.scale), 0.32, 1.0);
        const desiredVx = dir * out.moveSpeedPx * turnSlow * distEase * this.getQuadrupedReadyFactor();
        this.vx = lerp(this.vx, desiredVx, smoothFactor(10.5, dt));
        const minClamp = out.phase === 'CHASE_EDGE' ? -42 * this.scale : 22;
        const maxClamp = out.phase === 'CHASE_EDGE' ? this.width + 42 * this.scale : this.width - 22;
        this.x = clamp(this.x + this.vx * dt, minClamp, maxClamp);
        this.advanceGaitPhase(dt, Math.max(Math.abs(this.vx), turnErr > 0.35 ? 55 * this.scale : 0), out.isRunning);
      } else {
        this.vx = lerp(this.vx, 0, smoothFactor(14.0, dt));
      }
    } else {
      this.vx = lerp(this.vx, 0, smoothFactor(12.0, dt));
    }
  }

  private runKickBallBehavior(dt: number): void {
    const out = this.kickBall.step(dt, {
      petX: this.x,
      petY: this.y,
      petYaw: this.yaw,
      floorY: this.floorY,
      width: this.width,
      height: this.height,
      scale: this.scale,
      ball: this.ball,
      suspendedByUser: false,
    });
    this.kickBallOut = out;

    if (out.emitSparkle) {
      this.emitParticle('sparkle', out.sparkleX, out.sparkleY);
    }
    if (out.emitHeart) {
      this.emitParticle('heart', this.x, this.y - 122 * this.scale);
    }

    if (out.finishedToIdle) {
      this.vx = 0;
      this.y = this.floorY;
      this.targetYaw = 0;
      this.kickBallOut = null;
      this.transitionTo('idle', 2.8);
      return;
    }

    if (this.state !== out.desiredPetState) {
      this.transitionTo(out.desiredPetState, 12.0);
    }

    if (out.targetYaw !== null) {
      this.targetYaw = out.targetYaw;
    }

    if (this.state !== 'pickup' && this.state !== 'drag' && this.state !== 'fall') {
      this.y = this.floorY;
    }

    if (out.moveTargetX !== null && out.desiredPetState === 'walk') {
      const rem = out.moveTargetX - this.x;
      if (Math.abs(rem) > 4) {
        const dir = rem >= 0 ? 1 : -1;
        const walkYaw = dir > 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
        const turnErr = Math.abs(normalizeAngle(walkYaw - this.yaw));
        const turnSlow = clamp(Math.cos(turnErr * 0.65), 0.16, 1.0);
        const distEase = clamp(Math.abs(rem) / (26 * this.scale), 0.34, 1.0);
        const desiredVx = dir * out.moveSpeedPx * turnSlow * distEase * this.getQuadrupedReadyFactor();
        this.vx = lerp(this.vx, desiredVx, smoothFactor(11.0, dt));
        this.x = clamp(this.x + this.vx * dt, 24, this.width - 24);
        this.advanceGaitPhase(dt, Math.max(Math.abs(this.vx), turnErr > 0.35 ? 55 * this.scale : 0), false);
      } else {
        this.vx = lerp(this.vx, 0, smoothFactor(14.0, dt));
      }
    } else {
      this.vx = lerp(this.vx, 0, smoothFactor(14.0, dt));
    }
  }

  private advanceGaitPhase(dt: number, speedPx: number, isFast: boolean): void {
    const strideLocal = isFast ? 0.115 : 0.092;
    const stridePx = Math.max(6, strideLocal * PONPON_CONFIG.BASE_PET_HEIGHT_PX * this.scale);
    // Exact half-cycle push distance is ~2 * stridePx, so dPhase/dt = pi * speed / (2 * stridePx)
    this.gaitPhase += (speedPx / stridePx) * 1.45 * dt;
  }

  private getQuadrupedReadyFactor(): number {
    // Prevent upright horizontal sliding while transitioning from upright sit to quadruped locomotion
    return clamp(1 - (this.pose.upright - 0.15) / 0.55, 0, 1);
  }

  private resetSeedTurnTracking(): void {
    this.seedCommittedSideMode = 0;
    this.seedSpinSide = Math.sin(this.yaw) >= 0 ? 1 : -1;
    this.seedTurnActive = false;
    this.seedTurnDwellSec = 0;
  }

  private stepSeedOrientationTurn(
    dt: number,
    seed: NonNullable<ReturnType<FeedingManager['getActiveTargetSeed']>>,
    allowBodyTurn: boolean
  ): SeedRelativeResult {
    const rel = computeSeedTargetRelative({
      petX: this.x,
      petY: this.y,
      petYaw: this.yaw,
      petScale: this.scale,
      headPosY: this.pose.headPos.y,
      seedX: seed.x,
      seedY: seed.y,
      committedSideMode: this.seedCommittedSideMode,
      committedSpinSide: this.seedSpinSide,
      turnWasActive: this.seedTurnActive,
    });
    this.seedCommittedSideMode = rel.sideMode;
    this.seedSpinSide = rel.spinSide;
    if (rel.sideMode !== 0) {
      this.feedStopDir = rel.sideMode;
    } else if (Math.abs(rel.dxPx) > 4) {
      this.feedStopDir = rel.dxPx >= 0 ? 1 : -1;
    }

    if (!allowBodyTurn) {
      this.seedTurnDwellSec = 0;
      this.seedTurnActive = false;
      return rel;
    }

    if (rel.needsBodyTurn) {
      this.seedTurnDwellSec += dt;
      if (this.seedTurnDwellSec >= PONPON_CONFIG.SEED_TURN_DWELL_SEC) {
        this.seedTurnActive = true;
        this.targetYaw = rel.desiredBodyYaw;
      }
    } else {
      this.seedTurnDwellSec = Math.max(0, this.seedTurnDwellSec - dt * 3.0);
      if (this.seedTurnActive) {
        this.seedTurnActive = false;
        this.targetYaw = this.yaw;
      }
    }
    return rel;
  }

  private enterFeedingPhase(phase: FeedingPhase, durationSec: number): void {
    this.feedingPhase = phase;
    this.feedingPhaseTime = 0;
    this.feedingPhaseDuration = durationSec;
  }

  private interruptFeeding(consumeIfMostlyEaten: boolean): void {
    this.resetSeedTurnTracking();
    if (this.feedingPhase === 'NONE') return;
    const activeSeed = this.feeding.seeds.find((s) => s.state !== 'consumed');
    if (activeSeed) {
      if (
        consumeIfMostlyEaten &&
        (this.feedingPhase === 'FINISHING' ||
          this.feedingPhase === 'SATISFIED' ||
          (this.feedingPhase === 'EATING' && activeSeed.eatenProgress > 0.65))
      ) {
        activeSeed.state = 'consumed';
      } else if (FeedingManager.isSeedHeldPhase(this.feedingPhase)) {
        activeSeed.state = 'idle';
        activeSeed.x = clamp(this.x + Math.sin(this.yaw) * 44 * this.scale, 32, this.width - 32);
        activeSeed.y = Math.min(this.floorY, this.y - 24 * this.scale);
        activeSeed.grounded = false;
        activeSeed.vx = 0;
        activeSeed.vy = 0;
      } else {
        activeSeed.state = 'idle';
      }
    }
    this.feedingPhase = 'NONE';
    this.feedingPhaseTime = 0;
  }

  private runFeedingStateMachine(dt: number, seed: NonNullable<ReturnType<FeedingManager['getActiveTargetSeed']>> | null): void {
    this.feedingPhaseTime += dt;

    // Late phases (FINISHING / SATISFIED / RETURNING) continue cleanly even after seed is marked consumed
    if (this.feedingPhase === 'FINISHING') {
      this.vx = 0;
      if (this.feedingPhaseTime >= this.feedingPhaseDuration) {
        this.satisfiedHeartIssued = false;
        this.enterFeedingPhase('SATISFIED', 0.95);
      }
      return;
    }

    if (this.feedingPhase === 'SATISFIED') {
      this.vx = 0;
      if (!this.satisfiedHeartIssued && this.feedingPhaseTime >= 0.28) {
        this.satisfiedHeartIssued = true;
        // Occasional subtle heart (~55% chance, max 1) — affectionate without repetition
        if (Math.random() < 0.55) {
          this.emitParticle('heart', this.x, this.y - 122 * this.scale);
        }
      }
      if (this.feedingPhaseTime >= this.feedingPhaseDuration) {
        this.enterFeedingPhase('RETURNING', 0.55);
      }
      return;
    }

    if (this.feedingPhase === 'RETURNING') {
      this.vx = 0;
      // Gently step back toward relaxed front/3-4 posture only if still turned noticeably sideways
      this.targetYaw = Math.abs(this.yaw) > 0.28 ? clamp(this.yaw * 0.4, -0.25, 0.25) : this.yaw;
      if (this.feedingPhaseTime >= this.feedingPhaseDuration) {
        this.feedingPhase = 'NONE';
        this.feedingPhaseTime = 0;
        this.resetSeedTurnTracking();
        if (this.preFeedSleepInactivitySec >= PONPON_CONFIG.SLEEP_INACTIVITY_SEC * 0.55) {
          this.sleep.inactivitySec = Math.max(this.sleep.inactivitySec, this.preFeedSleepInactivitySec * 0.85);
          this.transitionTo('idle', 2.4);
        } else if (this.preFeedState === 'walk' && this.preFeedMoveTargetX != null) {
          this.moveTargetX = this.preFeedMoveTargetX;
          this.transitionTo('walk', 3.5);
        } else {
          this.transitionTo('idle', 2.6);
        }
      }
      return;
    }

    if (!seed) {
      this.feedingPhase = 'NONE';
      this.resetSeedTurnTracking();
      this.transitionTo('idle', 2.4);
      return;
    }

    // User is actively dragging the seed around -> keep feet grounded, lead with eyes/head/neck,
    // and smoothly stepped-turn Ponpon's body whenever the seed moves beside/behind him
    if (seed.dragging) {
      seed.state = 'dragged';
      this.vx = 0;
      if (this.state !== 'sniff') {
        this.transitionTo('sniff', 4.0);
      }
      if (this.feedingPhase === 'APPROACHING' || this.feedingPhase === 'INSPECTING') {
        this.enterFeedingPhase('NOTICING', 0.35);
      }
      this.stepSeedOrientationTurn(dt, seed, true);
      return;
    }

    const dx = seed.x - this.x;
    const dist = Math.abs(dx);
    const dir: -1 | 1 = dx >= 0 ? 1 : -1;
    const desiredSideYaw = dir * Math.PI * 0.48;

    switch (this.feedingPhase) {
      case 'SEED_SPAWNED': {
        this.vx = 0;
        const rel = this.stepSeedOrientationTurn(dt, seed, true);
        if (seed.grounded || this.feedingPhaseTime >= 0.35) {
          this.preFeedState =
            ['walk', 'run', 'hide', 'peek'].includes(this.state)
              ? 'walk'
              : this.state === 'groom'
              ? 'groom'
              : 'idle';
          this.preFeedMoveTargetX = this.moveTargetX;
          this.preFeedSleepInactivitySec = this.sleep.inactivitySec;
          if (rel.sideMode !== 0) {
            this.feedStopDir = rel.sideMode;
          } else if (Math.abs(dx) > 4) {
            this.feedStopDir = dir;
          }
          seed.state = 'targeted';
          this.transitionTo('sniff', 4.0);
          this.enterFeedingPhase('NOTICING', 0.56 + ((seed.id * 17) % 16) * 0.01);
        }
        break;
      }

      case 'NOTICING': {
        seed.state = 'targeted';
        this.vx = 0;
        // Eyes -> head -> neck -> torso track first; stepped-turn body whenever seed is outside comfortable front range
        const rel = this.stepSeedOrientationTurn(dt, seed, true);
        // If user released seed directly in front of Ponpon's waiting upright chest/paws, accept gracefully
        const nearElevatedPaws =
          seed.y >= this.y - 125 * this.scale &&
          seed.y < this.floorY - 20 * this.scale &&
          dist <= 52 * this.scale &&
          rel.absAzimuth < 0.95;
        if (nearElevatedPaws) {
          seed.state = 'eating';
          this.seedHandoverProgress = 1;
          this.transitionTo('eat', 5.2);
          this.enterFeedingPhase('HOLDING', 0.36);
          break;
        }
        if (this.feedingPhaseTime >= this.feedingPhaseDuration) {
          if (dist > 82 * this.scale) {
            this.transitionTo('walk', 10.0);
            this.enterFeedingPhase('APPROACHING', 10.0);
          } else {
            this.transitionTo('eat', 8.0);
            this.enterFeedingPhase('INSPECTING', 0.64 + ((seed.id * 31) % 28) * 0.01);
          }
        }
        break;
      }

      case 'APPROACHING': {
        seed.state = 'targeted';
        this.feedStopDir = dir;
        const stopOffset = 72 * this.scale;
        const stopX = clamp(seed.x - dir * stopOffset, 28, this.width - 28);
        const rem = stopX - this.x;

        if (!seed.grounded && Math.abs(seed.y - this.floorY) > 70 * this.scale) {
          this.vx = 0;
          this.transitionTo('sniff', 4.0);
          this.enterFeedingPhase('NOTICING', 0.35);
          this.stepSeedOrientationTurn(dt, seed, true);
          break;
        }

        if (dist <= 76 * this.scale || Math.abs(rem) < 8 * this.scale) {
          this.vx = 0;
          this.transitionTo('eat', 8.0);
          this.enterFeedingPhase('INSPECTING', 0.62 + ((seed.id * 31) % 28) * 0.01);
          this.stepSeedOrientationTurn(dt, seed, true);
        } else {
          if (this.state !== 'walk') {
            this.transitionTo('walk', 10.0);
          }
          const stepDir = rem >= 0 ? 1 : -1;
          const walkYaw = stepDir > 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
          const turnErr = Math.abs(normalizeAngle(walkYaw - this.yaw));
          this.targetYaw = walkYaw;
          this.seedTurnActive = turnErr > PONPON_CONFIG.SEED_BODY_TURN_EXIT_RAD;
          // Turn toward the travel direction BEFORE translating horizontally (never slide backward or sideways)
          if (turnErr > PONPON_CONFIG.SEED_APPROACH_TURN_ALIGN_RAD) {
            this.vx = 0;
          } else {
            const turnSlow = clamp(Math.cos((turnErr / PONPON_CONFIG.SEED_APPROACH_TURN_ALIGN_RAD) * (Math.PI * 0.32)), 0.38, 1.0);
            const slowNear = clamp(Math.abs(rem) / (46 * this.scale), 0.48, 1.0);
            const speed =
              PONPON_CONFIG.WALK_SPEED_PX * 1.18 * slowNear * turnSlow * this.scale * this.getQuadrupedReadyFactor();
            this.vx = stepDir * speed;
            this.x = clamp(this.x + this.vx * dt, 24, this.width - 24);
            this.advanceGaitPhase(dt, Math.max(Math.abs(this.vx), turnErr > 0.35 ? 65 * this.scale : 0), false);
          }
        }
        break;
      }

      case 'INSPECTING': {
        seed.state = 'targeted';
        this.vx = 0;
        const rel = this.stepSeedOrientationTurn(dt, seed, true);

        if (dist > 105 * this.scale) {
          this.transitionTo('walk', 10.0);
          this.enterFeedingPhase('APPROACHING', 10.0);
          break;
        }

        const yawRemaining = Math.abs(normalizeAngle(this.targetYaw - this.yaw));
        const readyToGrasp =
          this.feedingPhaseTime >= this.feedingPhaseDuration &&
          ((!rel.needsBodyTurn && yawRemaining <= 0.45) || this.feedingPhaseTime >= this.feedingPhaseDuration + 0.55);

        if (readyToGrasp) {
          seed.state = 'eating';
          this.pickupStartX = this.x;
          this.pickupSeedStartRot = normalizeAngle(seed.rotation - this.yaw);
          const unitPx = PONPON_CONFIG.BASE_PET_HEIGHT_PX * this.scale;
          const frontOnly = Math.abs(Math.sin(this.yaw)) < 0.45 && dist < 42 * this.scale;
          this.pickupSeedLocalPos = frontOnly
            ? v3(clamp(dx / unitPx, -0.16, 0.16), 0.066, 0.27)
            : v3(0, 0.066, clamp(dist / unitPx, 0.24, 0.44));
          this.seedHandoverProgress = 0;
          this.transitionTo('eat', 6.5);
          this.enterFeedingPhase('PICKING_UP', 0.68);
        }
        break;
      }

      case 'PICKING_UP': {
        seed.state = 'eating';
        const p = clamp(this.feedingPhaseTime / Math.max(0.1, this.feedingPhaseDuration), 0, 1);
        const unitPx = PONPON_CONFIG.BASE_PET_HEIGHT_PX * this.scale;
        const frontOnly = Math.abs(Math.sin(this.yaw)) < 0.45 && Math.abs(seed.x - this.pickupStartX) < 42 * this.scale;

        if (p < 0.38) {
          if (frontOnly) {
            this.vx = 0;
            this.targetYaw = this.yaw;
            this.pickupSeedLocalPos = v3(clamp((seed.x - this.x) / unitPx, -0.16, 0.16), 0.066, 0.27);
          } else {
            // Reach paws down & take one small balanced step toward seed so paws reach exact world seed position
            const reachU = p / 0.38;
            const reachEase = reachU * reachU * (3 - 2 * reachU);
            const targetGraspDist = Math.min(Math.abs(seed.x - this.pickupStartX), 48 * this.scale);
            const graspX = clamp(seed.x - this.feedStopDir * Math.max(38 * this.scale, targetGraspDist), 28, this.width - 28);
            const prevX = this.x;
            this.x = lerp(this.pickupStartX, graspX, reachEase);
            const movedPx = Math.abs(this.x - prevX);
            if (movedPx > 0.05) {
              this.advanceGaitPhase(dt, movedPx / dt, false);
            }
            const localZ = clamp(Math.abs(seed.x - this.x) / unitPx, 0.23, 0.40);
            this.pickupSeedLocalPos = v3(0, 0.066, localZ);
            this.targetYaw = desiredSideYaw;
          }
          this.seedHandoverProgress = p * 0.4;
        } else {
          // Smoothly sit upright on hindquarters while lifting the seed cleanly between both paws
          this.vx = 0;
          const liftU = (p - 0.38) / 0.62;
          const liftEase = liftU * liftU * (3 - 2 * liftU);
          const settleYawU = clamp((p - 0.38) / 0.48, 0, 1);
          const settleYawEase = settleYawU * settleYawU * (3 - 2 * settleYawU);
          if (!frontOnly) {
            this.targetYaw = lerpAngle(desiredSideYaw, this.feedStopDir * 0.36, settleYawEase);
          }
          this.seedHandoverProgress = 0.4 + liftEase * 0.6;
          seed.x = this.x + Math.sin(this.yaw) * this.pose.heldSeedPos.z * unitPx;
          seed.y = this.y - this.pose.heldSeedPos.y * unitPx;
        }

        if (p >= 1) {
          this.seedHandoverProgress = 1;
          this.enterFeedingPhase('HOLDING', 0.42);
        }
        break;
      }

      case 'HOLDING': {
        seed.state = 'eating';
        this.vx = 0;
        // Maintain stable eating root orientation; eyes & head track seed cleanly without spinning body
        const unitPx = PONPON_CONFIG.BASE_PET_HEIGHT_PX * this.scale;
        seed.x = this.x + Math.sin(this.yaw) * this.pose.heldSeedPos.z * unitPx;
        seed.y = this.y - this.pose.heldSeedPos.y * unitPx;
        if (this.feedingPhaseTime >= this.feedingPhaseDuration) {
          this.enterFeedingPhase('EATING', 3.2 + ((seed.id * 19) % 8) * 0.1);
        }
        break;
      }

      case 'EATING': {
        seed.state = 'eating';
        this.vx = 0;
        const prog = clamp(this.feedingPhaseTime / Math.max(0.5, this.feedingPhaseDuration), 0, 1);
        seed.eatenProgress = prog;
        const unitPx = PONPON_CONFIG.BASE_PET_HEIGHT_PX * this.scale;
        seed.x = this.x + Math.sin(this.yaw) * this.pose.heldSeedPos.z * unitPx;
        seed.y = this.y - this.pose.heldSeedPos.y * unitPx;

        if (prog < 0.88 && Math.random() < dt * 2.1) {
          this.emitParticle('husk', seed.x + (Math.random() - 0.5) * 18 * this.scale, seed.y + 4 * this.scale);
        }

        if (this.feedingPhaseTime >= this.feedingPhaseDuration) {
          seed.eatenProgress = 1;
          seed.state = 'consumed';
          this.enterFeedingPhase('FINISHING', 0.92);
        }
        break;
      }

      default:
        break;
    }
  }

  private updateStateBehavior(dt: number): void {
    switch (this.state) {
      case 'idle':
      case 'sniff':
      case 'lookAround':
      case 'groom': {
        this.vx = 0;

        // Break Together behavior control takes precedence over generic random wandering
        if (this.breakActive && this.breakPhase !== 'idle') {
          if (this.breakPaused) {
            if (this.state !== 'idle' && this.stateTime >= this.stateDuration) {
              this.transitionTo('idle', 3.0);
            }
            break;
          }

          if (this.breakPhase === 'focus') {
            if (this.breakPersonality === 'sleepy') {
              if (this.stateTime > 0.7 && this.y >= this.floorY - 2) {
                this.sleep.enterSleep(false);
                this.transitionTo('sleep', 9999);
              }
            } else if (this.breakPersonality === 'quiet') {
              if (this.state !== 'idle' && this.stateTime >= this.stateDuration) {
                this.transitionTo('idle', 4.0);
              } else if (this.state === 'idle') {
                this.quietGroomTimer -= dt;
                if (this.quietGroomTimer <= 0) {
                  this.quietGroomTimer = 20.0 + Math.random() * 8.0;
                  this.transitionTo('groom', 2.4);
                }
              }
            } else {
              // 'study' personality: stays peacefully seated at miniature book & clock
              if (this.state !== 'idle' && this.stateTime >= this.stateDuration) {
                this.transitionTo('idle', 4.0);
              }
            }
            break;
          }

          if (this.breakPhase === 'focus_complete' || this.breakPhase === 'break_complete') {
            if (this.state !== 'idle' && this.stateTime >= this.stateDuration) {
              this.transitionTo('idle', 3.0);
            }
            break;
          }

          if (this.breakPhase === 'break') {
            if (this.state !== 'idle' && this.stateTime >= this.stateDuration) {
              this.transitionTo('idle', 2.2);
              break;
            }
            if (this.breakActivitiesEnabled && this.state === 'idle' && this.breakCue === 'none') {
              this.breakActivityTimer -= dt;
              if (this.breakActivityTimer <= 0) {
                this.scheduleBreakActivity();
              }
            }
            break;
          }
        }

        if (this.firstArrivalActive) {
          if (this.state !== 'idle' && this.stateTime >= this.stateDuration) {
            this.transitionTo('idle', 2.4);
          } else if (this.state === 'idle' && this.firstArrivalMode !== 'curious_contact') {
            this.firstArrivalIdleTimer -= dt;
            if (this.firstArrivalIdleTimer <= 0) {
              this.firstArrivalCycleStep = (this.firstArrivalCycleStep + 1) % 3;
              if (this.firstArrivalCycleStep === 1) {
                this.transitionTo('lookAround', 2.6);
                this.firstArrivalIdleTimer = 1.6;
              } else if (this.firstArrivalCycleStep === 2) {
                this.transitionTo('sniff', 2.1);
                this.firstArrivalIdleTimer = 1.8;
              } else {
                this.transitionTo('lookAround', 2.3);
                this.firstArrivalIdleTimer = 2.0;
              }
            }
          }
          break;
        }

        this.autonomous.tick(dt);

        // Voluntary curiosity approach ONLY when cursor stays far away near floor level (never spin/walk for nearby tracking)
        const dxCursor = this.cursorX - this.x;
        const dyCursor = this.cursorY - (this.y - 60 * this.scale);
        const distCursor = Math.hypot(dxCursor, dyCursor);
        if (
          this.cursorApproachCooldown <= 0 &&
          distCursor > 310 * this.scale &&
          distCursor < 520 * this.scale &&
          Math.abs(this.cursorY - this.floorY) < 130 * this.scale &&
          this.interaction.timeSinceCursorActivitySec > 0.85 &&
          this.interaction.timeSinceCursorActivitySec < 2.8 &&
          this.state === 'idle' &&
          this.stateTime > 2.2
        ) {
          this.cursorApproachCooldown = 14.0;
          this.moveTargetX = clamp(this.cursorX - Math.sign(dxCursor) * 95 * this.scale, 60, this.width - 60);
          this.transitionTo('walk', 3.2);
          break;
        }

        if (this.stateTime >= this.stateDuration || this.autonomous.isReady()) {
          if (this.state !== 'idle' && this.stateTime >= this.stateDuration) {
            this.transitionTo('idle', 2.5);
          } else if (this.autonomous.isReady()) {
            const decision = this.autonomous.chooseNext({
              currentX: this.x,
              screenWidth: this.width,
              ballActive: this.ball.active,
              houseX: this.house.x,
            });
            this.moveTargetX = decision.targetX ?? null;
            if (decision.hideSide) this.hideSide = decision.hideSide;
            this.transitionTo(decision.state, decision.durationSec);
          }
        }
        break;
      }

      case 'zoomies': {
        if (!this.zoomies.active) {
          this.zoomies.start({
            x: this.x,
            yaw: this.yaw,
            width: this.width,
            scale: this.scale,
          });
        }
        const zOut = this.zoomies.step(dt, { width: this.width, scale: this.scale });
        this.zoomiesOut = zOut;
        this.x = zOut.x;
        this.y = this.floorY + zOut.yOffset;
        this.vx = zOut.vx;
        this.targetYaw = zOut.yaw;

        if (zOut.emitSparkle) {
          this.emitParticle('sparkle', this.x, this.y - 95 * this.scale);
        }
        if (zOut.emitExhale) {
          const faceDir = Math.sin(this.yaw);
          const muzzleX = this.x + faceDir * 24 * this.scale;
          const muzzleY = this.y - 84 * this.scale;
          for (let i = 0; i < 3; i++) {
            this.emitParticle(
              'exhale',
              muzzleX + faceDir * i * 5 * this.scale + (i - 1) * 4 * this.scale,
              muzzleY + (i - 1) * 3 * this.scale,
              faceDir * (26 + i * 11) * this.scale + (i - 1) * 7 * this.scale,
              (-15 - i * 8) * this.scale
            );
          }
        }

        if (Math.abs(this.vx) > 4) {
          this.advanceGaitPhase(dt, Math.abs(this.vx), true);
        }

        if (zOut.finished) {
          this.y = this.floorY;
          this.vx = 0;
          this.targetYaw = 0;
          this.zoomiesOut = null;
          this.transitionTo('idle', 2.6);
        }
        break;
      }

      case 'walk':
      case 'run': {
        const isFast = this.state === 'run';
        const baseSpeed = isFast ? PONPON_CONFIG.RUN_SPEED_PX : PONPON_CONFIG.WALK_SPEED_PX;

        if (this.moveTargetX == null) {
          this.moveTargetX = this.x < this.width * 0.5 ? this.width - 90 : 90;
        }

        const dx = this.moveTargetX - this.x;
        if (Math.abs(dx) < 14) {
          this.vx = 0;
          this.moveTargetX = null;
          this.turnGoalYaw = 0;
          this.transitionTo('turn', 0.48);
          this.targetYaw = 0;
        } else {
          const dir = dx >= 0 ? 1 : -1;
          const walkYaw = dir > 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
          const turnErr = Math.abs(normalizeAngle(walkYaw - this.yaw));
          const turnSlow = clamp(Math.cos(turnErr * 0.45), 0.25, 1.0);
          this.vx = dir * baseSpeed * turnSlow * this.scale * this.getQuadrupedReadyFactor();
          this.x = clamp(this.x + this.vx * dt, 18, this.width - 18);
          this.targetYaw = walkYaw;
          this.advanceGaitPhase(dt, Math.max(Math.abs(this.vx), turnErr > 0.35 ? 65 * this.scale : 0), isFast);
        }

        if (this.stateTime >= this.stateDuration) {
          this.vx = 0;
          this.moveTargetX = null;
          this.turnGoalYaw = 0;
          this.transitionTo('turn', 0.48);
          this.targetYaw = 0;
        }
        break;
      }

      case 'turn': {
        this.vx = 0;
        this.targetYaw = this.turnGoalYaw;
        if (this.stateTime >= this.stateDuration && Math.abs(normalizeAngle(this.targetYaw - this.yaw)) < 0.08) {
          this.transitionTo('idle', 2.8);
        }
        break;
      }

      case 'eat': {
        this.vx = 0;
        this.targetYaw = 0;
        if (this.stateTime >= this.stateDuration) {
          this.transitionTo('idle', 2.6);
        }
        break;
      }

      case 'sleep': {
        this.vx = 0;
        const { spawnShavings, spawnDigBurst, spawnZ, zAlt, spawnBreath } = this.sleep.tickSleeping(dt);
        if (spawnDigBurst) {
          for (let i = 0; i < 8; i++) {
            const side = i % 2 === 0 ? -1 : 1;
            const kickVx = side * (38 + Math.random() * 68) * this.scale;
            const kickVy = (-55 - Math.random() * 65) * this.scale;
            this.emitParticle(
              'shaving',
              this.x + side * (12 + Math.random() * 24) * this.scale,
              this.floorY - (6 + Math.random() * 14) * this.scale,
              kickVx,
              kickVy
            );
          }
        }
        if (spawnShavings) {
          for (let i = 0; i < 10; i++) {
            this.emitParticle(
              'shaving',
              this.x + (Math.random() - 0.5) * 86 * this.scale,
              this.floorY - Math.random() * 16 * this.scale
            );
          }
        }
        if (spawnZ) {
          this.emitParticle(
            'zzz',
            this.x + (26 + (zAlt ? 16 : 0)) * this.scale,
            this.y - (78 + (zAlt ? 14 : 0)) * this.scale,
            undefined,
            undefined,
            zAlt ? '#f7f1ea' : '#9cc8ec'
          );
        }
        if (spawnBreath) {
          const noseDir = Math.sin(this.yaw + this.pose.headYaw);
          const noseX = this.x + noseDir * 24 * this.scale + 10 * this.scale;
          const noseY = this.y - 24 * this.scale;
          this.emitParticle('exhale', noseX, noseY, 6 * this.scale, -8 * this.scale, '#c9e4fb');
        }
        break;
      }

      case 'wake':
      case 'pet':
      case 'flinch':
      case 'greet': {
        this.vx = 0;
        if (this.state === 'wake') {
          this.targetYaw = 0;
          if (this.pendingHugAfterWake && this.stateTime >= 0.78) {
            if (
              this.interaction.getLastZone() === 'chestBelly' ||
              this.interaction.getChestAwaySec() < 0.35
            ) {
              this.pendingHugAfterWake = false;
              this.startHugAffection();
              break;
            }
            this.pendingHugAfterWake = false;
          }
          if (this.stateTime >= this.stateDuration) {
            this.transitionTo('idle', 2.8);
          }
        } else if (this.state === 'pet') {
          if (this.hugPhase === 'NONE') {
            this.targetYaw = 0;
            if (!this.cursorInsidePet && this.stateTime > 0.7) {
              this.petRegion = 'none';
              this.transitionTo('idle', 2.6);
            } else if (this.stateTime >= this.stateDuration) {
              this.petRegion = 'none';
              this.transitionTo('idle', 2.8);
            }
          }
          // When hugging, keep current body yaw anchored cleanly (no body rotation)
        } else {
          this.targetYaw = 0;
          if (this.stateTime >= this.stateDuration) {
            this.transitionTo('idle', 2.8);
          }
        }
        break;
      }

      case 'pickup':
      case 'drag': {
        this.targetYaw = 0;
        break;
      }

      case 'fall': {
        this.vy += PONPON_CONFIG.GRAVITY_PX * dt;
        this.x = clamp(this.x + this.vx * dt, 24, this.width - 24);
        this.vx *= Math.pow(0.25, dt);
        this.y += this.vy * dt;
        if (this.y >= this.floorY) {
          this.y = this.floorY;
          this.vy = 0;
          this.vx = 0;
          this.squashVel = 2.4;
          this.transitionTo('land', 0.42);
          if (this.manualDropPendingLand) {
            this.manualDropPendingLand = false;
            this.commitManualPetDropDrawerCheck();
          }
        }
        break;
      }

      case 'land': {
        this.vx = 0;
        if (this.stateTime >= this.stateDuration) {
          this.transitionTo('idle', 2.5);
        }
        break;
      }

      case 'hide': {
        const edgeX =
          this.hideSide === 'left'
            ? PONPON_CONFIG.HIDE_PEEK_OFFSET_PX * this.scale
            : this.width - PONPON_CONFIG.HIDE_PEEK_OFFSET_PX * this.scale;
        const dx = edgeX - this.x;
        if (Math.abs(dx) > 8) {
          const dir = dx >= 0 ? 1 : -1;
          const speed = PONPON_CONFIG.WALK_SPEED_PX * this.scale * this.getQuadrupedReadyFactor();
          this.vx = dir * speed;
          this.x += this.vx * dt;
          this.targetYaw = dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
          this.advanceGaitPhase(dt, speed, false);
        } else {
          this.vx = 0;
          // Angle ~126 deg offscreen so head stays hidden while plump rear end, tail, and hind feet peek out!
          this.targetYaw = this.hideSide === 'left' ? -Math.PI * 0.70 : Math.PI * 0.70;
          this.transitionTo('peek', 4.8);
        }
        break;
      }

      case 'peek': {
        this.vx = 0;
        const basePeekYaw = this.hideSide === 'left' ? -Math.PI * 0.70 : Math.PI * 0.70;
        this.targetYaw = basePeekYaw + Math.sin(this.stateTime * 1.4) * 0.06;
        if (this.stateTime >= this.stateDuration) {
          this.moveTargetX = clamp(this.width * (this.hideSide === 'left' ? 0.25 : 0.75), 80, this.width - 80);
          this.transitionTo('walk', 3.2);
        }
        break;
      }

      case 'playBall': {
        const dx = this.ball.x - this.x;
        if (Math.abs(dx) > 82 * this.scale) {
          const dir = dx >= 0 ? 1 : -1;
          const speed = PONPON_CONFIG.WALK_SPEED_PX * 1.3 * this.scale * this.getQuadrupedReadyFactor();
          this.vx = dir * speed;
          this.x = clamp(this.x + this.vx * dt, 24, this.width - 24);
          this.targetYaw = dir > 0 ? Math.PI * 0.42 : -Math.PI * 0.42;
          this.advanceGaitPhase(dt, speed, false);
        } else {
          this.vx = 0;
          const nudgeDir = this.x < this.width * 0.5 ? 1 : -1;
          this.ball.vx = nudgeDir * (190 + Math.random() * 90);
          this.ball.vy = -140;
          this.emitParticle('sparkle', this.ball.x, this.ball.y - 26 * this.scale);
          this.transitionTo('idle', 2.4);
          this.targetYaw = 0;
        }
        break;
      }
    }
  }

  private updateBallPhysics(dt: number): void {
    if (!this.ball.active || this.ball.dragging) return;
    const r = this.ball.radiusPx * this.scale;
    const phase = this.ballPlay.phase;
    const isEntering = phase === 'BALL_ENTERING';
    const isExiting = phase === 'BALL_EXITING';

    this.ball.vy += PONPON_CONFIG.GRAVITY_PX * dt;
    this.ball.x += this.ball.vx * dt;
    this.ball.y += this.ball.vy * dt;
    this.ball.rotZ += (this.ball.vx / Math.max(r, 8)) * dt;
    this.ball.rotX += Math.abs(this.ball.vx / Math.max(r, 8)) * 0.35 * dt;

    // Wall bounds (open entry side during BALL_ENTERING; open exit sides during BALL_EXITING)
    if (!isExiting) {
      const allowLeftOff = isEntering && this.ballPlay.entrySide === 'left';
      const allowRightOff = isEntering && this.ballPlay.entrySide === 'right';
      if (!allowLeftOff && this.ball.x < r + 12) {
        this.ball.x = r + 12;
        this.ball.vx = Math.abs(this.ball.vx) * 0.72;
      } else if (!allowRightOff && this.ball.x > this.width - r - 12) {
        this.ball.x = this.width - r - 12;
        this.ball.vx = -Math.abs(this.ball.vx) * 0.72;
      }
    }

    // Soft spring separation with Ponpon (keeps ball cleanly outside snout/body silhouette)
    const isPushingNow =
      phase === 'FINAL_PUSH' ||
      (phase === 'PLAYING' &&
        (this.ballPlay.playBeat === 'nudge' || this.ballPlay.playBeat === 'pawPush'));
    if (
      !isExiting &&
      this.visible &&
      this.y >= this.floorY - 34 * this.scale &&
      this.ball.y >= this.floorY - 58 * this.scale
    ) {
      const minSep = r + (isPushingNow ? 52 : 60) * this.scale;
      const dx = this.ball.x - this.x;
      const absDx = Math.abs(dx);
      if (absDx < minSep) {
        const pushSign = dx >= 0 ? 1 : -1;
        const overlap = minSep - absDx;
        this.ball.x += pushSign * Math.min(overlap, 240 * dt);
        if (!isPushingNow && this.ball.vx * pushSign < 35) {
          this.ball.vx = lerp(this.ball.vx, pushSign * (55 + Math.abs(this.ball.vx) * 0.45), smoothFactor(12.0, dt));
        }
      }
    }

    if (this.ball.y >= this.floorY) {
      this.ball.y = this.floorY;
      if (Math.abs(this.ball.vy) > 130) {
        this.ball.vy = -this.ball.vy * 0.52;
      } else {
        this.ball.vy = 0;
      }
      // Calibrated exponential rolling friction matching BALL_ENTERING velocity calibration
      const frictionRate = isExiting ? 0.35 : 1.65;
      this.ball.vx *= Math.exp(-frictionRate * dt);
      if (!isExiting && Math.abs(this.ball.vx) < 4) this.ball.vx = 0;
    }
  }

  private updatePoseAndOrientation(dt: number): void {
    // Evaluate coordinated eye gaze, eyelid openness, blink phases, and attention offsets
    const trackedSeed = this.feeding.seeds.find((s) => s.state !== 'consumed') ?? null;
    const eyeCtrl = this.eyes.update({
      dt,
      state: this.state,
      stateTime: this.stateTime,
      totalTime: this.totalTime,
      petX: this.x,
      petY: this.y,
      petYaw: this.yaw,
      petScale: this.scale,
      headPosY: this.pose.headPos.y,
      headPosZ: this.pose.headPos.z,
      cursorX: this.cursorX,
      cursorY: this.cursorY,
      cursorInsidePet: this.cursorInsidePet,
      cursorIdleSec: this.interaction.timeSinceCursorActivitySec,
      activeSeed: trackedSeed,
      seedHandoverProgress: this.seedHandoverProgress,
      feedingPhase: this.feedingPhase,
      feedingPhaseTime: this.feedingPhaseTime,
      ballX: this.ball.x,
      ballY: this.ball.y,
      ballZ: this.ball.wz ?? 0,
      ballActive: this.ball.active,
      ballSessionPhase: this.ballPlay.phase,
      ballPhaseTime: this.ballPlay.phaseTime,
      kickBallPhase: this.kickBall.phase,
      kickBallPhaseTime: this.kickBall.phaseTime,
      sleepInactivitySec: this.sleep.inactivitySec,
      hugPhase: this.hugPhase,
      hugPhaseTime: this.hugPhaseTime,
      hugActiveRubbing: this.hugRubbingTimer > 0,
      zoomiesPhase: this.zoomiesOut?.phase,
      zoomiesHeadYaw: this.zoomiesOut?.headYawLead,
      zoomiesRecoveryStep: this.zoomiesOut?.recoveryStep,
      focusQuietMode: this.isInFocusQuietMode(),
      firstArrivalCurious: this.firstArrivalActive && this.firstArrivalMode === 'lost',
      dragVx: this.dragSmoothedVx,
    });

    this.attentionStage = eyeCtrl.attentionStage;

    // Optional stepped full-body reorientation when target lingers behind Ponpon while idle
    if (!this.isInFocusQuietMode() && this.state === 'idle' && this.feedingPhase === 'NONE' && eyeCtrl.requestedBodyTurnYaw !== null) {
      this.turnGoalYaw = eyeCtrl.requestedBodyTurnYaw;
      this.eyes.resetReorientDwell();
      this.transitionTo('turn', 0.58);
      this.targetYaw = this.turnGoalYaw;
    }

    // Smooth horizontal yaw turning with angular speed limit & step-cadence modulation
    const prevYaw = this.yaw;
    const desiredYaw = this.targetYaw;
    const isGrounded = this.y >= this.floorY - 2 && !['pickup', 'drag', 'fall', 'sleep'].includes(this.state);
    const isMovingLinearly =
      (['walk', 'hide', 'playBall'].includes(this.state) && Math.abs(this.vx) > 6) ||
      this.state === 'run' ||
      this.state === 'zoomies';
    const yawRate =
      this.state === 'zoomies'
        ? 18.0
        : this.state === 'kickBall'
        ? 11.0
        : this.ballPlay.isActive() && !this.ballPlay.isCommittedToEdgeExit()
        ? 6.6
        : this.state === 'turn'
        ? 7.2
        : 9.0;
    const lerpedYaw = lerpAngle(this.yaw, desiredYaw, smoothFactor(yawRate, dt));
    const stepCadenceMul =
      isGrounded && !isMovingLinearly && this.state !== 'zoomies'
        ? 0.62 + 0.76 * Math.abs(Math.sin(this.turnStepPhase))
        : 1.0;
    const baseMaxStep = (isGrounded && !isMovingLinearly ? 3.8 : 6.2) * dt;
    const maxYawStep = this.state === 'zoomies' ? Infinity : baseMaxStep * stepCadenceMul;
    const clampedStep = clamp(normalizeAngle(lerpedYaw - prevYaw), -maxYawStep, maxYawStep);
    this.yaw = normalizeAngle(prevYaw + clampedStep);

    // Any in-place root rotation on the floor drives coordinated stepping foot motion (prevents foot sliding!)
    const deltaYaw = normalizeAngle(this.yaw - prevYaw);
    if (isGrounded && !isMovingLinearly && Math.abs(deltaYaw) > 0.0005) {
      if (this.turnActivity <= 0.04) {
        // Start from u = 0.5 where planted stance foot offset is 0 (exact neutral floor rest position)
        this.turnStepPhase = Math.PI * 0.5;
      }
      this.lastTurnDir = deltaYaw >= 0 ? 1 : -1;
      this.turnStepPhase += (Math.abs(deltaYaw) / TURN_STEP_ARC_RAD) * Math.PI;
      this.turnActivity = lerp(this.turnActivity, 1.0, smoothFactor(24.0, dt));
    } else {
      this.turnActivity = lerp(this.turnActivity, 0.0, smoothFactor(12.0, dt));
    }

    // Drag pendulum swing + zoomies turn banking + forward running pitch
    const isPicked = this.state === 'pickup' || this.state === 'drag';
    const wiggleTilt = isPicked ? Math.sin(this.totalTime * 11.8) * 0.045 : 0;
    const targetTilt = isPicked
      ? clamp(-this.dragSmoothedVx * 0.00095 + wiggleTilt, -0.32, 0.32)
      : this.state === 'zoomies' && this.zoomiesOut
      ? this.zoomiesOut.tilt
      : 0;
    const targetPitch =
      this.state === 'zoomies' && this.zoomiesOut
        ? this.zoomiesOut.pitch
        : this.state === 'run'
        ? 0.09
        : this.state === 'fall'
        ? 0.14
        : 0;
    this.tilt = lerp(this.tilt, targetTilt, smoothFactor(isPicked ? 12.5 : 10.0, dt));
    this.pitch = lerp(this.pitch, targetPitch, smoothFactor(11.0, dt));

    // Compute desired target pose for current state
    let targetPose: HamsterPose;
    const t = this.totalTime;

    switch (this.state) {
      case 'zoomies': {
        const z = this.zoomiesOut;
        if (!z || z.phase === 'excited') {
          const quad = createQuadrupedPose();
          const upright = createUprightPose();
          const upFrac = z?.upright ?? 0.2;
          targetPose = lerpPose(quad, upright, upFrac);
          targetPose = {
            ...targetPose,
            headYaw: (z?.headYawLead ?? 0) + eyeCtrl.headYawOffset * 0.35,
            headPitch: targetPose.headPitch + (z?.headPitchOffset ?? 0.08),
            earTwitchL: z?.earPerk ?? 0.12,
            earTwitchR: z?.earPerk ?? 0.12,
          };
        } else if (z.phase === 'pausing') {
          const quad = createQuadrupedPose();
          const upright = createUprightPose();
          targetPose = lerpPose(quad, upright, z.upright);
          targetPose = {
            ...targetPose,
            headYaw: z.headYawLead,
            headPitch: z.headPitchOffset,
            sniffBob: z.sniffBob,
            earTwitchL: z.earPerk,
            earTwitchR: -z.earPerk * 0.7,
          };
        } else if (z.phase === 'recovering') {
          if (z.recoveryStep === 'groom') {
            targetPose = createGroomingPose(t);
          } else if (z.recoveryStep === 'exhale') {
            const upright = createUprightPose();
            const eu = clamp(z.exhaleProgress, 0, 1);
            const sighOut = eu >= 0.24 ? Math.sin(((eu - 0.24) / 0.76) * Math.PI) : 0;
            const cheekWave =
              eu < 0.24 ? Math.sin((eu / 0.24) * Math.PI * 0.5) : 1 - Math.pow((eu - 0.24) / 0.76, 1.35);
            const shoulderRelax = 0.016 * sighOut;
            targetPose = {
              ...upright,
              headYaw: z.headYawLead + eyeCtrl.headYawOffset * 0.2,
              headPitch: z.headPitchOffset + eyeCtrl.headPitchOffset * 0.2,
              cheekPuff: upright.cheekPuff + 0.14 * cheekWave,
              sniffBob: 0,
              earTwitchL: z.earPerk,
              earTwitchR: z.earPerk * 0.92,
              frontPawL: {
                x: upright.frontPawL.x,
                y: upright.frontPawL.y - shoulderRelax,
                z: upright.frontPawL.z + 0.01 * sighOut,
              },
              frontPawR: {
                x: upright.frontPawR.x,
                y: upright.frontPawR.y - shoulderRelax,
                z: upright.frontPawR.z + 0.01 * sighOut,
              },
            };
          } else {
            const upright = createUprightPose();
            targetPose = {
              ...upright,
              headYaw: z.headYawLead + eyeCtrl.headYawOffset * 0.35,
              headPitch: z.headPitchOffset + eyeCtrl.headPitchOffset * 0.35,
              sniffBob: z.sniffBob,
              earTwitchL: 0.06 * Math.sin(t * 4),
              earTwitchR: -0.06 * Math.sin(t * 4),
            };
          }
        } else {
          const quad = createQuadrupedPose();
          const runPose = applyZoomiesRunGait(
            quad,
            this.gaitPhase,
            z.speedNorm,
            z.spineFlex,
            z.hopAirFactor
          );
          const upright = createUprightPose();
          targetPose = z.upright > 0.03 ? lerpPose(runPose, upright, z.upright) : runPose;
          targetPose = {
            ...targetPose,
            headYaw: z.headYawLead,
            headPitch: targetPose.headPitch + z.headPitchOffset,
            earTwitchL: z.earPerk * Math.cos(this.gaitPhase * 0.5),
            earTwitchR: z.earPerk * Math.sin(this.gaitPhase * 0.5),
          };
        }
        break;
      }

      case 'walk':
      case 'run':
      case 'hide':
      case 'playBall': {
        const isFast = this.state === 'run';
        const quad = createQuadrupedPose();
        const isPivotingInPlace = this.state === 'walk' && Math.abs(this.vx) < 6;
        const gaitIntensity = isPivotingInPlace ? 0 : isFast ? 1.4 : this.state === 'playBall' ? 1.05 : 1.0;
        const baseGait = gaitIntensity > 0.02 ? applyQuadrupedGait(quad, this.gaitPhase, gaitIntensity, isFast) : quad;
        const lean = this.state === 'playBall' ? this.ballPlayOut?.nudgeLean ?? 0 : 0;
        const leanFwd = Math.max(0, lean);
        targetPose =
          leanFwd > 0.01
            ? {
                ...baseGait,
                squash: 0.03 * leanFwd,
                chestPos: { ...baseGait.chestPos, z: baseGait.chestPos.z + 0.045 * leanFwd, y: baseGait.chestPos.y - 0.014 * leanFwd },
                headPos: { ...baseGait.headPos, z: baseGait.headPos.z + 0.075 * leanFwd, y: baseGait.headPos.y - 0.024 * leanFwd },
                headPitch: baseGait.headPitch - 0.14 * leanFwd + eyeCtrl.headPitchOffset * 0.35,
                headYaw: eyeCtrl.headYawOffset * 0.45,
                torsoPitch: 0.14 * leanFwd,
              }
            : baseGait;
        break;
      }

      case 'kickBall': {
        targetPose = createKickPose({
          phase: this.kickBallOut?.kickPosePhase ?? 'RECOVER',
          progress: this.kickBallOut?.kickPoseProgress ?? 0,
          kickSide: this.kickBallOut?.kickSide ?? this.kickBall.kickSide,
          lookYaw: eyeCtrl.headYawOffset,
          lookPitch: eyeCtrl.headPitchOffset,
          lookRoll: eyeCtrl.headRollOffset,
          neckYaw: eyeCtrl.neckYaw,
          neckPitch: eyeCtrl.neckPitch,
          earReactL: eyeCtrl.earReactL,
          earReactR: eyeCtrl.earReactR,
        });
        break;
      }

      case 'peek': {
        const quad = createQuadrupedPose();
        const wiggleX = Math.sin(t * 4.5) * 0.010;
        const crouchDrop = 0.008 + 0.004 * Math.sin(t * 3.0);
        targetPose = {
          ...quad,
          rumpPos: {
            x: quad.rumpPos.x + wiggleX,
            y: quad.rumpPos.y - crouchDrop,
            z: quad.rumpPos.z,
          },
          rumpRadius: {
            x: quad.rumpRadius.x + 0.012,
            y: quad.rumpRadius.y - 0.006,
            z: quad.rumpRadius.z,
          },
          hindPawL: { x: -0.150, y: 0.018, z: -0.185 },
          hindPawR: { x: 0.150, y: 0.018, z: -0.185 },
          tailPos: {
            x: quad.tailPos.x + wiggleX * 1.2,
            y: quad.tailPos.y - crouchDrop * 0.6,
            z: quad.tailPos.z,
          },
          tailDir: {
            x: Math.sin(t * 7.5) * 0.014,
            y: 0.014 + Math.sin(t * 5.0) * 0.007,
            z: -0.024,
          },
        };
        break;
      }

      case 'turn': {
        const upright = createUprightPose();
        targetPose = {
          ...upright,
          headYaw: eyeCtrl.headYawOffset * 0.75,
          headPitch: eyeCtrl.headPitchOffset * 0.75,
          headRoll: eyeCtrl.headRollOffset * 0.65,
          neckYaw: eyeCtrl.neckYaw * 0.75,
          neckPitch: eyeCtrl.neckPitch * 0.75,
          torsoYaw: eyeCtrl.torsoYaw * 0.65,
          torsoPitch: eyeCtrl.torsoPitch * 0.65,
          torsoRoll: eyeCtrl.torsoRoll * 0.65,
        };
        break;
      }

      case 'sniff': {
        const quad = createQuadrupedPose();
        const upright = createUprightPose();
        const quadBias = this.ballPlayOut?.quadrupedPlayBias ?? 0;
        const baseSniff = quadBias > 0.05 ? lerpPose(upright, quad, clamp(quadBias * 0.92, 0, 1)) : upright;
        const noticingBoost =
          this.feedingPhase === 'NOTICING' ? 1.0 : this.ballPlayOut?.sniffBoost ?? 0.0;
        const lean = this.ballPlayOut?.nudgeLean ?? 0;
        const squashAdd = this.ballPlayOut?.crouchSquash ?? 0;
        const bodyShift = noticingBoost * 0.014 + lean * 0.035;
        targetPose = {
          ...baseSniff,
          squash: noticingBoost * 0.022 + squashAdd,
          chestPos: { ...baseSniff.chestPos, z: baseSniff.chestPos.z + bodyShift },
          headPos: { ...baseSniff.headPos, z: baseSniff.headPos.z + bodyShift * 1.45, y: baseSniff.headPos.y - quadBias * 0.018 },
          headYaw: eyeCtrl.headYawOffset * (quadBias > 0.5 ? 0.72 : 1.0),
          headPitch: (quadBias > 0.5 ? -0.10 : 0) + eyeCtrl.headPitchOffset + 0.045 * Math.sin(t * 15),
          headRoll: eyeCtrl.headRollOffset * 0.85,
          neckYaw: eyeCtrl.neckYaw * (quadBias > 0.5 ? 0.7 : 1.0),
          neckPitch: eyeCtrl.neckPitch,
          torsoYaw: eyeCtrl.torsoYaw * (quadBias > 0.5 ? 0.65 : 1.0),
          torsoPitch: eyeCtrl.torsoPitch + lean * 0.10,
          torsoRoll: eyeCtrl.torsoRoll,
          sniffBob: Math.sin(t * (16 + noticingBoost * 4)),
          earTwitchL: (0.10 + noticingBoost * 0.05) * Math.sin(t * 9) + eyeCtrl.earReactL,
          earTwitchR: (0.10 + noticingBoost * 0.05) * Math.cos(t * 8) + eyeCtrl.earReactR,
          frontPawL: trackedSeed?.dragging ? { x: -0.11, y: 0.41, z: 0.22 } : baseSniff.frontPawL,
          frontPawR: trackedSeed?.dragging ? { x: 0.11, y: 0.41, z: 0.22 } : baseSniff.frontPawR,
        };
        break;
      }

      case 'lookAround': {
        const upright = createUprightPose();
        targetPose = {
          ...upright,
          headYaw: 0.36 * Math.sin(this.stateTime * 2.1) + eyeCtrl.headYawOffset * 0.35,
          headPitch: 0.05 * Math.cos(this.stateTime * 1.7) + eyeCtrl.headPitchOffset * 0.35,
          headRoll: eyeCtrl.headRollOffset * 0.4,
          neckYaw: eyeCtrl.neckYaw * 0.45,
          neckPitch: eyeCtrl.neckPitch * 0.45,
          earTwitchL: 0.10 * Math.sin(t * 4.5) + eyeCtrl.earReactL,
          earTwitchR: -0.10 * Math.sin(t * 4.5) + eyeCtrl.earReactR,
        };
        break;
      }

      case 'groom': {
        targetPose = createGroomingPose(t);
        break;
      }

      case 'eat': {
        if (this.feedingPhase === 'INSPECTING') {
          targetPose = createInspectingPose(t, eyeCtrl.headYawOffset);
          targetPose = {
            ...targetPose,
            headPitch: targetPose.headPitch + eyeCtrl.headPitchOffset * 0.45,
            headRoll: eyeCtrl.headRollOffset * 0.65,
            neckYaw: eyeCtrl.neckYaw,
            neckPitch: eyeCtrl.neckPitch * 0.6,
            torsoYaw: eyeCtrl.torsoYaw,
            torsoPitch: eyeCtrl.torsoPitch * 0.5,
            torsoRoll: eyeCtrl.torsoRoll,
          };
        } else if (this.feedingPhase === 'PICKING_UP') {
          const p = clamp(this.feedingPhaseTime / Math.max(0.1, this.feedingPhaseDuration), 0, 1);
          targetPose = createPickingUpPose(p, this.pickupSeedLocalPos, this.pickupSeedStartRot);
        } else if (this.feedingPhase === 'HOLDING') {
          targetPose = createHoldingPose(this.feedingPhaseTime);
        } else if (this.feedingPhase === 'FINISHING') {
          const fp = clamp(this.feedingPhaseTime / Math.max(0.1, this.feedingPhaseDuration), 0, 1);
          targetPose = createFinishingPose(fp, t);
        } else if (this.feedingPhase === 'SATISFIED' || this.feedingPhase === 'RETURNING') {
          targetPose = createSatisfiedPose(t);
          targetPose = {
            ...targetPose,
            headYaw: eyeCtrl.headYawOffset * 0.85,
            headPitch: targetPose.headPitch + eyeCtrl.headPitchOffset * 0.55,
            headRoll: eyeCtrl.headRollOffset * 0.65,
            neckYaw: eyeCtrl.neckYaw * 0.75,
            neckPitch: eyeCtrl.neckPitch * 0.6,
            torsoYaw: eyeCtrl.torsoYaw * 0.5,
          };
        } else {
          const eatingSeed = this.feeding.seeds.find((s) => s.state === 'eating');
          targetPose = createEatingPose(this.feedingPhaseTime, eatingSeed?.eatenProgress ?? 0);
        }
        break;
      }

      case 'sleep': {
        targetPose = createSleepPose();
        break;
      }

      case 'pet': {
        if (this.hugPhase !== 'NONE') {
          const hp = clamp(this.hugPhaseTime / Math.max(0.08, this.hugPhaseDuration), 0, 1);
          targetPose = createHugAffectionPose({
            phase: this.hugPhase,
            progress: hp,
            time: t,
            wiggleTime: this.hugWiggleTime,
            variation: this.hugVariationSeed,
            lookYaw: eyeCtrl.headYawOffset,
            lookPitch: eyeCtrl.headPitchOffset,
            lookRoll: eyeCtrl.headRollOffset,
            neckYaw: eyeCtrl.neckYaw,
            neckPitch: eyeCtrl.neckPitch,
            torsoYaw: eyeCtrl.torsoYaw,
            torsoPitch: eyeCtrl.torsoPitch,
            torsoRoll: eyeCtrl.torsoRoll,
            earReactL: eyeCtrl.earReactL,
            earReactR: eyeCtrl.earReactR,
            targetPetRegion: this.petRegion,
          });
        } else {
          targetPose = createPettingPose(t, eyeCtrl.headYawOffset, this.petRegion);
          targetPose = {
            ...targetPose,
            neckYaw: eyeCtrl.neckYaw * 0.65,
            torsoYaw: eyeCtrl.torsoYaw * 0.45,
          };
        }
        break;
      }

      case 'flinch': {
        const upright = createUprightPose();
        targetPose = {
          ...upright,
          headPitch: 0.08,
          headYaw: eyeCtrl.headYawOffset * 0.5,
          neckYaw: eyeCtrl.neckYaw * 0.4,
          frontPawL: { x: -0.15, y: 0.43, z: 0.22 },
          frontPawR: { x: 0.15, y: 0.43, z: 0.22 },
        };
        break;
      }

      case 'pickup':
      case 'drag':
      case 'fall': {
        targetPose = createDanglePose(t, {
          state: this.state,
          stateTime: this.stateTime,
          dragVx: this.dragSmoothedVx,
        });
        break;
      }

      case 'greet': {
        const upright = createUprightPose();
        targetPose = {
          ...upright,
          headYaw: eyeCtrl.headYawOffset * 0.85,
          headPitch: eyeCtrl.headPitchOffset * 0.75,
          headRoll: 0.12 * Math.sin(this.stateTime * 7),
          neckYaw: eyeCtrl.neckYaw * 0.7,
          neckPitch: eyeCtrl.neckPitch * 0.6,
          torsoYaw: eyeCtrl.torsoYaw * 0.55,
          frontPawL: { x: -0.13, y: 0.44 + 0.04 * Math.sin(this.stateTime * 12), z: 0.22 },
          frontPawR: { x: 0.13, y: 0.44 - 0.04 * Math.sin(this.stateTime * 12), z: 0.22 },
        };
        break;
      }

      default: {
        if (this.breakCue !== 'none') {
          const cueP = clamp(this.breakCueTimer / Math.max(0.1, this.breakCueDuration), 0, 1);
          if (
            this.breakCue === 'focus_complete_stretch' ||
            this.breakCue === 'break_start_hop' ||
            this.breakCue === 'break_complete_settle'
          ) {
            targetPose = createStretchPose(cueP, t);
            break;
          }
          if (this.breakCue === 'reminder_perk') {
            const upright = createUprightPose();
            const perk = Math.sin(cueP * Math.PI);
            targetPose = {
              ...upright,
              headRoll: 0.14 * perk,
              headPitch: 0.05 * perk,
              earTwitchL: 0.16 * perk,
              earTwitchR: 0.16 * perk,
              frontPawR: { x: 0.125, y: 0.34 + 0.09 * perk, z: 0.22 },
            };
            break;
          }
        }

        if (
          this.breakActive &&
          this.breakPhase === 'focus' &&
          this.breakPersonality === 'study' &&
          this.state === 'idle'
        ) {
          targetPose = createStudyPose(t, this.studyClockGlance, this.studyPageFlip);
          break;
        }

        const quad = createQuadrupedPose();
        const upright = createUprightPose();
        const swipe = this.ballPlayOut?.pawSwipeAmount ?? 0;
        const swipeSide = this.ballPlayOut?.pawSwipeSide ?? 1;
        const quadBias = this.ballPlayOut?.quadrupedPlayBias ?? 0;
        const lean = this.ballPlayOut?.nudgeLean ?? 0;
        const crouchSquash = this.ballPlayOut?.crouchSquash ?? 0;
        const hopAir =
          this.ballPlayOut && this.ballPlayOut.ballHopOffsetY < -1
            ? clamp(-this.ballPlayOut.ballHopOffsetY / 14, 0, 1)
            : 0;

        // Keep Ponpon naturally low on all fours / slightly lifted chest during floor ball play
        const playUprightBlend = swipe > 0.02 ? 0.24 * swipe + 0.08 : 0.10;
        const baseStance =
          quadBias > 0.05
            ? lerpPose(upright, lerpPose(quad, upright, playUprightBlend), clamp(quadBias, 0, 1))
            : upright;
        const sleepTilt = eyeCtrl.mood === 'sleepy' ? -0.08 : 0;
        const hungryPitch = this.firstArrivalActive && this.firstArrivalMode === 'hungry' ? -0.055 : 0;

        const dropHoverLift = this.fileDropHover ? 0.08 : 0;
        const dropReactWave =
          this.fileDropReactionTimer > 0 ? Math.sin((this.fileDropReactionTimer / 1.1) * Math.PI) : 0;

        targetPose = {
          ...baseStance,
          squash: crouchSquash - 0.04 * hopAir + Math.abs(lean) * 0.025 + dropReactWave * 0.03,
          chestPos: {
            ...baseStance.chestPos,
            z: baseStance.chestPos.z + lean * 0.045,
            y: baseStance.chestPos.y - crouchSquash * 0.18 + Math.max(0, lean) * -0.012,
          },
          headPos: {
            ...baseStance.headPos,
            z: baseStance.headPos.z + lean * 0.068,
            y: baseStance.headPos.y - crouchSquash * 0.22 - Math.max(0, lean) * 0.018,
          },
          headYaw: eyeCtrl.headYawOffset * (quadBias > 0.5 ? 0.72 : 1.0),
          headPitch:
            eyeCtrl.headPitchOffset +
            sleepTilt +
            hungryPitch +
            dropHoverLift * 0.65 -
            0.06 * hopAir -
            Math.max(0, lean) * 0.12 -
            (quadBias > 0.5 ? 0.08 : 0),
          headRoll: eyeCtrl.headRollOffset + (this.fileDropHover ? 0.09 : 0) + dropReactWave * 0.08,
          neckYaw: eyeCtrl.neckYaw * (quadBias > 0.5 ? 0.75 : 1.0),
          neckPitch: eyeCtrl.neckPitch,
          torsoYaw: eyeCtrl.torsoYaw * (quadBias > 0.5 ? 0.70 : 1.0) - swipe * swipeSide * 0.14,
          torsoPitch: eyeCtrl.torsoPitch + lean * 0.13 + swipe * 0.08,
          torsoRoll: eyeCtrl.torsoRoll + swipe * swipeSide * 0.06,
          earTwitchL: 0.05 * Math.sin(t * 2.3) + eyeCtrl.earReactL + 0.10 * hopAir + dropHoverLift + dropReactWave * 0.14,
          earTwitchR: 0.05 * Math.cos(t * 1.9) + eyeCtrl.earReactR + 0.10 * hopAir + dropHoverLift + dropReactWave * 0.14,
          frontPawL:
            swipe > 0.02 && swipeSide < 0
              ? {
                  x: baseStance.frontPawL.x + 0.04 * swipe,
                  y: lerp(baseStance.frontPawL.y, 0.15, swipe),
                  z: baseStance.frontPawL.z + 0.15 * swipe,
                }
              : hopAir > 0.02
              ? { ...baseStance.frontPawL, y: baseStance.frontPawL.y + 0.04 * hopAir, z: baseStance.frontPawL.z + 0.03 * hopAir }
              : baseStance.frontPawL,
          frontPawR:
            swipe > 0.02 && swipeSide > 0
              ? {
                  x: baseStance.frontPawR.x - 0.04 * swipe,
                  y: lerp(baseStance.frontPawR.y, 0.15, swipe),
                  z: baseStance.frontPawR.z + 0.15 * swipe,
                }
              : hopAir > 0.02
              ? { ...baseStance.frontPawR, y: baseStance.frontPawR.y + 0.04 * hopAir, z: baseStance.frontPawR.z + 0.03 * hopAir }
              : baseStance.frontPawR,
        };
        break;
      }
    }

    // Apply articulated pivot stepping whenever stationary body rotates cleanly on floor (skip during kick stance/coil/strike)
    const kickSkipTurnStep =
      this.state === 'kickBall' &&
      (this.kickBall.phase === 'PREPARE_STANCE' ||
        this.kickBall.phase === 'KICK_WINDUP' ||
        this.kickBall.phase === 'KICK_STRIKE' ||
        this.kickBall.phase === 'KICK_FOLLOW_THROUGH');
    if (this.turnActivity > 0.03 && !kickSkipTurnStep) {
      targetPose = applySteppedTurnPose(targetPose, this.turnStepPhase, this.lastTurnDir, this.turnActivity);
    }

    // Apply coordinated eye controller parameters cleanly on top of body pose
    targetPose = {
      ...targetPose,
      eyeOpen: eyeCtrl.eyeOpen,
      eyeClose: eyeCtrl.eyeClose,
      eyeGazeX: eyeCtrl.eyeGazeX,
      eyeGazeY: eyeCtrl.eyeGazeY,
      happyEyes: eyeCtrl.happyEyes,
    };

    const blendSpeed =
      this.state === 'kickBall'
        ? 24.0
        : this.ballPlay.isActive() && !this.ballPlay.isCommittedToEdgeExit()
        ? 13.0
        : this.state === 'walk' ||
          this.state === 'run' ||
          this.state === 'zoomies' ||
          this.state === 'hide' ||
          this.state === 'playBall'
        ? 20.0
        : this.feedingPhase === 'PICKING_UP' || this.feedingPhase === 'EATING' || this.feedingPhase === 'FINISHING'
        ? 18.0
        : this.state === 'sleep'
        ? 3.8
        : this.state === 'pet' && this.hugPhase !== 'NONE'
        ? this.hugPhase === 'AFFECTIONATE_WIGGLE'
          ? 12.0
          : 9.0
        : this.state === 'pickup' || this.state === 'drag' || this.state === 'fall'
        ? 18.0
        : 9.5;

    const prevPose = this.pose;
    const baseT = smoothFactor(blendSpeed, dt);
    this.pose = lerpPose(prevPose, targetPose, baseT);
    // Preserve crisp world-pinned stance & lifted swing footsteps during in-place stepped turns & fast kick strikes
    if (this.turnActivity > 0.03 || this.state === 'kickBall') {
      const samePosture = Math.abs(targetPose.upright - prevPose.upright) < 0.08;
      const limbRate =
        this.state === 'kickBall'
          ? 85.0
          : this.turnActivity > 0.75 && samePosture
          ? 120.0
          : Math.max(blendSpeed, 38.0);
      const limbT = smoothFactor(limbRate, dt);
      this.pose.hindPawL = lerpVec3(prevPose.hindPawL, targetPose.hindPawL, limbT);
      this.pose.hindPawR = lerpVec3(prevPose.hindPawR, targetPose.hindPawR, limbT);
      if (targetPose.upright < 0.55) {
        this.pose.frontPawL = lerpVec3(prevPose.frontPawL, targetPose.frontPawL, limbT);
        this.pose.frontPawR = lerpVec3(prevPose.frontPawR, targetPose.frontPawR, limbT);
        this.pose.frontElbowL = lerpVec3(prevPose.frontElbowL, targetPose.frontElbowL, limbT);
        this.pose.frontElbowR = lerpVec3(prevPose.frontElbowR, targetPose.frontElbowR, limbT);
        this.pose.frontShoulderL = lerpVec3(prevPose.frontShoulderL, targetPose.frontShoulderL, limbT);
        this.pose.frontShoulderR = lerpVec3(prevPose.frontShoulderR, targetPose.frontShoulderR, limbT);
      }
    }
    // Keep blink, gaze, and world-anchored held seed crisp without lagging from stale pose defaults
    const dropHappyBoost =
      this.fileDropReactionTimer > 0 ? 0.38 * Math.sin((this.fileDropReactionTimer / 1.1) * Math.PI) : 0;
    this.pose.eyeOpen = eyeCtrl.eyeOpen;
    this.pose.eyeClose = eyeCtrl.eyeClose;
    this.pose.eyeGazeX = eyeCtrl.eyeGazeX;
    this.pose.eyeGazeY = eyeCtrl.eyeGazeY;
    this.pose.happyEyes = clamp(eyeCtrl.happyEyes + dropHappyBoost, 0, 1);
    this.pose.heldSeedAmount = targetPose.heldSeedAmount;
    this.pose.heldSeedPos = targetPose.heldSeedPos;
    this.pose.heldSeedSpin = targetPose.heldSeedSpin;
    this.pose.heldSeedTilt = targetPose.heldSeedTilt;
    this.pose.seedBite = targetPose.seedBite;
    this.pose.mouthOpen = targetPose.mouthOpen;
    // Drive visible chest/belly inhale & deep relieved exhale wave during post-zoomies recovery
    if (
      this.state === 'zoomies' &&
      this.zoomiesOut?.phase === 'recovering' &&
      this.zoomiesOut.recoveryStep === 'exhale' &&
      this.zoomiesOut.exhaleProgress >= 0
    ) {
      const eu = clamp(this.zoomiesOut.exhaleProgress, 0, 1);
      this.pose.breathPhase =
        eu < 0.24
          ? lerp(-Math.PI * 0.5, Math.PI * 0.5, eu / 0.24)
          : lerp(Math.PI * 0.5, Math.PI * 1.5, (eu - 0.24) / 0.76);
    } else {
      this.pose.breathPhase = this.totalTime * (this.state === 'sleep' ? 2.1 : 3.4);
    }
    this.pose.squash =
      this.state === 'zoomies' ? this.squashVal : clamp(this.squashVal + targetPose.squash, -0.14, 0.16);
  }

  public emitParticle(
    kind: Particle2D['kind'],
    x: number,
    y: number,
    vxOverride?: number,
    vyOverride?: number,
    colorOverride?: string
  ): void {
    const maxAge =
      kind === 'shaving'
        ? vxOverride !== undefined
          ? 0.95
          : 4.5
        : kind === 'zzz'
        ? 2.2
        : kind === 'husk'
        ? 1.4
        : kind === 'exhale'
        ? 0.95 + Math.random() * 0.25
        : 1.5;
    const vx =
      vxOverride !== undefined
        ? vxOverride
        : kind === 'shaving'
        ? (Math.random() - 0.5) * 35
        : kind === 'husk'
        ? (Math.random() - 0.5) * 90
        : (Math.random() - 0.5) * 24;
    const vy =
      vyOverride !== undefined
        ? vyOverride
        : kind === 'heart' || kind === 'zzz' || kind === 'sparkle'
        ? -42 - Math.random() * 25
        : kind === 'husk'
        ? -65 - Math.random() * 40
        : kind === 'exhale'
        ? -18 - Math.random() * 14
        : 8;

    const shavingPalette = ['#f6e6c4', '#ecd09a', '#ddb676', '#c99859'];
    const defaultColor =
      kind === 'heart'
        ? '#f398a8'
        : kind === 'zzz'
        ? '#9cc8ec'
        : kind === 'shaving'
        ? shavingPalette[this.nextParticleId % shavingPalette.length]
        : kind === 'exhale'
        ? '#fff9f2'
        : '#7d6c5d';

    this.particles.push({
      id: this.nextParticleId++,
      kind,
      x,
      y,
      vx,
      vy,
      size:
        kind === 'heart'
          ? 16
          : kind === 'zzz'
          ? 18
          : kind === 'shaving'
          ? 11 + Math.random() * 4
          : kind === 'exhale'
          ? 9 + Math.random() * 4
          : 6,
      alpha: kind === 'exhale' ? 0.55 : 1,
      rotation: (Math.random() - 0.5) * 1.4,
      vr:
        kind === 'exhale'
          ? (Math.random() - 0.5) * 0.9
          : kind === 'shaving' && vxOverride !== undefined
          ? (Math.random() - 0.5) * 6.5
          : (Math.random() - 0.5) * 2.5,
      age: 0,
      maxAge,
      color: colorOverride ?? defaultColor,
    });

    if (this.particles.length > 48) {
      this.particles.shift();
    }
  }

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      p.age += dt;
      if (p.kind === 'husk') {
        p.vy += 320 * dt;
      } else if (p.kind === 'shaving') {
        p.vx *= Math.pow(0.22, dt);
        p.vy += 210 * dt;
        if (p.y > this.floorY + 3 * this.scale) {
          p.y = this.floorY + 3 * this.scale;
          p.vy = 0;
          p.vx *= 0.4;
          p.vr *= 0.3;
        }
      } else if (p.kind === 'exhale') {
        p.vx *= Math.pow(0.28, dt);
        p.vy -= 10 * dt;
        p.size += 11 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vr * dt;
      const u = clamp(p.age / p.maxAge, 0, 1);
      p.alpha = p.kind === 'exhale' ? 0.58 * Math.sin(u * Math.PI) * (1 - u * 0.3) : clamp(1 - u, 0, 1);
    }
    this.particles = this.particles.filter((p) => p.age < p.maxAge);
  }
}
