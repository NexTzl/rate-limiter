import type { IncomingMessage, ServerResponse } from "node:http";
import type { Limiter } from "./types.ts";

export type Handler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;

export interface RateLimitOptions {
  limiter: Limiter;
  /**
   * Como identificar quem esta pedindo. O padrao e o IP da conexao. Atras de um
   * proxy reverso o IP seria sempre o do proxy: nesse caso passe uma funcao que
   * leia o cabecalho que SEU proxy define (nao confie em cabecalhos do cliente).
   */
  key?: (req: IncomingMessage) => string;
}

const defaultKey = (req: IncomingMessage): string => req.socket.remoteAddress ?? "desconhecido";

/** Envolve um handler HTTP: responde 429 com Retry-After quando o limite estoura. */
export function rateLimit(handler: Handler, options: RateLimitOptions): Handler {
  const keyOf = options.key ?? defaultKey;
  return (req, res) => {
    const decision = options.limiter.check(keyOf(req));
    res.setHeader("RateLimit-Limit", String(decision.limit));
    res.setHeader("RateLimit-Remaining", String(decision.remaining));

    if (decision.allowed) return handler(req, res);

    const retryAfterSeconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
    res.setHeader("Retry-After", String(retryAfterSeconds));
    res.writeHead(429, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "muitas requisicoes", retryAfterSeconds }));
  };
}

/** Executa `sweep()` periodicamente para liberar memoria de chaves ociosas. Devolve a funcao que para. */
export function startSweeper(limiter: Limiter, intervalMs = 60_000): () => void {
  const timer = setInterval(() => limiter.sweep(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
