# Financial Terminal

Aplicación **local y monousuario** para administrar un patrimonio personal: cuentas, movimientos, plazos fijos, dinero pendiente, objetivos y evolución anual. Corre en la PC del usuario y se puede abrir desde el celular por la WiFi de la casa. La precisión matemática y la integridad de los datos están por encima de todo.

> **Estado:** en desarrollo. Etapas 0 a 4 de 12 terminadas: motor financiero, servidor y base, login y seguridad, frontend base.

<!-- Etapa 11: capturas PC/celular -->

## Decisiones destacadas

- **Libro mayor de doble entrada.** Las transferencias y las acreditaciones no pueden alterar el patrimonio por construcción, no por disciplina. ([ADR 0001](docs/adr/0001-double-entry-ledger.md))
- **Escrituras atómicas e idempotentes.** Cada operación es una transacción SQLite con un UUID generado en el cliente; reintentar nunca duplica. ([ADR 0011](docs/adr/0011-sqlite-transactions-with-idempotency-keys.md))
- **Dinero exacto.** `bigint` en unidades menores y `decimal.js`, nunca punto flotante; tablas SQLite `STRICT` para que nada se convierta en float. ([ADR 0014](docs/adr/0014-money-storage-in-sqlite.md))
- **Cero dependencias nativas.** `node:sqlite` y argon2id de `node:crypto`: se instala sin herramientas de compilación. ([ADR 0010](docs/adr/0010-local-single-user-architecture.md))
- **Motor financiero en TypeScript puro**, sin React ni base de datos, testeable de forma aislada.

Todas las decisiones: [`docs/adr/`](docs/adr/README.md) · Arquitectura vigente: [`docs/ARCHITECTURE_PROPOSAL.md` §8](docs/ARCHITECTURE_PROPOSAL.md#8-arquitectura-local-monousuario-2026-11-12--vigente)

## Stack

TypeScript (strict) · Node 26 LTS · Hono · `node:sqlite` · React · Vite · Tailwind · TanStack Router/Query · Zod · decimal.js · Vitest · Playwright

## Desarrollo local

Requiere Node 26+.

```bash
npm ci
npm test               # tests unitarios
npm run test:coverage  # cobertura (umbral 95 %)
npm run typecheck
```

## Testing

- **Unitarios (Vitest):** el motor financiero, incluidos los casos de aceptación 1–5 del spec.
- **Integración (Vitest + SQLite en memoria):** API, transacciones atómicas, idempotencia e invariantes de la base. *(Etapa 2)*
- **E2E (Playwright):** flujos principales en desktop, Android e iPhone. *(Etapa 4 en adelante)*

CI: typecheck, tests con cobertura, `npm audit`, gitleaks y Dependabot.

## Roadmap

Ver [etapas revisadas](docs/ARCHITECTURE_PROPOSAL.md#810-etapas-revisadas-12).
