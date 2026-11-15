# Financial Terminal

Aplicación **local y monousuario** para administrar un patrimonio personal: cuentas, movimientos, plazos fijos, dinero pendiente, objetivos y evolución anual. Corre en la PC del usuario y se puede abrir desde el celular por la WiFi de la casa. La precisión matemática y la integridad de los datos están por encima de todo.

> **Estado:** en desarrollo. Etapas 0 a 7 terminadas: motor financiero, servidor y base, login y seguridad, frontend base, cuentas y movimientos, dinero pendiente, pesos y dólares con cotización diaria.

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

Requiere Node 26+. La primera vez:

```bash
npm ci
```

### Opción A: la app completa, en la PC y en el celular

Un solo proceso sirve la API y el frontend compilado en el puerto 4280, igual que en producción.

```bash
npm run build:web      # compila el frontend a dist/web (repetir después de cambiar el frontend)
npm run dev:server     # API + frontend en http://localhost:4280
```

1. Abrir **http://localhost:4280** en el navegador de la PC y crear el PIN o la contraseña. El primer uso solo se acepta desde la propia PC.
2. Para usarla desde el celular: **Configuración → Acceso desde el celular → Activar**.
3. Detener el servidor con `Ctrl+C` y volver a correr `npm run dev:server`. Al arrancar, la consola muestra la dirección para el celular, por ejemplo `Phone access is ON at: http://192.168.1.13:4280`. La misma dirección aparece en Configuración.
4. En el celular, conectado **a la misma red WiFi**, abrir esa dirección.

Si macOS pregunta si `node` puede aceptar conexiones entrantes, responder **Permitir**. La IP de la Mac también se puede ver con `ipconfig getifaddr en0`. Desactivar el acceso en Configuración lo corta en el momento, sin reiniciar.

### Opción B: desarrollo del frontend con recarga en caliente (solo PC)

En dos terminales:

```bash
npm run dev:server     # terminal 1: API en http://localhost:4280
npm run dev:web        # terminal 2: frontend en http://localhost:5173 (proxy de /api al servidor)
```

Abrir **http://localhost:5173**. Este modo no se expone a la red a propósito: el servidor de desarrollo de Vite no está pensado para eso y, detrás de su proxy, todas las requests parecen venir de la propia PC. Para probar en el celular, usar la opción A.

### Datos

Los datos se guardan en `~/Library/Application Support/FinancialTerminal/` (macOS) o `%APPDATA%\FinancialTerminal\` (Windows). Para probar con una base aparte, sin tocar la real:

```bash
FT_DATA_DIR=/tmp/ft-prueba npm run dev:server
```

Si se olvida la clave: `npm run reset-password`. Borra solo la clave; los datos financieros quedan intactos.

### Calidad

```bash
npm test               # tests unitarios e integración
npm run test:coverage  # cobertura (umbral 95 %)
npm run typecheck
npm run lint           # ESLint con reglas de capas
npm run test:e2e       # Playwright en desktop, Android e iPhone
```

## Testing

- **Unitarios (Vitest):** el motor financiero, incluidos los casos de aceptación 1–5 del spec.
- **Integración (Vitest + SQLite en memoria):** API, transacciones atómicas, idempotencia e invariantes de la base. *(Etapa 2)*
- **E2E (Playwright):** flujos principales en desktop, Android e iPhone. *(Etapa 4 en adelante)*

CI: typecheck, tests con cobertura, `npm audit`, gitleaks y Dependabot.

## Roadmap

Ver [etapas revisadas](docs/ARCHITECTURE_PROPOSAL.md#810-etapas-revisadas-12).
