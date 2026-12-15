import type { FeedingPhase, HamsterState, HugAffectionPhase } from '../types';
import type {
  FirstArrivalBehaviorMode,
  FirstArrivalBubble,
  FirstArrivalProgressPatch,
  FirstArrivalRecord,
  FirstArrivalStage,
} from './types';

export interface FirstArrivalStepInput {
  dt: number;
  petVisible: boolean;
  petState: HamsterState;
  hugPhase: HugAffectionPhase;
  feedingPhase: FeedingPhase;
  hasActiveSeed: boolean;
  meaningfulCursorContact: boolean;
  bubbleHovered: boolean;
  higherPriorityBubbleActive: boolean;
}

export interface FirstArrivalStepOutput {
  active: boolean;
  stage: FirstArrivalStage;
  behaviorMode: FirstArrivalBehaviorMode;
  bubble: FirstArrivalBubble | null;
  triggerCuriousNotice: boolean;
  progressPatches: FirstArrivalProgressPatch[];
}

export const ARRIVAL_DIALOGUE: Record<
  'arrival_1' | 'arrival_2' | 'who_are_you' | 'hungry_1' | 'hungry_2' | 'fed_thanks',
  string
> = {
  arrival_1: 'Where am I?',
  arrival_2: 'Did I get lost?',
  who_are_you: 'Who are you?',
  hungry_1: "I'm so hungry...",
  hungry_2: 'Can you give me a seed?',
  fed_thanks: 'Ooh, a seed! Thank you!',
};

const TIMINGS = {
  INITIAL_PAUSE_SEC: 1.6,
  RESUME_PAUSE_SEC: 0.75,
  LINE_DURATION_ARRIVAL_1_SEC: 3.4,
  GAP_AFTER_ARRIVAL_1_SEC: 0.9,
  LINE_DURATION_ARRIVAL_2_SEC: 3.5,
  GAP_AFTER_ARRIVAL_2_SEC: 0.85,
  AWAIT_CONTACT_TIMEOUT_SEC: 16.0,
  WHO_DELAY_SEC: 0.28,
  LINE_DURATION_WHO_SEC: 3.6,
  GAP_AFTER_WHO_SEC: 1.05,
  LINE_DURATION_HUNGRY_1_SEC: 3.4,
  GAP_AFTER_HUNGRY_1_SEC: 0.95,
  LINE_DURATION_HUNGRY_2_SEC: 5.2,
  FED_THANKS_DURATION_SEC: 3.6,
};

export class FirstArrivalController {
  private hydrated = false;
  private active = false;
  private completed = false;
  private stage: FirstArrivalStage = 'done';
  private installId = '';
  private stageElapsed = 0;
  private phase: 'delay' | 'showing' | 'gap' = 'delay';
  private cursorContactSeen = false;
  private fedDuringIntro = false;
  private whoNoticeFired = false;
  private pendingPatches: FirstArrivalProgressPatch[] = [];

  public isHydrated(): boolean {
    return this.hydrated;
  }

  public isActive(): boolean {
    return this.active;
  }

  public isCompleted(): boolean {
    return this.completed;
  }

  public getStage(): FirstArrivalStage {
    return this.stage;
  }

  public hydrate(record: FirstArrivalRecord | null): void {
    this.hydrated = true;
    this.pendingPatches = [];
    this.whoNoticeFired = false;

    if (!record || record.status === 'completed' || record.stage === 'done') {
      this.active = false;
      this.completed = true;
      this.stage = 'done';
      this.installId = record?.installId ?? '';
      return;
    }

    this.active = true;
    this.completed = false;
    this.installId = record.installId;
    this.cursorContactSeen = Boolean(record.cursorContactSeen);
    this.fedDuringIntro = Boolean(record.fedDuringIntro);
    this.stage = record.stage;
    this.stageElapsed = 0;

    if (record.stage === 'arrival_1') {
      this.phase = 'delay';
    } else if (record.stage === 'await_contact') {
      this.phase = 'showing';
    } else if (record.stage === 'fed_thanks') {
      this.phase = 'showing';
    } else {
      // Mid-sequence crash resume: brief natural settle before showing current uncompleted line
      this.phase = 'delay';
    }
  }

  private queuePatch(patch: FirstArrivalProgressPatch): void {
    this.pendingPatches.push(patch);
  }

  private enterStage(next: FirstArrivalStage, initialPhase: 'delay' | 'showing'): void {
    this.stage = next;
    this.phase = initialPhase;
    this.stageElapsed = 0;
    this.queuePatch({ stage: next });
  }

  private complete(reason: string): void {
    this.active = false;
    this.completed = true;
    this.stage = 'done';
    this.queuePatch({
      stage: 'done',
      status: 'completed',
      reason,
      cursorContactSeen: this.cursorContactSeen,
      fedDuringIntro: this.fedDuringIntro,
    });
  }

  public dismissCurrentBubble(): FirstArrivalProgressPatch[] {
    if (!this.active || this.phase !== 'showing') {
      return [];
    }

    switch (this.stage) {
      case 'arrival_1':
        this.enterStage('arrival_2', 'delay');
        this.stageElapsed = TIMINGS.RESUME_PAUSE_SEC - 0.3;
        break;
      case 'arrival_2':
        if (this.cursorContactSeen) {
          this.enterStage('who_are_you', 'delay');
        } else {
          this.enterStage('await_contact', 'showing');
        }
        break;
      case 'who_are_you':
        this.enterStage('hungry_1', 'delay');
        break;
      case 'hungry_1':
        this.enterStage('hungry_2', 'delay');
        break;
      case 'hungry_2':
        this.complete('completed-sequence');
        break;
      case 'fed_thanks':
        this.complete('completed-with-seed');
        break;
      default:
        break;
    }

    const out = this.pendingPatches.slice();
    this.pendingPatches = [];
    return out;
  }

  private computeBehaviorMode(): FirstArrivalBehaviorMode {
    if (!this.active) return 'none';
    if (this.stage === 'who_are_you') return 'curious_contact';
    if (this.stage === 'hungry_1' || this.stage === 'hungry_2') return 'hungry';
    if (this.stage === 'fed_thanks') return 'none';
    return 'lost';
  }

  private currentBubble(): FirstArrivalBubble | null {
    if (!this.active || this.phase !== 'showing') return null;
    if (
      this.stage === 'arrival_1' ||
      this.stage === 'arrival_2' ||
      this.stage === 'who_are_you' ||
      this.stage === 'hungry_1' ||
      this.stage === 'hungry_2' ||
      this.stage === 'fed_thanks'
    ) {
      return {
        id: `${this.installId}:${this.stage}`,
        stage: this.stage,
        text: ARRIVAL_DIALOGUE[this.stage],
      };
    }
    return null;
  }

  public step(input: FirstArrivalStepInput): FirstArrivalStepOutput {
    if (!this.hydrated || !this.active || this.completed) {
      return {
        active: false,
        stage: this.stage,
        behaviorMode: 'none',
        bubble: null,
        triggerCuriousNotice: false,
        progressPatches: [],
      };
    }

    const dt = Math.min(Math.max(input.dt, 0), 0.1);
    let triggerCuriousNotice = false;

    // 1. Track meaningful cursor contact (one-time)
    if (input.meaningfulCursorContact && !this.cursorContactSeen) {
      this.cursorContactSeen = true;
      this.queuePatch({ cursorContactSeen: true });
      if (this.stage === 'arrival_1' || this.stage === 'arrival_2' || this.stage === 'await_contact') {
        triggerCuriousNotice = true;
      }
    }

    // 2. Track user feeding Ponpon at any point during the intro
    const seedDetected = input.hasActiveSeed || input.feedingPhase !== 'NONE';
    if (seedDetected && !this.fedDuringIntro) {
      this.fedDuringIntro = true;
      this.queuePatch({ fedDuringIntro: true });
      if (this.stage !== 'fed_thanks') {
        // Cancel pending hunger lines immediately & prepare warm thank-you once eating/satisfied
        this.enterStage('fed_thanks', 'delay');
      }
    }

    const userBusy =
      input.hugPhase !== 'NONE' ||
      ['pickup', 'drag', 'fall', 'pet', 'zoomies'].includes(input.petState) ||
      (input.petState === 'eat' && this.stage !== 'fed_thanks');

    // Do not advance timers while hidden, dragged/petted, or waiting on a higher-priority bubble
    const blockedByVisibilityOrPriority = !input.petVisible || input.higherPriorityBubbleActive;
    const pauseReadingTimer = this.phase === 'showing' && input.bubbleHovered;

    if (!blockedByVisibilityOrPriority && (!userBusy || this.stage === 'fed_thanks') && !pauseReadingTimer) {
      this.stageElapsed += dt;
    }

    // 3. Stage progression
    if (!blockedByVisibilityOrPriority) {
      switch (this.stage) {
        case 'arrival_1': {
          const delayNeed = TIMINGS.INITIAL_PAUSE_SEC;
          if (this.phase === 'delay' && this.stageElapsed >= delayNeed) {
            this.phase = 'showing';
            this.stageElapsed = 0;
          } else if (this.phase === 'showing' && this.stageElapsed >= TIMINGS.LINE_DURATION_ARRIVAL_1_SEC) {
            this.phase = 'gap';
            this.stageElapsed = 0;
          } else if (this.phase === 'gap' && this.stageElapsed >= TIMINGS.GAP_AFTER_ARRIVAL_1_SEC) {
            this.enterStage('arrival_2', 'showing');
          }
          break;
        }

        case 'arrival_2': {
          if (this.phase === 'delay' && this.stageElapsed >= TIMINGS.RESUME_PAUSE_SEC) {
            this.phase = 'showing';
            this.stageElapsed = 0;
          } else if (this.phase === 'showing' && this.stageElapsed >= TIMINGS.LINE_DURATION_ARRIVAL_2_SEC) {
            this.phase = 'gap';
            this.stageElapsed = 0;
          } else if (this.phase === 'gap' && this.stageElapsed >= TIMINGS.GAP_AFTER_ARRIVAL_2_SEC) {
            if (this.cursorContactSeen) {
              this.enterStage('who_are_you', 'delay');
            } else {
              this.enterStage('await_contact', 'showing');
            }
          }
          break;
        }

        case 'await_contact': {
          if (this.cursorContactSeen && !userBusy) {
            this.enterStage('who_are_you', 'delay');
          } else if (this.stageElapsed >= TIMINGS.AWAIT_CONTACT_TIMEOUT_SEC) {
            this.enterStage('hungry_1', 'showing');
          }
          break;
        }

        case 'who_are_you': {
          if (this.phase === 'delay' && this.stageElapsed >= TIMINGS.WHO_DELAY_SEC && !userBusy) {
            this.phase = 'showing';
            this.stageElapsed = 0;
            if (!this.whoNoticeFired) {
              this.whoNoticeFired = true;
              triggerCuriousNotice = true;
            }
          } else if (this.phase === 'showing' && this.stageElapsed >= TIMINGS.LINE_DURATION_WHO_SEC) {
            this.phase = 'gap';
            this.stageElapsed = 0;
          } else if (this.phase === 'gap' && this.stageElapsed >= TIMINGS.GAP_AFTER_WHO_SEC) {
            this.enterStage('hungry_1', 'showing');
          }
          break;
        }

        case 'hungry_1': {
          if (this.phase === 'delay' && this.stageElapsed >= TIMINGS.RESUME_PAUSE_SEC) {
            this.phase = 'showing';
            this.stageElapsed = 0;
          } else if (this.phase === 'showing' && this.stageElapsed >= TIMINGS.LINE_DURATION_HUNGRY_1_SEC) {
            this.phase = 'gap';
            this.stageElapsed = 0;
          } else if (this.phase === 'gap' && this.stageElapsed >= TIMINGS.GAP_AFTER_HUNGRY_1_SEC) {
            this.enterStage('hungry_2', 'showing');
          }
          break;
        }

        case 'hungry_2': {
          if (this.phase === 'delay' && this.stageElapsed >= TIMINGS.RESUME_PAUSE_SEC) {
            this.phase = 'showing';
            this.stageElapsed = 0;
          } else if (this.phase === 'showing' && this.stageElapsed >= TIMINGS.LINE_DURATION_HUNGRY_2_SEC) {
            this.complete('completed-sequence');
          }
          break;
        }

        case 'fed_thanks': {
          if (this.phase === 'delay') {
            const readyToThank =
              input.feedingPhase === 'EATING' ||
              input.feedingPhase === 'FINISHING' ||
              input.feedingPhase === 'SATISFIED' ||
              input.feedingPhase === 'RETURNING' ||
              (input.feedingPhase === 'NONE' && !input.hasActiveSeed && this.stageElapsed >= 0.45) ||
              this.stageElapsed >= 7.0;
            if (readyToThank && !input.higherPriorityBubbleActive) {
              this.phase = 'showing';
              this.stageElapsed = 0;
            }
          } else if (this.phase === 'showing' && this.stageElapsed >= TIMINGS.FED_THANKS_DURATION_SEC) {
            this.complete('completed-with-seed');
          }
          break;
        }

        case 'done':
        default:
          break;
      }
    }

    const patches = this.pendingPatches.slice();
    this.pendingPatches = [];

    return {
      active: this.active,
      stage: this.stage,
      behaviorMode: this.computeBehaviorMode(),
      bubble: input.higherPriorityBubbleActive ? null : this.currentBubble(),
      triggerCuriousNotice,
      progressPatches: patches,
    };
  }
}
