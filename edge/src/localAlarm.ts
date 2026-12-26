export interface AlarmLimits {
  critC: number;
  clearC: number;
}

export type AlarmLogger = (message: string) => void;

export class LocalAlarm {
  active = false;

  constructor(
    readonly limits: AlarmLimits,
    private readonly log: AlarmLogger = console.log,
  ) {
    if (!Number.isFinite(limits.critC) || !Number.isFinite(limits.clearC)) {
      throw new Error("EDGE_CRIT_C and EDGE_CLEAR_C must be finite numbers");
    }
    if (limits.clearC >= limits.critC) {
      throw new Error("EDGE_CLEAR_C must be below EDGE_CRIT_C");
    }
  }

  observe(temperatureC: number): void {
    if (!this.active && temperatureC >= this.limits.critC) {
      this.active = true;
      this.log(
        `local alarm started temp=${temperatureC} crit=${this.limits.critC} clear=${this.limits.clearC}`,
      );
      return;
    }
    if (this.active && temperatureC < this.limits.clearC) {
      this.active = false;
      this.log(
        `local alarm cleared temp=${temperatureC} crit=${this.limits.critC} clear=${this.limits.clearC}`,
      );
    }
  }
}

export function loadAlarmLimits(env: NodeJS.ProcessEnv = process.env): AlarmLimits {
  return {
    critC: Number(env.EDGE_CRIT_C ?? "32"),
    clearC: Number(env.EDGE_CLEAR_C ?? "30"),
  };
}
