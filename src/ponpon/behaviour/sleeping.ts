import { PONPON_CONFIG } from '../config';

export class SleepController {
  public inactivitySec = 0;
  public sleepDurationSec = 0;
  public manualSleep = false;
  private zSpawnTimer = 0;
  private zCount = 0;
  private breathTimer = 2.2;
  private digBurstsDone = 0;
  private shavingsSpawned = false;

  public resetInactivity(): void {
    this.inactivitySec = 0;
  }

  public tickAwake(dt: number, canAutoSleep: boolean): boolean {
    if (!canAutoSleep) return false;
    this.inactivitySec += dt;
    return this.inactivitySec >= PONPON_CONFIG.SLEEP_INACTIVITY_SEC;
  }

  public enterSleep(manual: boolean): void {
    this.manualSleep = manual;
    this.sleepDurationSec = 0;
    this.zSpawnTimer = 0.85;
    this.zCount = 0;
    this.breathTimer = 2.4;
    this.digBurstsDone = 0;
    this.shavingsSpawned = false;
  }

  public tickSleeping(dt: number): {
    spawnShavings: boolean;
    spawnDigBurst: boolean;
    spawnZ: boolean;
    zAlt: boolean;
    spawnBreath: boolean;
  } {
    this.sleepDurationSec += dt;
    this.zSpawnTimer -= dt;
    this.breathTimer -= dt;

    let spawnShavings = false;
    if (!this.shavingsSpawned && this.sleepDurationSec > 0.22) {
      this.shavingsSpawned = true;
      spawnShavings = true;
    }

    let spawnDigBurst = false;
    if (this.digBurstsDone === 0 && this.sleepDurationSec > 0.14) {
      this.digBurstsDone = 1;
      spawnDigBurst = true;
    } else if (this.digBurstsDone === 1 && this.sleepDurationSec > 0.36) {
      this.digBurstsDone = 2;
      spawnDigBurst = true;
    }

    let spawnZ = false;
    let zAlt = false;
    if (this.zSpawnTimer <= 0) {
      this.zSpawnTimer = 1.55;
      spawnZ = true;
      zAlt = this.zCount % 2 === 1;
      this.zCount++;
    }

    let spawnBreath = false;
    if (this.breathTimer <= 0) {
      this.breathTimer = 2.9;
      spawnBreath = true;
    }

    return { spawnShavings, spawnDigBurst, spawnZ, zAlt, spawnBreath };
  }

  public exitSleep(): void {
    this.manualSleep = false;
    this.inactivitySec = 0;
    this.sleepDurationSec = 0;
  }
}
