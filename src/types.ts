/** Fonte de tempo em epoch ms. Injetavel para testes deterministicos. */
export type Clock = () => number;

export interface Decision {
  allowed: boolean;
  /** Capacidade total do limitador. */
  limit: number;
  /** Quantas unidades ainda cabem agora (0 quando negado). */
  remaining: number;
  /** Quanto esperar ate o pedido caber; 0 quando permitido. */
  retryAfterMs: number;
}

export interface Limiter {
  /** Consome `cost` unidades da chave (padrao 1). Lanca RangeError se cost nunca couber. */
  check(key: string, cost?: number): Decision;
  /** Remove estado de chaves ociosas sem alterar nenhuma decisao futura. Devolve quantas removeu. */
  sweep(): number;
  /** Quantidade de chaves com estado em memoria. */
  readonly size: number;
}

export function assertCost(cost: number, limit: number): void {
  if (!Number.isInteger(cost) || cost < 1 || cost > limit) {
    throw new RangeError(`cost deve ser um inteiro entre 1 e ${limit}`);
  }
}

export function assertPositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${name} deve ser > 0`);
}
