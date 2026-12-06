import { assertCost, assertPositive, type Clock, type Decision, type Limiter } from "./types.ts";

interface Entry {
  at: number;
  cost: number;
}

export interface SlidingWindowOptions {
  /** Maximo de unidades em qualquer janela de `windowMs`. */
  limit: number;
  windowMs: number;
  now?: Clock;
}

/**
 * Janela deslizante exata (log de eventos): em qualquer intervalo de `windowMs`
 * nunca passam mais que `limit` unidades, sem a rajada de borda da janela fixa.
 * Custa memoria proporcional ao numero de pedidos dentro da janela.
 */
export class SlidingWindowLog implements Limiter {
  private logs = new Map<string, Entry[]>();
  private limit: number;
  private windowMs: number;
  private now: Clock;

  constructor(options: SlidingWindowOptions) {
    assertPositive(options.limit, "limit");
    assertPositive(options.windowMs, "windowMs");
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.logs.size;
  }

  private live(entries: Entry[], now: number): Entry[] {
    const cutoff = now - this.windowMs;
    return entries.filter((e) => e.at > cutoff);
  }

  check(key: string, cost = 1): Decision {
    assertCost(cost, this.limit);
    const now = this.now();
    const entries = this.live(this.logs.get(key) ?? [], now);
    const used = entries.reduce((sum, e) => sum + e.cost, 0);

    if (used + cost <= this.limit) {
      entries.push({ at: now, cost });
      this.logs.set(key, entries);
      return { allowed: true, limit: this.limit, remaining: this.limit - used - cost, retryAfterMs: 0 };
    }

    // Espera ate expirarem entradas suficientes (as mais antigas primeiro).
    let freed = 0;
    let retryAfterMs = this.windowMs;
    for (const e of entries) {
      freed += e.cost;
      if (used - freed + cost <= this.limit) {
        retryAfterMs = e.at + this.windowMs - now;
        break;
      }
    }
    if (entries.length > 0) this.logs.set(key, entries);
    else this.logs.delete(key);
    return { allowed: false, limit: this.limit, remaining: Math.max(0, this.limit - used), retryAfterMs };
  }

  sweep(): number {
    const now = this.now();
    let removed = 0;
    for (const [key, entries] of this.logs) {
      if (this.live(entries, now).length === 0) {
        this.logs.delete(key);
        removed++;
      }
    }
    return removed;
  }
}
