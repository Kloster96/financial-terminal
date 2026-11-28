# Financial Terminal

Aplicación **local y monousuario** para administrar un patrimonio personal: cuentas, movimientos, plazos fijos, dinero pendiente, objetivos y evolución anual. Corre en la PC del usuario y se puede abrir desde el celular por la WiFi de la casa. La precisión matemática y la integridad de los datos están por encima de todo.

> **Estado:** v1 en prueba con su primer usuario real, en Windows. Incluye cuentas y movimientos, dinero pendiente, pesos y dólares con cotización diaria, objetivos, evolución anual, Inicio con filtros y exportación a CSV/XLSX, simulador de interés compuesto, copias de seguridad automáticas y un `.exe` para Windows.

<p align="center">
  <img src="docs/screenshots/inicio-desktop.png" alt="Inicio en la PC: patrimonio global, ingresos y gastos del mes, metas patrimoniales y secundarias" width="100%">
</p>

<p align="center">
  <img src="docs/screenshots/inicio-iphone.png" alt="Inicio en el celular: patrimonio global y resultado del mes" width="30%">
  <img src="docs/screenshots/objetivos-iphone.png" alt="Objetivos en el celular, con barras de progreso" width="30%">
  <img src="docs/screenshots/simulador-desktop.png" alt="Simulador: escenario con TNA, aportes mensuales y gráfico de patrimonio proyectado contra capital aportado" width="24%">
</p>

<sub>Capturas con datos de ejemplo cargados en una base de prueba.</sub>

## Qué resuelve

- **Patrimonio en pesos y dólares**, convertido con la cotización oficial o MEP del día (dolarapi.com, con carga manual si no hay internet), mostrando siempre qué cotización se usó.
- **Dinero pendiente** (intereses por cobrar, préstamos a terceros) que se ve aparte y no infla el patrimonio disponible.
- **Objetivos**: meta de patrimonio total, ahorro mensual y compras puntuales, con aportes, cierre mensual automático e historial.
- **Evolución anual** con cierres mensuales que guardan la cotización usada, y recálculo auditado si se carga un movimiento con fecha pasada.
- **Simulador**: interés compuesto con plazos y reinversión, aportes mensuales y extraordinarios, tiempo hasta cada meta, y vista en pesos de hoy (con inflación estimada) o en dólares (con devaluación estimada).
- **Copias de seguridad** diarias, verificadas, opcionalmente en una carpeta de Google Drive u OneDrive, y una copia automática antes de cada actualización.

## Decisiones destacadas

- **Libro mayor de doble entrada.** Las transferencias y las acreditaciones no pueden alterar el patrimonio por construcción, no por disciplina. ([ADR 0001](docs/adr/0001-double-entry-ledger.md))
- **Escrituras atómicas e idempotentes.** Cada operación es una transacción SQLite con un UUID generado en el cliente; reintentar nunca duplica. ([ADR 0011](docs/adr/0011-sqlite-transactions-with-idempotency-keys.md))
- **Dinero exacto.** `bigint` en unidades menores y `decimal.js`, nunca punto flotante; tablas SQLite `STRICT` para que nada se convierta en float. ([ADR 0014](docs/adr/0014-money-storage-in-sqlite.md))
- **Cero dependencias nativas.** `node:sqlite` y argon2id de `node:crypto`: se instala sin herramientas de compilación. ([ADR 0010](docs/adr/0010-local-single-user-architecture.md))
- **Motor financiero en TypeScript puro**, sin React ni base de datos, testeable de forma aislada.
- **Historial inmutable.** Los movimientos nunca se editan ni se borran: se corrigen con reversiones, y triggers de SQLite lo hacen cumplir.
- **Un solo `.exe` para Windows**, sin instalar Node. Usa Node SEA y lleva adentro el servidor y el frontend. Se compila desde macOS y la suite E2E corre contra el mismo ejecutable. (§8.13)

Todas las decisiones: [`docs/adr/`](docs/adr/README.md) · Arquitectura vigente: [`docs/ARCHITECTURE_PROPOSAL.md` §8](docs/ARCHITECTURE_PROPOSAL.md#8-arquitectura-local-monousuario-2026-11-12--vigente)

## Cómo se desarrolló

- **Requisitos de un usuario real.** La app se hizo para una persona concreta. Una entrevista con ella cambió el plan: quedaron afuera las inversiones, que no usa, y pasaron al frente los dólares y el simulador ([`docs/user-requirements.md`](docs/user-requirements.md)).
- **Primero las decisiones, después el código.** Cada decisión de arquitectura quedó registrada en un ADR con sus alternativas y consecuencias. Cuando el proyecto pasó de la nube (Supabase) a una app local, el cambio quedó documentado y no se borró la historia.
- **Desarrollo asistido por IA, con reglas.** Implementé con Claude Code bajo reglas explícitas del proyecto ([`CLAUDE.md`](CLAUDE.md)): capas que ESLint hace cumplir, cero punto flotante para el dinero, historial inmutable y TDD estricto (el test que falla va primero). Cada etapa cerró con revisiones independientes del código, y sus hallazgos se corrigieron con tests.
- **Entregas por etapas** con commits convencionales y una unidad de trabajo por commit. Cada etapa terminó probada con el usuario o con E2E.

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

### Ejecutable para Windows

```bash
npm run build:windows            # dist/windows/FinancialTerminal-<fecha>.zip (.exe + LEEME + SHA-256)
npm run build:windows -- --host  # el mismo ejecutable para esta máquina, para probarlo
FT_E2E_EXECUTABLE=dist/windows-host/FinancialTerminal/FinancialTerminal npx playwright test
```

## Testing

Desarrollado con TDD estricto: primero el test que falla, después el código.

- **Unitarios (Vitest):** el motor financiero, con los casos de aceptación del spec, el interés con sus convenciones de redondeo, la proyección y sus vistas.
- **Integración (Vitest + SQLite en memoria):** API, transacciones atómicas, idempotencia, invariantes de la base, migraciones sobre bases de versiones anteriores y backups.
- **E2E (Playwright):** cada spec con su propio servidor, su base y un reloj fijo, en desktop, Android e iPhone.

Hoy: 669 tests unitarios y de integración (cobertura de ramas ≈ 96 %, umbral 95 %) y 111 E2E.

CI: typecheck, lint con reglas de capas, tests con cobertura, E2E, `npm audit`, gitleaks y Dependabot.

## Roadmap

Ver [etapas](docs/ARCHITECTURE_PROPOSAL.md#816-etapas-reordenadas-tras-la-entrevista-al-usuario-2026-11-15). Después de v1: pantalla de plazos fijos (el motor ya existe), escenarios del simulador guardados en el servidor y opción de iniciar con Windows.
