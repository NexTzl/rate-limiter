import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { rateLimit, startSweeper, TokenBucket } from "../src/index.ts";

async function withServer(
  limiter: TokenBucket,
  key: ((req: import("node:http").IncomingMessage) => string) | undefined,
  run: (url: string) => Promise<void>,
) {
  const server = createServer(
    rateLimit((_req, res) => void res.end("ok"), key ? { limiter, key } : { limiter }),
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test("middleware: passa dentro do limite e responde 429 com Retry-After ao estourar", async () => {
  let t = 0;
  const limiter = new TokenBucket({ capacity: 2, refillPerSecond: 1, now: () => t });
  await withServer(limiter, undefined, async (url) => {
    const first = await fetch(url);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("ratelimit-limit"), "2");
    assert.equal(first.headers.get("ratelimit-remaining"), "1");
    await fetch(url);

    const blocked = await fetch(url);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("retry-after"), "1");
    assert.equal(blocked.headers.get("ratelimit-remaining"), "0");
    const body = (await blocked.json()) as { retryAfterSeconds: number };
    assert.equal(body.retryAfterSeconds, 1);

    t += 1000; // reposicao de 1 token
    assert.equal((await fetch(url)).status, 200);
  });
});

test("middleware: funcao de chave separa os clientes", async () => {
  const limiter = new TokenBucket({ capacity: 1, refillPerSecond: 0.001 });
  await withServer(limiter, (req) => String(req.headers["x-cliente"] ?? "anonimo"), async (url) => {
    const get = (cliente: string) => fetch(url, { headers: { "x-cliente": cliente } });
    assert.equal((await get("ana")).status, 200);
    assert.equal((await get("ana")).status, 429);
    assert.equal((await get("bia")).status, 200);
  });
});

test("startSweeper chama sweep periodicamente e pode ser parado", async () => {
  let sweeps = 0;
  const fake = { check: () => ({ allowed: true, limit: 1, remaining: 1, retryAfterMs: 0 }), sweep: () => ++sweeps, size: 0 };
  const stop = startSweeper(fake, 10);
  await new Promise((r) => setTimeout(r, 55));
  stop();
  const seen = sweeps;
  assert.ok(seen >= 2, `esperava >= 2 varreduras, houve ${seen}`);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(sweeps, seen);
});
