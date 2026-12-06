import { assertCost, assertPositive, type Clock, type Decision, type Limiter } from "./types.ts";

interface Counter {
  windowStart: number;
  count: number;
}

export interface FixedWindowOptions {
  limit: number;
  windowMs: number;
  now?: Clock;
}

/**
 * Janela fixa: um contador por intervalo alinhado ao relogio. E o mais barato
 * (O(1) de memoria por chave), mas permite ate 2x `limit` numa rajada que
 * cruza a fronteira entre duas janelas.
 */
export class FixedWindow implements Limiter {
  private counters = new Map<string, Counter>();
  private limit: number;
  private windowMs: number;
  private now: Clock;

  constructor(options: FixedWindowOptions) {
    assertPositive(options.limit, "limit");
    assertPositive(options.windowMs, "windowMs");
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.counters.size;
  }

  private startOf(now: number): number {
    return Math.floor(now / this.windowMs) * this.windowMs;
  }

  check(key: string, cost = 1): Decision {
    assertCost(cost, this.limit);
    const now = this.now();
    const windowStart = this.startOf(now);
    const current = this.counters.get(key);
    const count = current && current.windowStart === windowStart ? current.count : 0;

    if (count + cost <= this.limit) {
      this.counters.set(key, { windowStart, count: count + cost });
      return { allowed: true, limit: this.limit, remaining: this.limit - count - cost, retryAfterMs: 0 };
    }
    return { allowed: false, limit: this.limit, remaining: this.limit - count, retryAfterMs: windowStart + this.windowMs - now };
  }

  sweep(): number {
    const windowStart = this.startOf(this.now());
    let removed = 0;
    for (const [key, counter] of this.counters) {
      if (counter.windowStart !== windowStart) {
        this.counters.delete(key);
        removed++;
      }
    }
    return removed;
  }
}
