import { PONPON_CONFIG } from '../config';
import type { HamsterState } from '../types';

export interface AutonomousDecision {
  state: HamsterState;
  durationSec: number;
  targetX?: number;
  hideSide?: 'left' | 'right';
}

export class AutonomousScheduler {
  private nextActionTimer = 4.5;
  private lastChosen: HamsterState = 'idle';
  private cooldowns = new Map<HamsterState, number>();

  public reset(delaySec = 4.5): void {
    this.nextActionTimer = delaySec;
  }

  public tick(dt: number): void {
    this.nextActionTimer = Math.max(0, this.nextActionTimer - dt);
    for (const [key, remaining] of this.cooldowns.entries()) {
      const next = remaining - dt;
      if (next <= 0) {
        this.cooldowns.delete(key);
      } else {
        this.cooldowns.set(key, next);
      }
    }
  }

  public isReady(): boolean {
    return this.nextActionTimer <= 0;
  }

  public chooseNext(params: {
    currentX: number;
    screenWidth: number;
    ballActive: boolean;
    houseX: number;
    rng?: () => number;
  }): AutonomousDecision {
    const rand = params.rng ?? Math.random;
    const candidates: Array<{ state: HamsterState; weight: number; cooldown: number; minDur: number; maxDur: number }> = [
      { state: 'walk', weight: 32, cooldown: 2.0, minDur: 2.0, maxDur: 4.5 },
      { state: 'sniff', weight: 22, cooldown: 5.0, minDur: 1.8, maxDur: 3.2 },
      { state: 'lookAround', weight: 18, cooldown: 6.0, minDur: 2.2, maxDur: 3.8 },
      { state: 'groom', weight: 14, cooldown: 14.0, minDur: 2.8, maxDur: 4.6 },
      { state: 'run', weight: 8, cooldown: 16.0, minDur: 1.4, maxDur: 2.4 },
      { state: 'hide', weight: 7, cooldown: 26.0, minDur: 4.0, maxDur: 7.0 },
    ];

    if (params.ballActive) {
      candidates.push({ state: 'playBall', weight: 12, cooldown: 14.0, minDur: 2.5, maxDur: 4.2 });
    }

    const available = candidates.filter(
      (c) => !this.cooldowns.has(c.state) && c.state !== this.lastChosen
    );
    const pool = available.length > 0 ? available : candidates;
    const totalWeight = pool.reduce((sum, c) => sum + c.weight, 0);

    let r = rand() * totalWeight;
    let chosen = pool[0];
    for (const item of pool) {
      r -= item.weight;
      if (r <= 0) {
        chosen = item;
        break;
      }
    }

    this.lastChosen = chosen.state;
    this.cooldowns.set(chosen.state, chosen.cooldown);

    const minI = PONPON_CONFIG.AUTONOMOUS_MIN_INTERVAL_SEC;
    const maxI = PONPON_CONFIG.AUTONOMOUS_MAX_INTERVAL_SEC;
    this.nextActionTimer = minI + rand() * (maxI - minI);

    const durationSec = chosen.minDur + rand() * (chosen.maxDur - chosen.minDur);

    if (chosen.state === 'walk' || chosen.state === 'run') {
      const margin = PONPON_CONFIG.EDGE_PADDING_PX;
      const minX = margin;
      const maxX = Math.max(margin + 40, params.screenWidth - margin);
      // Pick a reasonable stroll destination away from currentX
      let targetX = minX + rand() * (maxX - minX);
      if (Math.abs(targetX - params.currentX) < 90) {
        targetX = params.currentX < (minX + maxX) * 0.5 ? Math.min(maxX, params.currentX + 180) : Math.max(minX, params.currentX - 180);
      }
      return { state: chosen.state, durationSec, targetX };
    }

    if (chosen.state === 'hide') {
      const hideSide = params.currentX < params.screenWidth * 0.5 ? 'left' : 'right';
      return { state: 'hide', durationSec, hideSide };
    }

    return { state: chosen.state, durationSec };
  }
}
