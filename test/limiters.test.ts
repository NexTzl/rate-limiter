import assert from "node:assert/strict";
import { test } from "node:test";
import { FixedWindow, SlidingWindowLog, TokenBucket } from "../src/index.ts";

function fakeClock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => void (t += ms), set: (ms: number) => void (t = ms) };
}

// --- token bucket ----------------------------------------------------------

test("token bucket: permite rajada ate a capacidade e depois nega com retryAfter", () => {
  const c = fakeClock();
  const tb = new TokenBucket({ capacity: 5, refillPerSecond: 1, now: c.now });
  for (let i = 4; i >= 0; i--) {
    const d = tb.check("a");
    assert.equal(d.allowed, true);
    assert.equal(d.remaining, i);
  }
  const denied = tb.check("a");
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterMs, 1000);
});

test("token bucket: repoe de forma continua e respeita o teto", () => {
  const c = fakeClock();
  const tb = new TokenBucket({ capacity: 5, refillPerSecond: 2, now: c.now });
  for (let i = 0; i < 5; i++) tb.check("a");
  c.advance(500); // +1 token
  assert.equal(tb.check("a").allowed, true);
  assert.equal(tb.check("a").allowed, false);
  c.advance(60_000); // muito tempo: nao passa de 5
  assert.equal(tb.check("a").remaining, 4);
});

test("token bucket: custo maior que 1 e retryAfter proporcional", () => {
  const c = fakeClock();
  const tb = new TokenBucket({ capacity: 10, refillPerSecond: 5, now: c.now });
  assert.equal(tb.check("a", 8).allowed, true); // sobram 2
  const d = tb.check("a", 5); // faltam 3 tokens -> 600ms
  assert.equal(d.allowed, false);
  assert.equal(d.retryAfterMs, 600);
  c.advance(600);
  assert.equal(tb.check("a", 5).allowed, true);
});

test("token bucket: chaves sao independentes", () => {
  const c = fakeClock();
  const tb = new TokenBucket({ capacity: 1, refillPerSecond: 1, now: c.now });
  assert.equal(tb.check("a").allowed, true);
  assert.equal(tb.check("a").allowed, false);
  assert.equal(tb.check("b").allowed, true);
});

test("token bucket: sweep remove so baldes que voltaram a ficar cheios", () => {
  const c = fakeClock();
  const tb = new TokenBucket({ capacity: 2, refillPerSecond: 1, now: c.now });
  tb.check("a");
  tb.check("b");
  tb.check("b");
  assert.equal(tb.size, 2);
  c.advance(1000); // "a" recupera 1 token (cheio); "b" ainda tem 1 de 2
  assert.equal(tb.sweep(), 1);
  assert.equal(tb.size, 1);
  c.advance(1000);
  assert.equal(tb.sweep(), 1);
  assert.equal(tb.size, 0);
});

// --- janela deslizante -----------------------------------------------------

test("janela deslizante: nunca passa do limite em qualquer intervalo", () => {
  const c = fakeClock(10_000);
  const sw = new SlidingWindowLog({ limit: 3, windowMs: 1000, now: c.now });
  c.set(10_900);
  for (let i = 0; i < 3; i++) assert.equal(sw.check("a").allowed, true);
  c.set(11_100); // so 200ms depois: a janela ainda contem os 3 de 10_900
  const d = sw.check("a");
  assert.equal(d.allowed, false);
  assert.equal(d.retryAfterMs, 800);
  c.set(11_900);
  assert.equal(sw.check("a").allowed, true);
});

test("janela deslizante: custo maior que 1 espera so o necessario", () => {
  const c = fakeClock();
  const sw = new SlidingWindowLog({ limit: 5, windowMs: 1000, now: c.now });
  sw.check("a", 2); // t=0
  c.advance(300);
  sw.check("a", 3); // t=300, total 5
  c.advance(100);
  const d = sw.check("a", 2); // precisa liberar 2: basta a entrada de t=0
  assert.equal(d.allowed, false);
  assert.equal(d.retryAfterMs, 600);
  const big = sw.check("a", 5); // precisa liberar tudo: espera a de t=300
  assert.equal(big.retryAfterMs, 900);
});

test("janela deslizante: sweep libera chaves cuja janela expirou", () => {
  const c = fakeClock();
  const sw = new SlidingWindowLog({ limit: 2, windowMs: 1000, now: c.now });
  sw.check("a");
  sw.check("b");
  assert.equal(sw.sweep(), 0);
  c.advance(1000);
  assert.equal(sw.sweep(), 2);
  assert.equal(sw.size, 0);
});

// --- janela fixa -----------------------------------------------------------

test("janela fixa: zera na fronteira e mostra a rajada de borda (ate 2x)", () => {
  const c = fakeClock();
  const fw = new FixedWindow({ limit: 3, windowMs: 1000, now: c.now });
  c.set(900);
  for (let i = 0; i < 3; i++) assert.equal(fw.check("a").allowed, true);
  const denied = fw.check("a");
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterMs, 100);
  c.set(1000); // nova janela: mais 3 passam, 6 pedidos em 100ms
  for (let i = 0; i < 3; i++) assert.equal(fw.check("a").allowed, true);
});

test("janela fixa: sweep remove contadores de janelas antigas", () => {
  const c = fakeClock();
  const fw = new FixedWindow({ limit: 3, windowMs: 1000, now: c.now });
  fw.check("a");
  assert.equal(fw.sweep(), 0);
  c.advance(1000);
  assert.equal(fw.sweep(), 1);
});

// --- validacao -------------------------------------------------------------

test("valida parametros e custo", () => {
  assert.throws(() => new TokenBucket({ capacity: 0, refillPerSecond: 1 }), RangeError);
  assert.throws(() => new TokenBucket({ capacity: 1, refillPerSecond: NaN }), RangeError);
  assert.throws(() => new SlidingWindowLog({ limit: 1, windowMs: -1 }), RangeError);
  assert.throws(() => new FixedWindow({ limit: 0, windowMs: 1000 }), RangeError);
  const tb = new TokenBucket({ capacity: 3, refillPerSecond: 1 });
  assert.throws(() => tb.check("a", 4), RangeError); // nunca caberia
  assert.throws(() => tb.check("a", 0), RangeError);
  assert.throws(() => tb.check("a", 1.5), RangeError);
});
