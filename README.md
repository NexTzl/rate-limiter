# rate-limiter

Limitadores de taxa em TypeScript, sem dependências: **token bucket**, **janela deslizante** e **janela fixa**, todos com a mesma interface, mais um middleware para `node:http`.

## Qual algoritmo usar

| | Memória por chave | Rajada | Precisão |
|---|---|---|---|
| `TokenBucket` | O(1) | Permite até `capacity`, depois segue a taxa média | Média sustentada exata |
| `SlidingWindowLog` | O(pedidos na janela) | Nunca passa de `limit` em **qualquer** intervalo de `windowMs` | Exata |
| `FixedWindow` | O(1) | Até 2× `limit` se cruzar a fronteira entre janelas | Aproximada |

`npm run demo` mostra a diferença com o mesmo tráfego (3 pedidos em t=900 ms e 3 em t=1000 ms, limite de 3 por segundo): a janela fixa deixa passar os 6, e as outras duas, só 3.

## Uso

```ts
import { TokenBucket, rateLimit, startSweeper } from "./src/index.ts";
import { createServer } from "node:http";

// 10 pedidos de rajada, repondo 5 por segundo, por cliente
const limiter = new TokenBucket({ capacity: 10, refillPerSecond: 5 });
startSweeper(limiter); // libera a memória de clientes ociosos

createServer(
  rateLimit((req, res) => res.end("ok"), {
    limiter,
    key: (req) => String(req.headers["x-api-key"] ?? req.socket.remoteAddress),
  }),
).listen(3000);
```

Ao estourar o limite o middleware responde `429` com `Retry-After` (segundos) e o corpo `{"error":"muitas requisicoes","retryAfterSeconds":N}`. Todas as respostas levam `RateLimit-Limit` e `RateLimit-Remaining`.

Sem o middleware, use direto:

```ts
const d = limiter.check("cliente-1", 3); // consome 3 unidades
// { allowed, limit, remaining, retryAfterMs }
```

## Detalhes de projeto

- **Relógio injetável.** Todos os limitadores aceitam `now: () => number`, o que torna os testes determinísticos, sem `sleep`.
- **`sweep()` é sem perdas.** Só remove estado que equivale a uma chave nova (balde que já voltaria a estar cheio, janela expirada), então nunca muda uma decisão futura.
- **`retryAfterMs` exato.** Para custo maior que 1, a janela deslizante calcula o instante em que entradas suficientes expiram, e o token bucket, o tempo para repor os tokens que faltam.
- **Custo inválido lança `RangeError`.** Um pedido que nunca caberia (custo maior que a capacidade) é erro de programação, não um 429 eterno.
- **Identificação do cliente.** O padrão é o IP da conexão. Atrás de um proxy reverso, passe a função `key` que leia o cabeçalho **do seu proxy**. Não confie em cabeçalhos que o próprio cliente pode forjar.

## Como rodar

Requer Node.js 24 ou mais novo (executa TypeScript diretamente).

```bash
npm install   # só para typecheck
npm test      # 14 testes com o runner nativo do Node
npm run demo
```

## Limites conhecidos

O estado fica na memória de um único processo. Com várias instâncias, cada uma limitaria por conta própria. Para limites globais seria preciso um armazenamento compartilhado (por exemplo, Redis) por trás da mesma interface `Limiter`.

## Licença

MIT
