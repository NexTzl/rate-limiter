// Compara os tres algoritmos com o mesmo trafego ficticio e um relogio simulado:
// 3 pedidos em t=900ms e 3 em t=1000ms, limite de 3 por segundo.
import { FixedWindow, SlidingWindowLog, TokenBucket, type Limiter } from "../src/index.ts";

let t = 0;
const now = () => t;
const algoritmos: Array<[string, Limiter]> = [
  ["janela fixa      ", new FixedWindow({ limit: 3, windowMs: 1000, now })],
  ["janela deslizante", new SlidingWindowLog({ limit: 3, windowMs: 1000, now })],
  ["token bucket     ", new TokenBucket({ capacity: 3, refillPerSecond: 3, now })],
];

const pedidos = [900, 900, 900, 1000, 1000, 1000];
console.log(`Pedidos em t(ms): ${pedidos.join(", ")}  (limite: 3 por segundo)\n`);

for (const [nome, limiter] of algoritmos) {
  t = 0;
  const resultado = pedidos.map((ms) => {
    t = ms;
    return limiter.check("cliente-demo").allowed ? "ok" : "--";
  });
  const passaram = resultado.filter((r) => r === "ok").length;
  console.log(`${nome}: ${resultado.join(" ")}   -> ${passaram} passaram`);
}

console.log("\nA janela fixa deixa passar 6 pedidos em 100ms (rajada na fronteira).");
console.log("A deslizante respeita 3 por qualquer segundo. O token bucket permite rajada,");
console.log("mas repoe aos poucos: so volta a passar o que foi reposto desde 900ms.");
