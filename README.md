# Financial Terminal

Aplicación web (PC + celular, instalable como PWA) para administrar un patrimonio personal: cuentas, movimientos, plazos fijos, dinero pendiente, objetivos y evolución anual. La precisión matemática y la integridad de los datos están por encima de todo.

> **Estado:** en desarrollo. Motor financiero terminado (Etapa 1 de 10). La demo pública llega en la Etapa 9.

<!-- Etapa 9: link a la demo, capturas PC/celular -->

## Decisiones destacadas

- **Libro mayor de doble entrada.** Las transferencias y las acreditaciones no pueden alterar el patrimonio por construcción, no por disciplina. ([ADR 0001](docs/adr/0001-double-entry-ledger.md))
- **Escrituras atómicas e idempotentes.** Cada operación es una RPC de PostgreSQL con un UUID generado en el cliente; reintentar nunca duplica. ([ADR 0002](docs/adr/0002-writes-through-idempotent-rpc.md))
- **Dinero exacto.** `bigint` en unidades menores y `decimal.js`, nunca punto flotante; redondeo explícito por operación. ([ADR 0004](docs/adr/0004-money-representation.md))
- **Motor financiero en TypeScript puro**, sin React ni Supabase, testeable de forma aislada.

Todas las decisiones: [`docs/adr/`](docs/adr/README.md) · Propuesta completa: [`docs/ARCHITECTURE_PROPOSAL.md`](docs/ARCHITECTURE_PROPOSAL.md)

## Stack

React + TypeScript (strict) · Vite · Tailwind · TanStack Router/Query · Supabase (Auth, PostgreSQL, RLS, pg_cron) · Dexie · decimal.js · Vitest · Playwright · Vercel

## Desarrollo local

Requiere Node 22+.

```bash
npm ci
npm test               # tests unitarios
npm run test:coverage  # cobertura (umbral 95 %)
npm run typecheck
```

## Testing

- **Unitarios (Vitest):** el motor financiero, incluidos los casos de aceptación 1–5 del spec.
- **Base de datos (pgTAP):** RLS, invariantes del mayor e idempotencia de las RPC. *(Etapa 2)*
- **E2E (Playwright):** flujos principales en desktop, Android e iPhone. *(Etapa 3 en adelante)*

CI: typecheck, tests con cobertura, `npm audit`, gitleaks y Dependabot.

## Roadmap

Ver [plan de v1](docs/ARCHITECTURE_PROPOSAL.md#75-etapas-de-v1-10).
