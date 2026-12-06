import { assertCost, assertPositive, type Clock, type Decision, type Limiter } from "./types.ts";

interface Bucket {
  tokens: number;
  updatedAt: number;
}

export interface TokenBucketOptions {
  /** Maximo de tokens (tamanho da rajada permitida). */
  capacity: number;
  /** Tokens repostos por segundo. */
  refillPerSecond: number;
  now?: Clock;
}

/**
 * Balde de tokens: permite rajadas ate `capacity` e uma taxa media sustentada
 * de `refillPerSecond`. Os tokens sao repostos de forma continua (fracionaria).
 */
export class TokenBucket implements Limiter {
  private buckets = new Map<string, Bucket>();
  private capacity: number;
  private refillPerSecond: number;
  private now: Clock;

  constructor(options: TokenBucketOptions) {
    assertPositive(options.capacity, "capacity");
    assertPositive(options.refillPerSecond, "refillPerSecond");
    this.capacity = options.capacity;
    this.refillPerSecond = options.refillPerSecond;
    this.now = options.now ?? Date.now;
  }

  get size(): number {
    return this.buckets.size;
  }

  private refilled(bucket: Bucket, now: number): number {
    const elapsedSeconds = Math.max(0, now - bucket.updatedAt) / 1000;
    return Math.min(this.capacity, bucket.tokens + elapsedSeconds * this.refillPerSecond);
  }

  check(key: string, cost = 1): Decision {
    assertCost(cost, this.capacity);
    const now = this.now();
    const bucket = this.buckets.get(key) ?? { tokens: this.capacity, updatedAt: now };
    const tokens = this.refilled(bucket, now);

    if (tokens >= cost) {
      const left = tokens - cost;
      this.buckets.set(key, { tokens: left, updatedAt: now });
      return { allowed: true, limit: this.capacity, remaining: Math.floor(left), retryAfterMs: 0 };
    }

    this.buckets.set(key, { tokens, updatedAt: now });
    const retryAfterMs = Math.ceil(((cost - tokens) / this.refillPerSecond) * 1000);
    return { allowed: false, limit: this.capacity, remaining: Math.floor(tokens), retryAfterMs };
  }

  sweep(): number {
    const now = this.now();
    let removed = 0;
    for (const [key, bucket] of this.buckets) {
      // Balde que ja voltaria a estar cheio equivale a uma chave nova.
      if (this.refilled(bucket, now) >= this.capacity) {
        this.buckets.delete(key);
        removed++;
      }
    }
    return removed;
  }
}
