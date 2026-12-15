export type FirstArrivalStage =
  | 'arrival_1'
  | 'arrival_2'
  | 'await_contact'
  | 'who_are_you'
  | 'hungry_1'
  | 'hungry_2'
  | 'fed_thanks'
  | 'done';

export type FirstArrivalStatus = 'in_progress' | 'completed';

export type FirstArrivalBehaviorMode = 'none' | 'lost' | 'curious_contact' | 'hungry';

export interface FirstArrivalRecord {
  version: 1;
  status: FirstArrivalStatus;
  stage: FirstArrivalStage;
  reason: string;
  installId: string;
  startedAtMs: number;
  updatedAtMs: number;
  completedAtMs: number | null;
  cursorContactSeen: boolean;
  fedDuringIntro: boolean;
}

export interface FirstArrivalProgressPatch {
  stage?: FirstArrivalStage;
  status?: FirstArrivalStatus;
  cursorContactSeen?: boolean;
  fedDuringIntro?: boolean;
  reason?: string;
}

export interface FirstArrivalBubble {
  id: string;
  stage: FirstArrivalStage;
  text: string;
}
