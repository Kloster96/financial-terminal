# FINANCIAL TERMINAL — Propuesta de arquitectura (respuesta a §18)

> Estado: PROPUESTA para revisión. No hay código escrito todavía.
> Fuente: `FINANCIAL_TERMINAL_WEB_SPEC.md`. Las decisiones no especificadas se marcan con **[DECISIÓN]** y las contradicciones o huecos con **[HUECO-n]** (ver §6).

---

## 1. Arquitectura propuesta

### 1.1 Vista general

```
┌──────────────────────────── Navegador (PC / celular / PWA) ────────────────────────────┐
│                                                                                       │
│  UI (React + Tailwind + Framer Motion)          ← features/* (pantallas por dominio)   │
│        │                                                                              │
│  Application (hooks de caso de uso)             ← useCreditPending, useTransfer, ...   │
│        │                 │                                                            │
│  Finance Core (TS puro)  │  Ports (interfaces de repositorio)                         │
│  Money, Rate, interés,   │        │                                                   │
│  metas, patrimonio,      │  Adapters ──► Dexie (réplica local + outbox)               │
│  proyecciones            │           └─► Supabase (RPC + lecturas)                    │
│                          │                                                            │
│  Sync Engine: outbox → RPC (idempotente por op_id) → pull incremental → Dexie          │
│  Service Worker (Workbox): app shell, assets, instalación                             │
└───────────────────────────────────────────┬───────────────────────────────────────────┘
                                            │ HTTPS (JWT de Supabase Auth)
┌───────────────────────────────────────────▼───────────────────────────────────────────┐
│ Supabase                                                                              │
│  Auth (email+password / magic link, TOTP)                                             │
│  PostgreSQL: tablas con RLS · libro mayor de doble entrada · RPC SECURITY DEFINER      │
│  pg_cron: cierre mensual, vencimientos de plazos fijos (funciones internas)           │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

### 1.2 Decisiones clave

| # | Decisión | Por qué |
|---|----------|---------|
| A1 | **Libro mayor de doble entrada** (`transactions` + `transaction_lines`, suma por moneda = 0, verificada por constraint trigger diferido). **[DECISIÓN]** | Hace que "una transferencia no cambia el patrimonio" y "acreditar un pendiente no cambia el patrimonio" sean garantías **estructurales**, no reglas que hay que acordarse de programar. Patrimonio = suma de saldos de cuentas de activo. Los saldos se derivan siempre de las líneas (§9 del spec). |
| A2 | Todo lo que guarda valor es una **cuenta del mayor**: efectivo/bancos/billeteras (`cash`), cada inversión (`investment`), y dos cuentas de sistema por moneda para pendientes (`receivable`: intereses / devoluciones). Las contrapartidas externas son cuentas nominales (`income`, `expense`, `equity`). | Un activo se cuenta una única vez porque vive en una sola cuenta. Elimina la ambigüedad `assets` vs `investments` del spec. |
| A3 | **Escrituras solo vía RPC** (`SECURITY DEFINER`, `search_path = ''`, valida `auth.uid()`, recibe `p_op_id uuid`). Las tablas del mayor no tienen políticas de INSERT/UPDATE/DELETE. | Atomicidad (§1) + inmutabilidad (§9) + idempotencia offline (§1, CASO 6). |
| A4 | **Idempotencia**: el cliente genera el `op_id` (UUID v4/v7). Cada RPC registra el `op_id` en `sync_operations`; si ya existe, devuelve el resultado guardado sin reaplicar. | Reenviar la outbox N veces produce un solo efecto (CASO 6). |
| A5 | **Local-first con réplica en Dexie**. Lecturas de UI desde Dexie (`useLiveQuery`), escrituras a la outbox. TanStack Query se usa para lo que es puramente servidor (cotizaciones externas futuras, exportaciones grandes, estado de sync) y para envolver las mutaciones RPC con reintentos. **[DECISIÓN]** — ver [HUECO-19]. | Una sola fuente de lectura evita dos cachés desincronizadas. |
| A6 | Estado mostrado = **estado confirmado del servidor + operaciones pendientes de la outbox aplicadas por el Finance Core**, con marca visual "pendiente de sincronizar". | §1: el patrimonio offline debe indicar que está pendiente. |
| A7 | **Finance Core en TS puro** (solo depende de `decimal.js`). Las reglas de posteo (qué líneas genera cada operación) existen en TS (para el estado optimista offline) y en PL/pgSQL (autoridad). Se testean **con los mismos fixtures** en Vitest y en integración contra Supabase local. | Doble implementación es el precio del offline; la paridad se garantiza con tests compartidos, no con fe. |
| A8 | Importes fiat en `BIGINT` unidades menores + `currency`. Cantidades de activos (acciones, cuotapartes, cripto) en `NUMERIC(38,18)` aparte (`quantity_delta`). Precios y tasas en `NUMERIC`. | [HUECO-5]: cripto no entra en "centavos". |
| A9 | Valuación de mercado mediante **asientos de revaluación** (inversión ↔ `equity:revaluation`) al cargar un precio nuevo. | Mantiene "saldos derivados de movimientos" aun con precios que fluctúan, y permite reconstruir el patrimonio a cualquier fecha. |
| A10 | Fechas contables como `date` local (`booked_on`) calculada en la zona horaria del usuario; timestamps técnicos en `timestamptz`. | Cierre mensual correcto según zona horaria (§5). |
| A11 | Router: **TanStack Router**. **[DECISIÓN]** | Search params tipados: los filtros de Movimientos/Inversiones viven en la URL (marcadores, botón atrás, §11). |
| A12 | Gráficos: **Recharts** para todo. **[DECISIÓN]** | Un solo lenguaje visual y un solo bundle; el volumen de puntos (mensual/diario de un usuario) no justifica Lightweight Charts. |
| A13 | **FK compuestas `(id, user_id)`** entre tablas del usuario. | Aunque una RPC tuviera un bug, la base impide enlazar una fila de un usuario con la de otro. Defensa en profundidad sobre RLS. |

### 1.3 Reglas contables de cada operación (núcleo del motor)

Convención: importe positivo = aumenta el activo. Patrimonio = Σ cuentas `cash` + `investment` + `receivable`.

| Operación | Líneas | Efecto en patrimonio |
|-----------|--------|----------------------|
| Ingreso | cash +X / income −X | +X |
| Egreso | cash −X / expense +X | −X |
| Transferencia propia | cashA −X / cashB +X | 0 (CASO 4) |
| Compra de inversión | cash −X / investment +X (+quantity) | 0 |
| Venta de inversión | investment −costo, cash +precio, revaluation ±dif | según precio |
| Constitución plazo fijo | cash −P / investment(PF) +P | 0 |
| Vencimiento PF (acreditado) | investment −P, cash +P+I, income:interest −I | +I |
| Vencimiento PF (interés aún no acreditado) | investment −P, cash +P, receivable:interest +I, income −I | +I |
| Renovación capital+interés | investment(PF viejo) −P, investment(PF nuevo) +P+I, income −I | +I |
| Interés pendiente (reconocimiento) | receivable:interest +I / income −I | +I |
| Préstamo otorgado | cash −L / receivable:loan +L | 0 |
| Acreditar pendiente | receivable −X / cash +X | 0 (CASO 3) |
| Revaluación | investment ±d / equity:revaluation ∓d | ±d |
| Cambio de moneda | cashARS −A, fx_conv(ARS) +A, fx_conv(USD) −U, cashUSD +U | 0 a la cotización usada |
| Saldo inicial | cash +X / equity:opening −X | +X |
| Corrección | reversión exacta (líneas negadas) + transacción nueva | neto de la corrección |

**[DECISIÓN] [HUECO-4]**: el interés **estimado** de un plazo fijo vigente se muestra en su tarjeta pero **no** suma al patrimonio hasta el vencimiento (o hasta que el usuario lo reconoce como pendiente). Es la regla conservadora que evita el doble conteo.

---

## 2. Estructura de carpetas

Screaming architecture: la raíz grita el dominio, no el framework.

```
financial-terminal/
├── src/
│   ├── app/                      # Composición: router, providers, layouts, error boundaries
│   │   ├── router.tsx
│   │   ├── providers.tsx
│   │   └── layouts/
│   │       ├── DesktopShell.tsx  # sidebar + header (≥1280)
│   │       ├── MobileShell.tsx   # bottom nav + header (<768)
│   │       └── ResponsiveShell.tsx
│   │
│   ├── core/                     # Finance Core — TS puro, CERO imports de React/Supabase/Dexie
│   │   ├── money/                # Money (bigint minor units), Currency, Rate, rounding
│   │   ├── ledger/               # posting rules: operación → líneas balanceadas
│   │   ├── patrimony/            # cálculo de patrimonio y composición
│   │   ├── goals/                # % cumplimiento, faltante, superávit, color band
│   │   ├── fixed-deposits/       # interés, vencimiento, renovación, convenciones
│   │   ├── annual/               # crecimiento nominal vs capital inicial
│   │   ├── projections/          # interés compuesto, aportes, escenarios
│   │   ├── fx/                   # conversión con cotización fechada
│   │   └── __fixtures__/         # casos de aceptación compartidos con tests SQL
│   │
│   ├── features/                 # Un módulo por dominio de producto
│   │   ├── dashboard/
│   │   ├── movements/
│   │   ├── investments/
│   │   ├── pending/
│   │   ├── goals/
│   │   ├── annual/
│   │   ├── projections/
│   │   ├── history/
│   │   ├── reports/
│   │   ├── settings/
│   │   └── security/
│   │       # cada feature:
│   │       #   pages/        (route components, lazy)
│   │       #   components/   (presentational)
│   │       #   containers/   (conectan hooks ↔ componentes)
│   │       #   hooks/        (casos de uso)
│   │       #   schemas.ts    (Zod)
│   │
│   ├── data/                     # Infraestructura
│   │   ├── ports/                # interfaces: LedgerRepository, GoalRepository, ...
│   │   ├── supabase/             # client, adapters RPC, tipos generados
│   │   ├── local/                # Dexie schema, adapters locales, cifrado
│   │   └── sync/                 # outbox, push/pull, resolución de rechazos, estado
│   │
│   ├── ui/                       # Design system (atomic)
│   │   ├── tokens/               # colores, tipografía, espaciado (fuente única para Tailwind)
│   │   ├── atoms/                # Amount, Badge, Button, Input, Icon
│   │   ├── molecules/            # SegmentedBar, ProgressBar, StatTile, SyncIndicator
│   │   ├── organisms/            # DataTable↔CardList, BottomSheet, SidePanel, Chart
│   │   └── hooks/                # useBreakpoint, useReducedMotion, useHotkeys
│   │
│   ├── lib/                      # utilidades genéricas (fechas/zona horaria, uuid, format)
│   └── main.tsx
│
├── supabase/
│   ├── migrations/               # SQL versionado (Supabase CLI)
│   ├── seed.sql                  # SOLO datos de sistema (monedas, categorías). Demo aparte.
│   ├── seed.demo.sql             # datos demo, marcados is_demo
│   └── tests/                    # pgTAP: RLS, RPC, invariantes del mayor
│
├── tests/
│   ├── integration/              # cliente real ↔ Supabase local
│   └── e2e/                      # Playwright: desktop, Pixel, iPhone, offline→online
│
├── public/                       # íconos PWA, manifest assets
├── docs/
├── vite.config.ts                # vite-plugin-pwa
├── tailwind.config.ts            # importa src/ui/tokens
└── vercel.json                   # cabeceras de seguridad (CSP, HSTS, X-Frame-Options)
```

Regla de dependencias (verificada con `eslint-plugin-boundaries` o `dependency-cruiser`):
`features → core, data/ports, ui` · `data/* → core, data/ports` · `core → nada` · `ui → nada de features/data`.

---

## 3. Modelo de datos

### 3.1 Diagrama

```
auth.users ─1:1─ profiles
     │      └─1:1─ app_settings
     │
     ├─< accounts ─────────────┐
     │      │                  │
     │      └─1:1─ investments ─1:1─ fixed_deposits ─(renewed_from)─┐
     │                 │       └─< investment_valuations            │
     │                 └── asset_categories                         ┘
     │
     ├─< transactions ─< transaction_lines >─ accounts
     │        └─(reverses_id)
     ├─< categories
     ├─< pending_receivables ──(recognized_tx / credited_tx)── transactions
     │
     ├─< financial_goals ─< goal_periods ─< goal_contributions
     │                           └─< surplus_credits (origen → destino)
     ├─< monthly_snapshots
     ├─< annual_snapshots   (períodos anuales)
     ├─< exchange_rates
     ├─< projections
     ├─< sync_operations    (idempotencia)
     └─< audit_logs
```

Cambios respecto a la lista de §12: `assets` se reemplaza por `accounts` + `investments` [HUECO-15]; se agregan `currencies`, `categories`, `transaction_lines`, `investment_valuations`, `goal_periods` y `sync_operations`.

### 3.2 SQL de tablas

```sql
-- =========================================================
-- 0001_core.sql
-- =========================================================
create schema if not exists private;   -- funciones internas, NO expuestas por PostgREST

-- ---------- Catálogos de sistema ----------
create table public.currencies (
  code         text primary key check (code ~ '^[A-Z]{3}$'),
  name         text not null,
  minor_units  smallint not null check (minor_units between 0 and 4)
);

create table public.asset_categories (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references auth.users(id) on delete cascade,  -- null = categoría de sistema
  code       text not null check (code ~ '^[a-z_]{2,40}$'),
  name       text not null check (length(name) between 1 and 60),
  unique nulls not distinct (user_id, code)
);
-- sistema: fixed_deposit, mutual_fund, stock, bond, fx, crypto, other

-- ---------- Usuario ----------
create table public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  display_name  text check (length(display_name) <= 80),
  created_at    timestamptz not null default now()
);

create table public.app_settings (
  user_id               uuid primary key references auth.users(id) on delete cascade,
  timezone              text not null default 'America/Argentina/Buenos_Aires', -- validado por trigger contra pg_timezone_names
  base_currency         text not null default 'ARS' references public.currencies(code),
  display_currency      text not null default 'ARS' references public.currencies(code),
  default_fx_rate_type  text not null default 'mep'
                        check (default_fx_rate_type in ('oficial','mep','ccl','blue','custom')),
  lock_timeout_seconds  int  not null default 300 check (lock_timeout_seconds between 30 and 86400),
  pin_enabled           boolean not null default false,
  updated_at            timestamptz not null default now()
);

-- ---------- Mayor ----------
create table public.accounts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('cash','investment','receivable','income','expense','equity')),
  system_role  text check (system_role in (
                 'pending_interest','pending_loan_return',
                 'interest_income','general_income','general_expense',
                 'opening_balance','fx_conversion','revaluation')),
  name         text not null check (length(name) between 1 and 80),
  currency     text not null references public.currencies(code),
  institution  text check (length(institution) <= 80),
  is_archived  boolean not null default false,
  is_demo      boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, system_role, currency),          -- una cuenta de sistema por rol y moneda
  check (kind <> 'receivable' or system_role in ('pending_interest','pending_loan_return'))
);
create index accounts_user_idx on public.accounts (user_id) where not is_archived;

create table public.categories (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name         text not null check (length(name) between 1 and 60),
  direction    text not null check (direction in ('income','expense','neutral')),
  is_archived  boolean not null default false,
  unique (id, user_id),
  unique (user_id, name)
);

create table public.transactions (
  id               uuid primary key,                -- generado en el cliente (= op_id)
  user_id          uuid not null references auth.users(id) on delete cascade,
  type             text not null check (type in (
                     'income','expense','contribution','transfer','interest',
                     'fd_constitution','fd_maturity','fd_renewal',
                     'asset_buy','asset_sell','loan_out','loan_return',
                     'pending_recognition','pending_credit',
                     'revaluation','fx_exchange','opening_balance','reversal')),
  booked_on        date not null,                   -- fecha local del usuario
  description      text not null default '' check (length(description) <= 280),
  category_id      uuid,
  reverses_id      uuid unique,                     -- una transacción se revierte una sola vez
  created_offline  boolean not null default false,
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (id, user_id),
  foreign key (category_id, user_id) references public.categories (id, user_id),
  foreign key (reverses_id, user_id) references public.transactions (id, user_id),
  check ((type = 'reversal') = (reverses_id is not null))
);
create index transactions_user_date_idx on public.transactions (user_id, booked_on desc, created_at desc);

create table public.transaction_lines (
  id              bigint generated always as identity primary key,
  transaction_id  uuid not null,
  user_id         uuid not null references auth.users(id) on delete cascade,  -- desnormalizado para RLS sin joins
  account_id      uuid not null,
  currency        text not null references public.currencies(code),          -- = accounts.currency (trigger)
  amount_minor    bigint not null,
  quantity_delta  numeric(38,18),                                              -- solo cuentas investment
  foreign key (transaction_id, user_id) references public.transactions (id, user_id) on delete cascade,
  foreign key (account_id, user_id)     references public.accounts (id, user_id),
  check (amount_minor <> 0 or coalesce(quantity_delta, 0) <> 0)
);
create index transaction_lines_account_idx on public.transaction_lines (user_id, account_id);
create index transaction_lines_tx_idx      on public.transaction_lines (transaction_id);

-- Invariante: cada transacción balancea por moneda y tiene >= 2 líneas (al COMMIT)
create function private.assert_transaction_balanced() returns trigger
language plpgsql set search_path = '' as $$
declare v_tx uuid := coalesce(new.transaction_id, old.transaction_id);
begin
  if (select count(*) from public.transaction_lines where transaction_id = v_tx) < 2
     or exists (select 1 from public.transaction_lines
                where transaction_id = v_tx
                group by currency having sum(amount_minor) <> 0) then
    raise exception 'transaction % is not balanced', v_tx using errcode = '23514';
  end if;
  return null;
end $$;

create constraint trigger transaction_lines_balanced
  after insert on public.transaction_lines
  deferrable initially deferred
  for each row execute function private.assert_transaction_balanced();

-- Inmutabilidad: transactions y transaction_lines no aceptan UPDATE/DELETE
-- (excepto purga de cuenta: la RPC delete_my_account setea app.allow_purge = 'on')
create function private.forbid_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('app.allow_purge', true) = 'on' then
    return old;
  end if;
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end $$;

create trigger transactions_immutable before update or delete on public.transactions
  for each row execute function private.forbid_mutation();
create trigger transaction_lines_immutable before update or delete on public.transaction_lines
  for each row execute function private.forbid_mutation();

-- ---------- Inversiones ----------
create table public.investments (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users(id) on delete cascade,
  account_id         uuid not null unique,                 -- cuenta del mayor kind='investment'
  asset_category_id  uuid not null references public.asset_categories(id),
  name               text not null check (length(name) between 1 and 80),
  ticker             text check (length(ticker) <= 20),
  status             text not null default 'active' check (status in ('active','closed')),
  opened_on          date not null,
  closed_on          date,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (id, user_id),
  foreign key (account_id, user_id) references public.accounts (id, user_id),
  check (closed_on is null or closed_on >= opened_on),
  check ((status = 'closed') = (closed_on is not null))
);
create index investments_user_idx on public.investments (user_id, status);

create table public.investment_valuations (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  investment_id  uuid not null,
  priced_on      date not null,
  unit_price     numeric(28,10) not null check (unit_price >= 0),
  currency       text not null references public.currencies(code),
  source         text not null default 'manual' check (source in ('manual','provider')),
  revaluation_tx_id uuid,                                  -- asiento que alineó el saldo
  created_at     timestamptz not null default now(),
  foreign key (investment_id, user_id) references public.investments (id, user_id),
  foreign key (revaluation_tx_id, user_id) references public.transactions (id, user_id),
  unique (investment_id, priced_on, source)
);

create table public.fixed_deposits (
  investment_id            uuid primary key,
  user_id                  uuid not null references auth.users(id) on delete cascade,
  institution              text not null check (length(institution) between 1 and 80),
  principal_minor          bigint not null check (principal_minor > 0),
  currency                 text not null references public.currencies(code),
  tna                      numeric(12,8) not null check (tna >= 0 and tna < 10),   -- 0.35 = 35 %
  term_days                int not null check (term_days between 1 and 3650),
  day_count_basis          smallint not null default 365 check (day_count_basis in (360, 365)),
  rounding_mode            text not null default 'half_up'
                           check (rounding_mode in ('half_up','half_even','truncate')),
  constituted_on           date not null,
  matures_on               date generated always as (constituted_on + term_days) stored,
  estimated_interest_minor bigint not null check (estimated_interest_minor >= 0),  -- calculado por la RPC
  status                   text not null default 'active'
                           check (status in ('active','matured','renewed','cancelled')),
  renewal_mode             text not null default 'manual'
                           check (renewal_mode in ('manual','auto_principal','auto_principal_interest')),
  renewed_from_id          uuid unique,                  -- trazabilidad de la cadena de renovaciones
  constitution_tx_id       uuid not null,
  closing_tx_id            uuid unique,
  unique (investment_id, user_id),
  foreign key (investment_id, user_id)      references public.investments (id, user_id),
  foreign key (renewed_from_id, user_id)    references public.fixed_deposits (investment_id, user_id),
  foreign key (constitution_tx_id, user_id) references public.transactions (id, user_id),
  foreign key (closing_tx_id, user_id)      references public.transactions (id, user_id),
  check ((status = 'active') = (closing_tx_id is null))
);
create index fixed_deposits_maturity_idx on public.fixed_deposits (user_id, matures_on) where status = 'active';

-- ---------- Dinero pendiente ----------
create table public.pending_receivables (
  id                      uuid primary key,              -- generado en el cliente
  user_id                 uuid not null references auth.users(id) on delete cascade,
  kind                    text not null check (kind in ('interest','loan_return')),
  concept                 text not null check (length(concept) between 1 and 120),
  amount_minor            bigint not null check (amount_minor > 0),
  currency                text not null references public.currencies(code),
  expected_on             date,
  origin                  text check (length(origin) <= 120),
  source_investment_id    uuid,
  status                  text not null default 'pending' check (status in ('pending','credited','cancelled')),
  recognized_tx_id        uuid not null,
  credited_tx_id          uuid unique,                   -- imposible acreditar dos veces
  credited_on             date,
  credited_to_account_id  uuid,
  created_at              timestamptz not null default now(),
  unique (id, user_id),
  foreign key (source_investment_id, user_id)   references public.investments (id, user_id),
  foreign key (recognized_tx_id, user_id)       references public.transactions (id, user_id),
  foreign key (credited_tx_id, user_id)         references public.transactions (id, user_id),
  foreign key (credited_to_account_id, user_id) references public.accounts (id, user_id),
  check ((status = 'credited') = (credited_tx_id is not null and credited_on is not null
                                  and credited_to_account_id is not null))
);
create index pending_receivables_open_idx on public.pending_receivables (user_id, expected_on) where status = 'pending';
-- trigger de máquina de estados: solo pending → credited | cancelled; estados finales inmutables

-- ---------- Objetivos ----------
create table public.financial_goals (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  module        text not null check (module in ('patrimonial','secondary')),
  recurrence    text not null default 'none' check (recurrence in ('none','monthly')),
  name          text not null check (length(name) between 1 and 80),
  target_minor  bigint not null check (target_minor > 0),
  currency      text not null references public.currencies(code),
  starts_on     date,
  ends_on       date,
  sort_order    int not null default 0,
  is_archived   boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, user_id),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  check (module = 'secondary' or recurrence = 'none')
);

create table public.goal_periods (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  goal_id       uuid not null,
  period_start  date not null,
  period_end    date not null,
  target_minor  bigint not null check (target_minor > 0),   -- copia congelada: cambiar la meta no reescribe el pasado
  status        text not null default 'open' check (status in ('open','closed')),
  closed_at     timestamptz,
  unique (id, user_id),
  unique (goal_id, period_start),                          -- rollover mensual idempotente
  foreign key (goal_id, user_id) references public.financial_goals (id, user_id),
  check (period_end >= period_start),
  check ((status = 'closed') = (closed_at is not null))
);

create table public.goal_contributions (
  id                 uuid primary key,                     -- generado en el cliente
  user_id            uuid not null references auth.users(id) on delete cascade,
  period_id          uuid not null,
  amount_minor       bigint not null check (amount_minor <> 0),   -- negativo = corrección
  contributed_on     date not null,
  source             text not null check (source in ('manual','transaction','surplus_transfer','reversal')),
  transaction_id     uuid,
  surplus_credit_id  uuid unique,
  reverses_id        uuid unique,
  note               text check (length(note) <= 200),
  created_at         timestamptz not null default now(),
  unique (id, user_id),
  foreign key (period_id, user_id)      references public.goal_periods (id, user_id),
  foreign key (transaction_id, user_id) references public.transactions (id, user_id),
  foreign key (reverses_id, user_id)    references public.goal_contributions (id, user_id),
  check ((source = 'surplus_transfer') = (surplus_credit_id is not null)),
  check ((source = 'reversal') = (reverses_id is not null))
);
create index goal_contributions_period_idx on public.goal_contributions (period_id);

create table public.surplus_credits (
  id                uuid primary key,                      -- generado en el cliente
  user_id           uuid not null references auth.users(id) on delete cascade,
  source_period_id  uuid not null,
  target_period_id  uuid not null,
  amount_minor      bigint not null check (amount_minor > 0),
  created_at        timestamptz not null default now(),
  unique (id, user_id),
  foreign key (source_period_id, user_id) references public.goal_periods (id, user_id),
  foreign key (target_period_id, user_id) references public.goal_periods (id, user_id),
  check (source_period_id <> target_period_id)
);
alter table public.goal_contributions
  add foreign key (surplus_credit_id, user_id) references public.surplus_credits (id, user_id);
-- superávit disponible(origen) = max(0, Σ aportes − target) − Σ surplus_credits salientes
-- la RPC bloquea la fila de origen (SELECT ... FOR UPDATE) antes de validar y transferir

-- ---------- Snapshots ----------
create table public.monthly_snapshots (
  id                      uuid primary key default gen_random_uuid(),
  user_id                 uuid not null references auth.users(id) on delete cascade,
  month                   date not null check (extract(day from month) = 1),
  currency                text not null references public.currencies(code),
  patrimony_minor         bigint not null,
  available_minor         bigint not null,
  investments_minor       bigint not null,
  pending_interest_minor  bigint not null check (pending_interest_minor >= 0),
  pending_loans_minor     bigint not null check (pending_loans_minor >= 0),
  fx_rates_used           jsonb not null default '[]'::jsonb,   -- [{pair, type, rate, date}]
  closed_at               timestamptz not null default now(),
  unique (user_id, month),                                       -- cierre idempotente
  check (patrimony_minor = available_minor + investments_minor + pending_interest_minor + pending_loans_minor)
);

create table public.annual_snapshots (                 -- también define el período anual
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid not null references auth.users(id) on delete cascade,
  year                     int not null check (year between 2000 and 2200),
  currency                 text not null references public.currencies(code),
  initial_capital_minor    bigint not null check (initial_capital_minor > 0),
  target_growth            numeric(9,6) not null default 0.5,     -- 0.5 = +50 %
  target_patrimony_minor   bigint generated always as
                           (round(initial_capital_minor * (1 + target_growth))::bigint) stored,
  status                   text not null default 'open' check (status in ('open','closed')),
  closing_patrimony_minor  bigint,
  closed_at                timestamptz,
  unique (user_id, year),
  check ((status = 'closed') = (closed_at is not null and closing_patrimony_minor is not null))
);

-- ---------- Cotizaciones, proyecciones, sistema ----------
create table public.exchange_rates (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  base_currency   text not null references public.currencies(code),   -- 1 base = rate quote
  quote_currency  text not null references public.currencies(code),
  rate_type       text not null check (rate_type in ('oficial','mep','ccl','blue','custom')),
  rate            numeric(20,8) not null check (rate > 0),
  rate_date       date not null,
  source          text not null default 'manual' check (source in ('manual','provider')),
  created_at      timestamptz not null default now(),
  unique (user_id, base_currency, quote_currency, rate_type, rate_date),
  check (base_currency <> quote_currency)
);
create index exchange_rates_lookup_idx
  on public.exchange_rates (user_id, base_currency, quote_currency, rate_type, rate_date desc);

create table public.projections (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name           text not null check (length(name) between 1 and 80),
  scenario_kind  text not null check (scenario_kind in ('optimistic','conservative','custom')),
  params         jsonb not null check (jsonb_typeof(params) = 'object'),  -- validado con Zod en cliente
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table public.sync_operations (
  op_id        uuid primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  kind         text not null,
  status       text not null check (status in ('applied','rejected')),
  result       jsonb,
  error_code   text,
  received_at  timestamptz not null default now()
);

create table public.audit_logs (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  table_name  text not null,
  record_id   text not null,
  action      text not null check (action in ('insert','update','delete','rpc')),
  op_id       uuid,
  old_data    jsonb,
  new_data    jsonb,
  at          timestamptz not null default now()
);
create index audit_logs_user_idx on public.audit_logs (user_id, at desc);
-- poblada por triggers SECURITY DEFINER y por las RPC; append-only (forbid_mutation)

-- ---------- Vistas de lectura ----------
create view public.account_balances with (security_invoker = true) as
select a.id as account_id, a.user_id, a.kind, a.system_role, a.currency,
       coalesce(sum(l.amount_minor), 0)::bigint as balance_minor,
       coalesce(sum(l.quantity_delta), 0)       as quantity
from public.accounts a
left join public.transaction_lines l on l.account_id = a.id
group by a.id;
```

### 3.3 Políticas RLS

Tres familias de tablas:

| Familia | Tablas | SELECT | INSERT / UPDATE | DELETE |
|---------|--------|--------|-----------------|--------|
| Catálogo | `currencies` | todos los autenticados | — | — |
| Catálogo mixto | `asset_categories` | sistema + propias | propias | — |
| Configuración del usuario | `profiles`, `app_settings`, `accounts`, `categories`, `financial_goals`, `exchange_rates`, `projections` | propias | propias | solo `exchange_rates`, `projections` (el resto se archiva) |
| Mayor e historia (solo RPC) | `transactions`, `transaction_lines`, `investments`, `investment_valuations`, `fixed_deposits`, `pending_receivables`, `goal_periods`, `goal_contributions`, `surplus_credits`, `monthly_snapshots`, `annual_snapshots`, `sync_operations`, `audit_logs` | propias | — (solo RPC) | — |

```sql
-- =========================================================
-- 0002_rls.sql
-- =========================================================

-- Defensa en profundidad: anon no toca nada; authenticated sin escritura directa en el mayor
revoke all on all tables in schema public from anon;
revoke insert, update, delete on
  public.transactions, public.transaction_lines, public.investments,
  public.investment_valuations, public.fixed_deposits, public.pending_receivables,
  public.goal_periods, public.goal_contributions, public.surplus_credits,
  public.monthly_snapshots, public.annual_snapshots, public.sync_operations,
  public.audit_logs, public.currencies
from authenticated;

-- RLS en TODAS las tablas
do $$
declare t text;
begin
  foreach t in array array[
    'currencies','asset_categories','profiles','app_settings','accounts','categories',
    'transactions','transaction_lines','investments','investment_valuations','fixed_deposits',
    'pending_receivables','financial_goals','goal_periods','goal_contributions','surplus_credits',
    'monthly_snapshots','annual_snapshots','exchange_rates','projections','sync_operations','audit_logs'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Catálogos
create policy currencies_read on public.currencies
  for select to authenticated using (true);

create policy asset_categories_read on public.asset_categories
  for select to authenticated using (user_id is null or user_id = (select auth.uid()));
create policy asset_categories_insert on public.asset_categories
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy asset_categories_update on public.asset_categories
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Perfil (la PK es el user id)
create policy profiles_rw on public.profiles
  for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Configuración del usuario: select/insert/update propios
do $$
declare t text;
begin
  foreach t in array array['app_settings','accounts','categories','financial_goals','exchange_rates','projections'] loop
    execute format(
      'create policy %1$s_select on public.%1$I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format(
      'create policy %1$s_insert on public.%1$I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format(
      'create policy %1$s_update on public.%1$I for update to authenticated
         using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- DELETE permitido solo donde no rompe historia
create policy exchange_rates_delete on public.exchange_rates
  for delete to authenticated using (user_id = (select auth.uid()));
create policy projections_delete on public.projections
  for delete to authenticated using (user_id = (select auth.uid()));
revoke delete on public.accounts, public.categories, public.financial_goals, public.app_settings from authenticated;

-- Cuentas: las de sistema y las de inversión las crea solo la RPC
create policy accounts_insert_user_kinds on public.accounts
  as restrictive for insert to authenticated
  with check (kind in ('cash','income','expense') and system_role is null);

-- Mayor e historia: solo lectura propia
do $$
declare t text;
begin
  foreach t in array array[
    'transactions','transaction_lines','investments','investment_valuations','fixed_deposits',
    'pending_receivables','goal_periods','goal_contributions','surplus_credits',
    'monthly_snapshots','annual_snapshots','sync_operations','audit_logs'
  ] loop
    execute format(
      'create policy %1$s_select on public.%1$I for select to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end $$;
```

Notas:
- `(select auth.uid())` en lugar de `auth.uid()` para que Postgres lo evalúe una vez por query (recomendación de Supabase para rendimiento de RLS).
- Funciones de `private` no son accesibles por PostgREST; las RPC públicas hacen `revoke execute ... from public, anon` y `grant execute ... to authenticated`.
- Tests pgTAP obligatorios: usuario B no puede leer, insertar ni referenciar filas del usuario A en ninguna tabla.

### 3.4 RPC (firmas, sin implementación)

Todas: `security definer`, `set search_path = ''`, primer paso `v_uid := auth.uid(); if v_uid is null then raise ...`, registran `sync_operations` y `audit_logs`.

```
record_transaction(p_op_id, p_type, p_booked_on, p_description, p_category_id, p_lines jsonb)
transfer_between_accounts(p_op_id, p_from, p_to, p_amount_minor, p_booked_on, p_description)
reverse_transaction(p_op_id, p_transaction_id, p_reason)
create_investment(p_op_id, ...) / buy_asset(...) / sell_asset(...) / revalue_investment(...)
constitute_fixed_deposit(p_op_id, p_from_account, p_institution, p_principal, p_tna, p_term_days, ...)
mature_fixed_deposit(p_op_id, p_fd_id, p_to_account, p_interest_credited boolean)
renew_fixed_deposit(p_op_id, p_fd_id, p_mode, p_extra_minor, p_new_tna, p_new_term_days)
recognize_pending(p_op_id, p_kind, p_concept, p_amount, p_currency, p_expected_on, p_origin)
lend_money(p_op_id, p_from_account, p_amount, p_concept, p_expected_on)
credit_pending(p_op_id, p_pending_id, p_to_account, p_credited_on)
add_goal_contribution(p_op_id, p_period_id, p_amount, p_date, p_note)
transfer_surplus(p_op_id, p_source_period_id, p_target_period_id, p_amount)
rollover_my_month()                 -- idempotente, la llama el cliente al abrir en un mes nuevo
open_annual_period(p_year, p_initial_capital, p_target_growth) / close_annual_period(p_year)
delete_my_account()
-- internas (pg_cron, sin auth.uid()):
private.run_monthly_rollover() · private.process_fixed_deposit_maturities()
```

---

## 4. Diseño inicial de pantallas

Las cifras de los wireframes son ilustrativas, NO datos.

### 4.1 Inicio — PC (≥ 1280px)

```
┌──────────┬───────────────────────────────────────────────────────────────────────────┐
│ ▣ FT     │ FINANCIAL TERMINAL        ● Sincronizado · act. 11/11 14:32   [ARS ▾]  ⚙   │
│          ├───────────────────────────────────────────────────────────────────────────┤
│ ⌂ Inicio │ PATRIMONIO GLOBAL                                       USD MEP 1.180,00 │
│ ⇄ Movim. │ $ 48.650.000,00                                         del 10/11/2026   │
│ ◈ Invers.│ +$18.650.000 · +62,17 % nominal 2026 (no ajustado por inflación)          │
│ ◎ Objet. │ ┌────────────┬────────────┬────────────┬────────────┬──────────────┐     │
│ ∿ Proyec.│ │Inicial 2026│ Disponible │ Inversiones│ Int. pend. │ Dev. pend.   │     │
│ ☰ Histor.│ │ 30.000.000 │ 12.300.000 │ 33.950.000 │ 1.400.000 ▮│  1.000.000 ▮ │     │
│ ⎙ Report.│ └────────────┴────────────┴────────────┴────────────┴──────────────┘     │
│ ⚙ Config.├─────────────────────────────────────┬─────────────────────────────────────┤
│ ⚿ Segur. │ 01 METAS PATRIMONIALES              │ 02 METAS SECUNDARIAS                │
│          │ $47M  ████████████████████ 103,5 % ▸│ Ahorro nov.  $500k ████████ 120 %   │
│          │       cian · excedente $1,65M       │   superávit $100.000  [Trasladar →] │
│          │ $50M  ███████████████▓▓▒░ 97,3 %    │ Mercado Pago $2M   █████░░░  61 %   │
│          │ $60M  ████████████▓▓▒░░░░ 81,1 %    │   faltante $780.000 · vence 31/12   │
│          │ $100M ███████▓▒░░░░░░░░░░ 48,7 %    │ + Nuevo objetivo                    │
│ ┌──────┐ │ ▮ disponible ▮ int. pend ▮ dev. pend│                                     │
│ │+ Mov.│ ├─────────────────────────────────────┴─────────────────────────────────────┤
│ │  N   │ │ 03 EVOLUCIÓN ANUAL 2026                         [2025] [2026 ▾]           │
│ └──────┘ │  50M ┤                                   ╭── real                       │
│          │  45M ┤┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄ objetivo $45M                 │
│          │  30M ┼───╯                                                                │
│          │ Inicial 30M · Actual 48,65M · +18,65M (+62,2 %) · vs objetivo +3,65M      │
└──────────┴───────────────────────────────────────────────────────────────────────────┘
Atajos: N nuevo movimiento · / buscar · G I / G M / G V navegación
```

### 4.2 Inicio — Celular (< 768px)

```
┌────────────────────────────┐
│ FINANCIAL TERMINAL   ● ⚙  │
│ act. 14:32 · ARS ▾         │
├────────────────────────────┤
│ PATRIMONIO GLOBAL          │
│ $48.650.000,00             │
│ +62,17 % nominal 2026      │
│ ████████████████▓▓▒        │
│ Disp 12,3M · Inv 33,95M    │
│ ▮Int 1,4M · ▮Dev 1,0M      │
│ USD MEP 1.180 · 10/11      │
├────────────────────────────┤
│ 01 METAS PATRIMONIALES     │
│ $47M  ██████████ 103,5 %   │
│ $50M  █████████▒  97,3 %   │
│ $60M  ████████▒░  81,1 %   │
│ $100M █████░░░░░  48,7 %   │
├────────────────────────────┤
│ 02 METAS SECUNDARIAS    ›  │
│ Ahorro nov. ████████ 120 % │
├────────────────────────────┤
│ 03 EVOLUCIÓN ANUAL      ›  │
│ [mini gráfico línea]       │
│                      (＋)  │ ← FAB nuevo movimiento
├────────────────────────────┤
│  ⌂     ⇄     ◈     ◎    ⋯  │
│ Inicio Mov  Inv  Obj  Más  │
└────────────────────────────┘
```

### 4.3 Movimientos

PC — tabla con filtros en URL, formulario en panel lateral:

```
┌ MOVIMIENTOS ─────────────────────────────────────────────┬ NUEVO MOVIMIENTO ──────┐
│ [🔍 buscar…] [Fecha ▾] [Categoría ▾] [Cuenta ▾] [Tipo ▾] │ Tipo   [Transferencia▾]│
├──────────┬──────────────┬───────────┬──────────┬────────┤ Fecha  [11/11/2026]    │
│ Fecha    │ Descripción  │ Origen    │ Destino  │ Importe│ Origen [Galicia ARS ▾] │
│ 11/11    │ Pase a MP    │ Galicia   │ M. Pago  │ 500.000│ Destino[Mercado Pago▾] │
│ 10/11 ⟲ │ Corrección   │ …         │ …        │ −20.000│ Importe[      500.000] │
│ 09/11 ⏳ │ Sueldo (pend)│ —         │ Galicia  │ +1,2M  │ Descr. [            ]  │
├──────────┴──────────────┴───────────┴──────────┴────────┤ Patrimonio: sin cambio │
│ ‹ 1 2 3 … ›                              50 por página  │ [Cancelar] [Registrar] │
└─────────────────────────────────────────────────────────┴────────────────────────┘
⏳ = pendiente de sincronizar · ⟲ = reversión
```

Celular — lista agrupada por fecha, filtros y formulario en bottom sheet:

```
┌────────────────────────────┐
│ MOVIMIENTOS     🔍  ⚲ 2    │ ← 2 filtros activos
├────────────────────────────┤
│ HOY · 11/11                │
│ ⇄ Pase a MP       500.000  │
│   Galicia → Mercado Pago   │
│ AYER · 10/11               │
│ ⟲ Corrección      −20.000  │
│ ⏳ Sueldo        +1.200.000 │
├────────────────────────────┤
│ ⌂    ⇄    ◈    ◎    ⋯      │
└────────────────────────────┘
```

### 4.4 Inversiones

PC — tabla filtrable/ordenable:

```
┌ INVERSIONES ─────── [Todas ▾] [Activas ▾] [Vence ↑] ──────────────── [+ Nueva] ┐
│ Tipo │ Entidad/Activo │ Capital    │ TNA    │ Días│ Vence  │ Int. est. │ Estado │
│ PF   │ Banco Nación   │ 10.000.000 │ 35,00 %│ 30  │ 20/11  │ 287.671,23│ Activo │
│ FCI  │ Money Market X │  5.200.000 │   —    │  —  │   —    │     —     │ Activo │
│ USD  │ Dólar MEP      │ US$ 8.000  │   —    │  —  │   —    │     —     │ Activo │
└──────────────────────────────────────────────────────────────────────────────────┘
Detalle de PF: cadena de renovaciones · [Renovar] [Simular] [Comparar tasas]
```

Celular — tarjetas:

```
┌────────────────────────────┐
│ PF · Banco Nación   Activo │
│ $10.000.000 · 35 % · 30 d  │
│ Vence 20/11 (en 9 días)    │
│ Int. est. $287.671,23      │
│ [Renovar]      [Detalle ›] │
└────────────────────────────┘
```

### 4.5 Objetivos y Proyecciones (resumen)

- **Objetivos**: PC en dos columnas (patrimoniales / secundarias) + selector de mes para el historial; celular con pestañas `Patrimoniales | Secundarias | Historial`. Trasladar superávit: modal (PC) / bottom sheet (celular) con origen, destino, importe máximo disponible.
- **Proyecciones**: PC con escenarios lado a lado (optimista / conservador / personalizado) y un gráfico combinado; celular con pestañas por escenario. Cada escenario muestra explícitamente TNA, plazos, aportes y la leyenda "Nominal, sin garantía de resultados".

### 4.6 Reglas visuales transversales

- Cifras siempre en fuente mono con `font-variant-numeric: tabular-nums`.
- Barras: ancho = min(100 %, patrimonio/meta). Segmentos proporcionales a la composición disponible/int./dev. Color del segmento disponible según banda (<50 rojo, 50–79,99 amarillo, 80–100 verde, >100 cian) [HUECO-23]. Cada barra con `role="progressbar"`, `aria-valuenow` real (puede ser >100) y `aria-valuetext` con importes.
- Tablas → tarjetas en celular con el mismo componente `DataView` (una sola fuente de columnas).

---

## 5. Plan de implementación

El orden del §17 se reordena (ver [HUECO-1], [HUECO-2], [HUECO-3]). Cada etapa termina con su Definition of Done verificada en Playwright **desktop + Pixel + iPhone**.

| Etapa | Contenido | DoD |
|-------|-----------|-----|
| **0. Cimientos** | Repo, Vite+TS strict, ESLint + reglas de dependencias, Vitest, Playwright, Supabase CLI local, CI (lint, typecheck, tests, pgTAP), cabeceras en `vercel.json`. | CI verde en un PR vacío. |
| **1. Finance Core** (spec E3) | Money/Rate/redondeo, reglas de posteo, patrimonio, metas, interés PF, interés compuesto, crecimiento anual, FX. Fixtures de los CASOS 1–5. | 100 % de los casos de aceptación del core en verde; cobertura ≥ 95 % en `core/`. |
| **2. Base de datos** (spec E4 parte) | Migraciones 0001–0002, triggers de invariantes, RPC de mayor (`record_transaction`, `transfer`, `reverse`), `sync_operations`. | pgTAP: RLS cruzada, balanceo, inmutabilidad, idempotencia; los mismos fixtures del core pasan contra SQL. |
| **3. Design system + layouts** (spec E1) | Tokens, tipografía, atoms/molecules (Amount, SegmentedBar, ProgressBar, StatTile), Desktop/Mobile shell, router con lazy routes. | Storybook o página de catálogo; sin scroll horizontal 360–2560 px; axe sin violaciones. |
| **4. Auth + cuentas + movimientos + capa offline** (spec E4) | Supabase Auth, onboarding (saldos iniciales, período 2026), cuentas, Movimientos completo. **Dexie + outbox + sync desde acá.** | CASO 4 y CASO 6 en E2E (offline→online×2). |
| **5. Dashboard real** (spec E2) | Patrimonio global, 3 módulos con datos reales, cotizaciones. | CASO 2 y CASO 7 en E2E. |
| **6. Inversiones y plazos fijos** (spec E5) | PF completo (constituir, vencer, renovar, simular, comparar), otras inversiones, valuaciones/revaluación, vencimientos por pg_cron. | Tests de interés con las 3 convenciones de redondeo; trazabilidad de renovación. |
| **7. Dinero pendiente** (falta en el spec) | Reconocer interés pendiente, préstamo otorgado, acreditar. | CASO 3 en E2E; doble acreditación rechazada por la base. |
| **8. Objetivos, superávits, historial** (spec E6) | Períodos, aportes, traslado de superávit, rollover mensual (cliente + pg_cron), snapshots mensuales. | CASO 1 y CASO 5; rollover ejecutado 2 veces sin duplicar. |
| **9. Evolución anual** (falta en el spec) | Períodos anuales, gráfico, cierre anual. | Cierre anual idempotente; comparación siempre vs capital inicial. |
| **10. Proyecciones** (spec E7) | Simulador, escenarios guardados, comparación. | Tests del core para tiempo-a-meta. |
| **11. Seguridad** (spec E8 parte) | TOTP, PIN + cifrado local, WebAuthn (según [HUECO-8]), timeout, logout global, exportación y borrado de cuenta. | Pentest checklist propio; borrar cuenta deja servidor y dispositivo vacíos. |
| **12. Reportes** (spec E8 parte) | PDF/CSV/XLSX en el navegador (carga diferida de las librerías). | Archivos válidos en PC y celular (iOS vía Web Share). |
| **13. PWA + rendimiento + producción** (spec E9) | Manifest, SW, instalación, Lighthouse, despliegue. | Lighthouse móvil ≥ 90 rendimiento y accesibilidad; instalada en Android/iOS/desktop. |

---

## 6. Contradicciones y huecos del spec

### Bloqueantes (necesito decisión antes de la etapa indicada)

| # | Problema | Propuesta |
|---|----------|-----------|
| **1** | §17 pone el **Dashboard (E2) antes del motor (E3) y la base (E4)**. Sin datos reales, el dashboard solo puede mostrar cifras inventadas, lo que choca con §15 ("no incluir información ficticia") y §18 ("no inventes saldos"). | Reordenar: core → DB → layouts → movimientos → dashboard (§5). |
| **2** | **Offline en E8**, pero offline-first condiciona toda la capa de datos (UUID en cliente, outbox, idempotencia, réplica local). Agregarlo al final implica reescribir E4–E7. | Diseñar e implementar la outbox junto con Movimientos (E4). |
| **3** | **§8 Dinero pendiente, §6 Evolución anual, cotizaciones y cierre anual no aparecen en ninguna etapa** del §17. | Etapas 7 y 9 nuevas. |
| **4** | Fórmula de patrimonio (§3) vs plazos fijos: ¿el interés estimado de un PF vigente es "valor de inversión" o "interés pendiente"? Si es ambos, se duplica (viola "nunca duplicar activos"). | No contarlo hasta vencimiento/reconocimiento (§1.3). |
| **5** | "Importes en BIGINT centavos" (§1, §12) es incompatible con **cripto y cuotapartes fraccionarias** (BTC usa 8 decimales, ETH 18). | Valor fiat en BIGINT + cantidad en `NUMERIC(38,18)` (A8). |
| **6** | "Saldos derivados de movimientos" (§9) vs **inversiones con precio de mercado** (FCI, acciones, dólares): su valor cambia sin movimientos. | Asientos de revaluación (A9). |
| **11** | Metas inconsistentes: patrimoniales 47/50/60/100M (§4), proyecciones 50/60/80/100M (§10), objetivo anual 45M (§6). ¿Son el mismo conjunto o tres listas independientes? | Tres listas independientes, editables; proyecciones ofrece "usar mis metas patrimoniales" como atajo. |
| **12** | Tipos de movimiento (§9) **no incluyen**: préstamo otorgado (¿cómo entra dinero a "devoluciones pendientes"?), saldo inicial (¿cómo se cargan los $30M de arranque?), cambio de moneda, revaluación. | Agregarlos (§1.3). |
| **14** | Capital inicial 2026 = $30M fijo, pero los saldos iniciales que cargue el usuario pueden sumar otra cifra. ¿Cuál manda? ¿Y el capital inicial de 2027: es el cierre de 2026 automático o manual? | Capital inicial del año = patrimonio de cierre del año anterior; para 2026 se toma el valor cargado y se muestra la diferencia contra la suma de saldos iniciales. |
| **15** | Metas secundarias "independientes del patrimonio" (§5): no se define de dónde sale el **capital acumulado** (¿aportes manuales? ¿saldo de la cuenta Mercado Pago? ¿movimientos etiquetados?). | Aportes explícitos (asignaciones, no dinero) con vínculo opcional a un movimiento. Modo "vinculado al saldo de una cuenta" como mejora futura. |
| **16** | Traslado de superávit: tras trasladar, ¿el objetivo origen sigue mostrando 120 % o baja a 100 %? | Origen conserva el % real; muestra "superávit trasladado" y "disponible" por separado. |
| **17** | Cotización: ¿oficial, MEP, CCL o blue? ¿Qué se muestra si no hay cotización para la fecha? | Tipo por defecto configurable (MEP); sin cotización se usa la última anterior con advertencia; si no hay ninguna, el activo se muestra en su moneda y se excluye del total con aviso explícito. |
| **18** | Redondeo "al centavo" sin modo definido (half-up, half-even, truncado). Los bancos no son uniformes. | `half_up` por defecto, configurable por PF. |

### Seguridad / plataforma

| # | Problema | Propuesta |
|---|----------|-----------|
| **7** | "No guardar tokens en localStorage" (§13): supabase-js los guarda ahí por defecto. Y moverlos a IndexedDB **no es más seguro** frente a XSS: cualquier JS de la página lee ambos. Cookies `httpOnly` requieren un backend propio (BFF), que el stack no contempla. | Storage adapter propio: access token en memoria, refresh token en IndexedDB cifrado con la clave del PIN cuando está activo. CSP estricta como defensa real. BFF solo si se acepta sumar un servidor. |
| **8** | WebAuthn/passkeys (§13): hay que verificar el soporte actual de passkeys en Supabase Auth. Para **desbloqueo local que descifre datos** hace falta la extensión PRF, con soporte desigual entre navegadores. | Verificar antes de E11. Fallback: biometría solo como desbloqueo de UX; el cifrado depende del PIN. |
| **9** | PIN sin cifrado local es cosmético (los datos siguen legibles en IndexedDB). | El PIN deriva (PBKDF2/WebCrypto) la clave AES-GCM de la réplica local. |
| **10** | §12 exige que las RPC validen `auth.uid()`, pero **pg_cron no tiene usuario** (cierre mensual, renovación automática de PF). | Funciones internas en schema `private`, no expuestas, separadas de las RPC públicas. |
| **20** | Safari/iOS: sin Background Sync, IndexedDB puede ser desalojado en sitios no instalados, y las descargas en PWA standalone son poco fiables. | Sync en `online`/`focus`/`visibilitychange`; `navigator.storage.persist()`; aviso si la outbox tiene datos y la app no está instalada; exportación vía Web Share API con archivos en iOS. |
| **22** | Renovación automática de PF (§7) requiere un proceso de servidor en la fecha de vencimiento. | `private.process_fixed_deposit_maturities()` diario con pg_cron. |

### Menores / de interpretación

| # | Problema | Propuesta |
|---|----------|-----------|
| **13** | No se contemplan **devoluciones parciales** de préstamos. | Acreditación parcial = acreditar el importe y crear un pendiente remanente vinculado. |
| **19** | TanStack Query (§1) se superpone con Dexie como caché local. | Lecturas desde Dexie; TanStack Query para mutaciones RPC y datos solo-servidor (A5). |
| **21** | En celular no hay acción explícita para "nuevo movimiento" (en PC sí). | FAB en Inicio y Movimientos. |
| **23** | Con patrimonio > meta, ¿los segmentos violetas se mantienen dentro de la barra cian? | Barra al 100 %, segmento disponible en cian, segmentos violetas proporcionales. |
| **24** | "Exactamente tres módulos" (§3) + bloque Patrimonio Global = cuatro bloques. | Patrimonio Global es parte del encabezado, no un módulo. |
| **25** | La lista de tablas de §12 tiene `assets` y `investments` sin distinguir. | `accounts` + `investments` (A2). |

---

## 7. Alcance v1 (aprobado 2026-11-11)

> **Reemplazado por §8 (2026-11-12).** El proyecto pasó a ser local y monousuario. Se conserva como registro histórico. Las secciones 1.2 (A3–A6, A13), 3 (SQL de PostgreSQL y RLS) y 4.6 siguen siendo válidas solo en lo que §8 no contradiga.

Objetivo: que un usuario real empiece a cargar sus datos. Decisiones aprobadas: reordenamiento de etapas, interés de PF solo al vencimiento ([HUECO-4]), cantidad aparte para activos fraccionarios ([HUECO-5]), CSP estricta en lugar de mover tokens fuera de localStorage ([HUECO-7]).

### 7.1 Funcionalidad

**Entra en v1**: autenticación, cuentas, saldo inicial, movimientos (ingreso, egreso, transferencia, préstamo otorgado, corrección por reversión), plazos fijos (constituir, vencer, renovar), dinero pendiente (reconocer y acreditar), objetivos patrimoniales y secundarios (incluido el ahorro mensual con cierre de mes), período anual 2026 y dashboard con los 3 módulos.

**También entra en v1** (adelantado por la restricción de infraestructura gratuita, §7.10): exportación CSV/XLSX de movimientos y saldos, y backup semanal cifrado.

**Queda para después de v1**: registro offline con outbox, proyecciones, exportación PDF y reportes completos, WebAuthn, PIN y cifrado local, otras inversiones (FCI, acciones, bonos, dólares, cripto), cotizaciones y multimoneda, traslado de superávits, reportes.

### 7.2 Offline en v1

- **Solo lectura offline**: la réplica en Dexie se refresca después de cada escritura confirmada y al recuperar el foco o la conexión. Sin conexión, las acciones de escritura se deshabilitan y se indica "sin conexión".
- **Preparado para la outbox**: todas las RPC ya reciben `p_op_id` generado en el cliente y son idempotentes (`sync_operations`). La UI escribe a través de un puerto `OperationGateway`; en v1 su adapter llama directo a la RPC, y después de v1 se reemplaza por uno que encola en Dexie sin tocar las features.

### 7.3 v1 monomoneda (ARS)

Sin cotizaciones en v1, todas las cuentas son ARS. El Finance Core rechaza mezclar monedas en el patrimonio (error `MULTI_CURRENCY_NOT_SUPPORTED`) en lugar de sumar mal. **Riesgo**: si el usuario tiene dólares, quedan fuera hasta la versión con cotizaciones.

### 7.4 Tablas en v1: 18 de 22

`currencies`, `asset_categories` (solo `fixed_deposit`), `profiles`, `app_settings`, `accounts`, `categories`, `transactions`, `transaction_lines`, `investments`, `fixed_deposits`, `pending_receivables`, `financial_goals`, `goal_periods`, `goal_contributions`, `monthly_snapshots`, `annual_snapshots`, `sync_operations`, `audit_logs`.

Diferidas: `surplus_credits`, `investment_valuations`, `exchange_rates`, `projections`.

### 7.5 Etapas de v1: 10

| Etapa | Contenido | Estado |
|-------|-----------|--------|
| 0 | Cimientos: repo, TS strict, Vitest. **CI** (typecheck, tests, cobertura ≥ 95 %, `npm audit`, gitleaks) + **Dependabot**. **`docs/adr/`** con las decisiones ya tomadas. **README** esqueleto. Pendiente: ESLint con reglas de dependencias, Supabase local. | Parcial |
| 1 | Finance Core + casos de aceptación 1–5 | ✅ |
| 2 | Base de datos v1 (18 tablas, RLS, RPC idempotentes). **pgTAP en CI**. **Registro libre desactivado** en `supabase/config.toml` (`enable_signup = false`, anónimos desactivados). | |
| 3 | Design system + layouts PC/celular. **Playwright configurado** con proyectos desktop (Chromium), Android (Pixel) e iPhone (WebKit), corriendo en CI. | |
| 4 | Auth + cuentas + saldo inicial + movimientos + réplica offline de lectura. **E2E: login, registrar movimiento.** | |
| 5 | Dinero pendiente + préstamo otorgado. **E2E: acreditar pendiente.** | |
| 6 | Plazos fijos (constituir, vencer, renovar; vencimientos con pg_cron). **E2E: constituir plazo fijo.** | |
| 7 | Objetivos (módulos 01 y 02, cierre mensual) + período anual | |
| 8 | Dashboard con los 3 módulos sobre datos reales. **E2E: ver el dashboard** (mismos importes en PC y celular, sin scroll horizontal = CASO 7). **Exportación CSV/XLSX** de movimientos y saldos, generada en el navegador. | |
| 9 | Endurecimiento y salida: TOTP opcional, CSP/HSTS, logout global, borrado de datos locales al cerrar sesión, PWA instalable. **Deploy de producción** (alta manual de usuarios). **Job diario** (anti-pausa + mantenimiento) y **backup semanal cifrado** con su runbook de restauración, ambos antes de cargar datos reales. **Modo demo** completo y su deploy separado. **README de portfolio** final. | |

### 7.6 CI (Etapa 0, ampliado en 2 y 3)

| Job | Qué hace | Bloquea el merge |
|-----|----------|------------------|
| `quality` | `npm ci`, `tsc --noEmit`, `vitest run --coverage` con umbral 95 % | Sí |
| `audit` | `npm audit --omit=dev --audit-level=high` (dependencias de runtime) | Sí |
| `secrets` | gitleaks sobre todo el historial | Sí |
| `database` (Etapa 2) | `supabase start` + `supabase test db` (pgTAP) + tests de paridad core ↔ SQL | Sí |
| `e2e` (Etapa 3) | Playwright: desktop, Pixel, iPhone, contra Supabase local | Sí |
| Dependabot | PRs semanales de npm y GitHub Actions, agrupadas por minor/patch | — |

**[DECISIÓN]** `npm audit` solo bloquea por vulnerabilidades *high* o superiores en dependencias de runtime. Las de desarrollo se reportan pero no bloquean, porque no llegan al navegador del usuario.

### 7.7 Producción: sin registro libre (Etapa 2 y 9)

- `enable_signup = false` y sign-in anónimo desactivado en el proyecto Supabase de producción. En la UI de producción no hay pantalla de registro.
- Alta de usuarios a mano desde el dashboard de Supabase (Authentication → Add user → invitación por email), documentada en `docs/runbooks/create-user.md`.
- El onboarding (cuentas, saldos iniciales, período anual) arranca en el primer login, no en el alta.

### 7.8 Modo demo para portfolio (Etapa 9)

| Aspecto | Decisión |
|---------|----------|
| Aislamiento | **Proyecto Supabase separado** (`financial-terminal-demo`) y **proyecto Vercel separado** (`demo.` subdominio). Nunca comparten base, claves ni variables de entorno con producción. |
| Build | Flag `VITE_DEMO_MODE=true` solo en el deploy demo. El botón "Entrar como invitado" y el banner "Datos ficticios" dependen de ese flag; en el build de producción ese código se elimina por tree-shaking. |
| Invitado | **[DECISIÓN]** Sign-in anónimo de Supabase, habilitado solo en el proyecto demo y con CAPTCHA. Cada visitante obtiene su propio usuario, aislado por las mismas políticas RLS que producción. La alternativa (un usuario compartido) permite que un visitante vea o rompa lo que cargó otro. Verificar en la Etapa 9 la configuración vigente de anonymous sign-ins y CAPTCHA en Supabase. |
| Datos | Al entrar, la RPC `seed_demo_session()` carga un patrimonio ficticio para ese usuario con `is_demo = true`. Los montos son distintos de los del spec (nada de 30M / 45M / 47M / 500k), para no exponer cifras reales. El seed está en `supabase/demo/` y se aplica solo al proyecto demo. |
| Reseteo | pg_cron diario en el proyecto demo: borra los usuarios anónimos con más de 24 h (los datos se van en cascada). Así la base demo no crece sin límite. |
| CI/CD | Deploy demo desde `main` en un job aparte; las migraciones se aplican a los dos proyectos, el seed demo solo al demo. |

### 7.9 Documentación (ADRs en Etapa 0, README final en Etapa 9)

- `docs/adr/` en formato Nygard (Contexto, Decisión, Consecuencias), un archivo por decisión, numerado e inmutable: si una decisión cambia, se escribe un ADR nuevo que reemplaza al anterior.
- `README.md` orientado a portfolio: qué problema resuelve, link a la demo, capturas en PC y celular, diagrama de arquitectura, decisiones destacadas (con link a cada ADR), cómo correrlo localmente, estrategia de testing y estado del proyecto.

### 7.10 Infraestructura 100 % gratuita (aprobado 2026-11-12) — ver [ADR 0009](adr/0009-free-tier-infrastructure.md)

**Restricción:** Vercel Hobby + Supabase Free (2 proyectos: prod y demo). Ninguna función de plan pago.

**Límites verificados (2026-11-12)** en la página de precios y la documentación de Supabase:

| Límite del plan Free | Consecuencia en el diseño |
|----------------------|---------------------------|
| Máximo 2 proyectos activos | Prod y demo ocupan los dos. No hay staging en la nube: las migraciones se validan en Supabase local y en CI |
| Pausa tras 1 semana de baja "actividad de usuario sobre la base". La documentación no dice que pg_cron cuente | Job diario **externo** que hace una consulta real (abajo) |
| Proyecto pausado: se puede restaurar hasta 1 año después | Igual se evita la pausa: la app quedaría caída hasta restaurarla a mano |
| Backups automáticos: **no incluidos**. Supabase recomienda que los proyectos Free exporten por su cuenta | Backup semanal propio + exportación desde la app |
| PITR y add-on IPv4: solo planes pagos | No se usan |
| Conexión directa solo por IPv6; GitHub Actions solo tiene IPv4 | Desde CI se conecta por el **session pooler** (IPv4, puerto 5432) |
| Base de 500 MB, 5 GB de egress, logs de 1 día | Muy por encima del uso de una persona. Los logs de 1 día obligan a que los jobs reporten afuera (healthcheck) |
| pg_cron: la documentación no aclara si está disponible en Free | Se usa solo como disparador redundante, si existe (verificar en la Etapa 2) |
| Sign-in anónimo: incluido en Free | El modo demo (ADR 0008) funciona sin pagar |

**Job diario** (`.github/workflows/daily.yml`, prod y demo):
1. Se conecta por el session pooler con un rol de mínimo privilegio, `ops_runner`, que solo puede ejecutar `private.daily_tick()`.
2. `daily_tick()` es idempotente: registra un latido en `ops_heartbeats`, ejecuta el cierre mensual pendiente y procesa los vencimientos de plazos fijos. Así ningún mantenimiento depende de pg_cron.
3. Si pg_cron está disponible, también llama a `daily_tick()`. Dos disparadores no duplican nada.
4. Al terminar, avisa a un healthcheck externo gratuito (dead-man's switch). Si no llega el aviso, manda un email.

**Backup semanal** (`.github/workflows/backup.yml`, solo prod):
1. `pg_dump` con cliente PostgreSQL de la misma versión mayor que el servidor (fijada, no la del runner), por el session pooler.
2. Contenido: datos de `public` y los usuarios de `auth`. El esquema sale de las migraciones versionadas.
3. Cifrado con **age** usando una clave pública guardada en el repo. La **clave privada nunca está en GitHub**: la guarda el dueño, offline y en dos lugares. Aunque comprometan el repo o los secrets, los backups no se pueden descifrar.
4. Se sube como artifact de Actions con retención de 90 días (unos 13 backups). En un repo público los artifacts son descargables, pero están cifrados.
5. Restauración documentada en `docs/runbooks/restore-backup.md`, con un simulacro manual trimestral contra Supabase local. El simulacro no se automatiza porque requeriría la clave privada en CI.

**Exportación desde la app** (Etapa 8): CSV y XLSX de movimientos y saldos, generados en el navegador. No dependen de GitHub y sirven como segunda copia en manos del usuario.

**Riesgos y mitigaciones**

| Riesgo | Mitigación |
|--------|------------|
| GitHub desactiva en silencio los workflows programados de un repo **público** tras 60 días sin actividad: el job diario y el backup se cortarían juntos | Healthcheck externo con alerta por email; runbook para reactivarlos (`gh workflow enable`); Supabase además avisa por email antes de pausar |
| `pg_dump` por pooler: Supabase recomienda la conexión directa para dumps | El session pooler admite estado de sesión; se valida en la Etapa 9 con una restauración completa antes de cargar datos reales |
| El backup necesita la contraseña del rol `postgres` (leer `auth.users` lo exige) | Secret en un GitHub Environment `production` restringido a la rama `main`; el job diario usa `ops_runner`, no `postgres` |
| El SMTP integrado de Supabase tiene límites bajos de envío | Alcanza para dar de alta pocos usuarios a mano; si hiciera falta más, usar SMTP propio con un proveedor de capa gratuita |
| El paquete `xlsx` de npm está desactualizado (la versión vigente de SheetJS se distribuye fuera de npm) | Elegir la librería XLSX en la Etapa 8 con `npm audit` limpio como condición; CSV no necesita dependencias |

---

## 8. Arquitectura local monousuario (2026-11-12) — vigente

### 8.1 Qué cambia

El proyecto pasa a ser **personal y local**: un solo usuario, una PC que hace de servidor y, a veces, el celular por la WiFi de la casa.

| Se mantiene | Se elimina |
|-------------|------------|
| Finance Core (`src/core`) sin cambios | Supabase, PostgreSQL, RLS, pg_cron |
| Libro mayor de doble entrada (ADR 0001) | Modo demo y deploy en Vercel |
| Dinero exacto en unidades menores (ADR 0004 → 0014) | TOTP, WebAuthn |
| Interés de PF al vencimiento (ADR 0005), ARS-only (ADR 0007) | Réplica offline y outbox |
| Frontend React + Vite + Tailwind responsive | Job anti-pausa y backup por GitHub Actions |
| Operaciones idempotentes con `op_id` | `user_id` en las tablas (hay un solo usuario) |

ADRs nuevos: 0010 a 0015. Reemplazan a 0002, 0003, 0004, 0006, 0008 y 0009.

### 8.2 Vista general

```
┌──────────── PC del usuario ─────────────────────────────────────────────┐
│  Un solo proceso Node (≥ 26 LTS)                                        │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ Hono                                                              │  │
│  │  /            → frontend compilado (dist/web)                     │  │
│  │  /api/*       → auth (cookie httpOnly) → routes → services        │  │
│  │                                   │                               │  │
│  │                 services: Finance Core (src/core) + repositorios  │  │
│  │                 dentro de UNA transacción SQLite (BEGIN IMMEDIATE)│  │
│  │  jobs: al iniciar + cada 24 h → cierre mensual, vencimientos PF,  │  │
│  │        backup .db                                                 │  │
│  └───────────────────────────────┬───────────────────────────────────┘  │
│                    node:sqlite   │                                      │
│        <datos>/financial-terminal.db (WAL)   ──backup──► carpeta        │
│                                                          (Drive/OneDrive)│
└──────────────▲────────────────────────────────────▲─────────────────────┘
               │ http://localhost:4280              │ http://192.168.x.y:4280
           navegador PC                        celular (misma WiFi, opcional)
```

### 8.3 Decisiones técnicas

| # | Decisión | Por qué |
|---|----------|---------|
| L1 | **Hono** + `@hono/node-server` | API con Request/Response estándar; los tests llaman a `app.request()` sin levantar un puerto; middleware de cookies y headers incluido. |
| L2 | **`node:sqlite`** (incluido en Node, release candidate desde v25.7) en lugar de better-sqlite3 | Sin compilación nativa: instalar en la PC de alguien no técnico no requiere herramientas de build, y habilita un ejecutable único a futuro. |
| L3 | **argon2id de `node:crypto`** (desde v24.7.0) con parámetros OWASP (19 MiB, 2 pasadas, paralelismo 1) | Cumple "argon2" sin dependencias nativas. Medido: ~24 ms por hash en esta Mac. |
| L4 | **SQL a mano + migrador propio** (`PRAGMA user_version` + módulos `NNN-nombre.ts` que exportan el SQL, para que se empaqueten con el servidor sin depender de rutas en disco), sin ORM | El esquema es pequeño y las restricciones de integridad viven en SQL; un ORM agregaría una capa sin beneficio. |
| L5 | Tablas **`STRICT`**; importes en `INTEGER`; **decimales (tasas, cantidades) en `TEXT`** | En SQLite, `NUMERIC` convierte `'0.35'` a punto flotante. `STRICT` + `TEXT` lo impide (ADR 0014). |
| L6 | Lectura de enteros como `bigint` (`setReadBigInts(true)`) | Los importes llegan al Finance Core sin pasar por `number`. |
| L7 | Por conexión: `foreign_keys = ON`, `journal_mode = WAL`, `busy_timeout`, `synchronous = NORMAL` | SQLite trae las FK **desactivadas** por defecto; WAL permite leer mientras se escribe. |
| L8 | Un solo proceso sirve API y frontend en el mismo origen | Sin CORS; la cookie es `SameSite=Strict`. |
| L9 | Idempotencia: header `Idempotency-Key` (= `op_id`, UUID del cliente) en todo POST que muta | Doble toque en el celular o reintento de red → un solo movimiento (reinterpretación del CASO 6). |
| L10 | Jobs al iniciar y cada 24 h (cierre mensual, vencimientos de PF, backup), todos idempotentes | Reemplaza a pg_cron. La app solo corre con la PC prendida: lo pendiente se recupera al iniciar. |
| L11 | Datos en la carpeta de datos del usuario del SO (`%APPDATA%`, `~/Library/Application Support`, `~/.local/share`), nunca dentro de la carpeta de la app | Actualizar o reinstalar la app no puede borrar la base. |
| L12 | Validación con **Zod** compartida entre cliente y servidor (`src/shared`) | Una sola definición de cada payload. |

### 8.4 Estructura de carpetas

```
src/
├── core/                 # Finance Core — sin cambios
├── shared/               # schemas Zod + tipos de la API (cliente y servidor)
├── server/
│   ├── main.ts           # arranque: config, migraciones, jobs, listen
│   ├── app.ts            # composición Hono (testeable con app.request)
│   ├── config.ts         # puerto, carpeta de datos, LAN on/off, backups
│   ├── db/
│   │   ├── connection.ts # pragmas, bigint
│   │   ├── migrate.ts
│   │   ├── migrations/   # 001_initial.sql, ...
│   │   └── repositories/ # accounts, ledger, pending, deposits, goals, ...
│   ├── services/         # casos de uso: core + repos en una transacción
│   ├── routes/           # HTTP → schema → service → JSON
│   ├── auth/             # hash, sesiones, rate limit, guards Host/Origin
│   ├── jobs/             # daily: rollover, maturities, backup
│   └── backup/
└── web/                  # React (features/, ui/, app/) — estructura de §2
scripts/                  # lanzadores de doble clic por SO
tests/
├── integration/          # Vitest + SQLite :memory: vía app.request()
└── e2e/                  # Playwright desktop + emulación celular
```

Regla de dependencias: `web → shared` · `server → core, shared` · `core → nada`. El frontend **no** importa `src/core` para calcular saldos: los recibe calculados de la API (una sola fuente de verdad). Puede usar helpers puros de formato.

### 8.5 Esquema de tablas (20)

Convenciones: `STRICT`; ids `TEXT` (UUID generado en el cliente en las entidades que se crean por operación); fechas `TEXT` `YYYY-MM-DD` con `CHECK (date(x) = x)`; timestamps `TEXT` ISO UTC; importes `INTEGER` en unidades menores + `currency`; decimales `TEXT`.

| Grupo | Tabla | Columnas clave y restricciones |
|-------|-------|--------------------------------|
| Sistema | `app_settings` | fila única (`id = 1`): `timezone`, `base_currency`, `display_currency`, `backup_dir`, `backup_keep` (N), `lan_enabled`, `session_idle_minutes`, `goal_bar_color_mode` (`status` por defecto / `goal`) |
| | `app_user` | fila única: `password_hash` (argon2id, formato PHC), `failed_attempts`, `locked_until`, `created_at` |
| | `sessions` | `token_hash` PK (SHA-256 del token; el token en claro solo vive en la cookie), `created_at`, `last_seen_at`, `expires_at`, `user_agent` |
| | `operations` | `op_id` PK, `kind`, `request_hash`, `status` (`applied`/`rejected`), `response` JSON, `created_at`. Mismo `op_id` con distinto payload → 409 |
| | `audit_log` | append-only: `entity`, `entity_id`, `action`, `op_id`, `before`/`after` JSON, `at` |
| | `backup_runs` | `id`, `started_at`, `finished_at`, `path`, `size_bytes`, `status`, `error` |
| Catálogos | `currencies` | `code` PK, `minor_units`. Se cargan ARS, USD y EUR |
| | `asset_categories` | `code` PK, `name`. v1: solo `fixed_deposit` |
| Mayor | `accounts` | `kind` (`cash`/`investment`/`receivable`/`income`/`expense`/`equity`), `system_role`, `name`, `currency` FK, `institution`, `is_archived`; `UNIQUE (system_role, currency)` |
| | `categories` | `name` UNIQUE, `direction` (`income`/`expense`/`neutral`), `is_archived` |
| | `transactions` | `id` (= op_id), `type`, `booked_on`, `description`, `category_id`, `reverses_id` UNIQUE, `created_at`; `CHECK ((type = 'reversal') = (reverses_id IS NOT NULL))` |
| | `transaction_lines` | `transaction_id`, `account_id`, `currency`, `amount_minor` ≠ 0, `quantity_delta` TEXT; `UNIQUE (transaction_id, account_id)` |
| Inversiones | `investments` | `account_id` UNIQUE, `asset_category`, `name`, `status`, `opened_on`, `closed_on` |
| | `fixed_deposits` | `investment_id` PK, `institution`, `principal_minor`, `currency`, `tna` TEXT, `term_days`, `day_count_basis` (360/365), `rounding_mode`, `constituted_on`, `matures_on`, `estimated_interest_minor`, `status`, `renewal_mode`, `renewed_from_id` UNIQUE, `constitution_tx_id`, `closing_tx_id` UNIQUE |
| Pendientes | `pending_receivables` | `kind` (`interest`/`loan_return`), `concept`, `amount_minor` > 0, `currency`, `expected_on`, `origin`, `status`, `recognized_tx_id`, `credited_tx_id` UNIQUE, `credited_on`, `credited_to_account_id` |
| Objetivos | `financial_goals` | `module`, `recurrence`, `name`, `target_minor`, `currency`, `starts_on`, `ends_on`, `sort_order`, `archived_at` (NULL = activa), `color_key` (NULL = neutro), `icon` (NULL = `target`). `color_key` e `icon` guardan **claves**, no hex ni SVG, y se validan en la app, no con `CHECK` (ADR 0016) |
| | `goal_periods` | `goal_id`, `period_start`, `period_end`, `target_minor` (congelado), `status`; `UNIQUE (goal_id, period_start)` |
| | `goal_contributions` | `period_id`, `amount_minor` ≠ 0, `contributed_on`, `source`, `transaction_id`, `reverses_id` UNIQUE |
| Historia | `monthly_snapshots` | `month` UNIQUE (día 1), totales por componente, `fx_rates_used` JSON; `CHECK` de que el total = suma de componentes |
| | `annual_periods` | `year` UNIQUE, `initial_capital_minor`, `target_growth` TEXT, `status`, `closing_patrimony_minor`, `closed_at` |

**Cómo se hacen cumplir los invariantes en SQLite** (no tiene triggers diferidos ni RLS):

| Invariante | Dónde |
|------------|-------|
| Transacción balanceada por moneda | Finance Core (`createTransaction`) + verificación `SUM … GROUP BY currency` dentro de la misma transacción SQLite antes del `COMMIT` |
| Moneda de la línea = moneda de la cuenta | Trigger `BEFORE INSERT` con `RAISE(ABORT)` |
| Historial inmutable (`transactions`, `transaction_lines`, `goal_contributions`, `audit_log`) | Triggers `BEFORE UPDATE/DELETE` con `RAISE(ABORT)` |
| Máquinas de estado (pendiente, PF, período) | `CHECK` de consistencia + `UPDATE … WHERE status = 'pending'` con verificación de filas afectadas |
| Integridad referencial | FK con `PRAGMA foreign_keys = ON` en cada conexión (test que lo verifica) |
| Una sola escritura a la vez | `BEGIN IMMEDIATE` en cada operación de escritura |

**Preparado para cotizaciones (no se implementa):** todo importe guarda su moneda; `currencies` ya tiene USD y EUR; existen `app_settings.display_currency` y `monthly_snapshots.fx_rates_used`. Sumarlo después agrega la tabla `exchange_rates` (`base`, `quote`, `rate` TEXT, `rate_date`, `source`), un job diario del servidor que consulta una API pública, y cambia el cálculo del patrimonio para que convierta en lugar de rechazar. No hay que migrar datos.

### 8.6 API

Todo bajo `/api`, JSON. Los POST que mutan exigen `Idempotency-Key`.

| Área | Endpoints |
|------|-----------|
| Auth | `GET /auth/status` (¿hay contraseña creada?), `POST /auth/setup` (solo en el primer arranque), `POST /auth/login`, `POST /auth/logout`, `POST /auth/change-password` |
| Cuentas | `GET/POST /accounts`, `PATCH /accounts/:id` (renombrar, archivar) |
| Movimientos | `GET /transactions` (filtros + paginación), `POST /transactions/opening-balance` · `/income` · `/expense` · `/transfer` · `/:id/reverse` |
| Pendientes | `GET /pending`, `POST /pending/loans`, `POST /pending/interest`, `POST /pending/:id/credit`, `POST /pending/:id/void` |
| Plazos fijos | `GET /fixed-deposits`, `POST /fixed-deposits`, `POST /fixed-deposits/:id/mature` · `/renew` · `/void` |
| Objetivos | `GET/POST /goals`, `PATCH /goals/:id` (nombre, monto, fechas, color, ícono), `POST /goals/reorder` (lista ordenada de ids), `POST /goals/:id/archive` · `/unarchive`, `POST /goals/periods/:id/contributions`, `POST /goals/contributions/:id/reverse` |
| Año | `GET/POST /annual-periods`, `POST /annual-periods/:year/close` |
| Dashboard | `GET /dashboard` (patrimonio, barras, metas, evolución anual, ya calculados) |
| Exportación | `GET /export/movements.csv` · `.xlsx`, `GET /export/balances.csv` · `.xlsx` |
| Sistema | `GET/PATCH /settings`, `GET /backups`, `POST /backups/run`, `GET /system/lan-url` |

### 8.7 Seguridad local

| Riesgo | Medida |
|--------|--------|
| Fuerza bruta (un PIN de 4 dígitos se prueba entero en minutos) | Mínimo 6 dígitos (PIN) o 10 caracteres (contraseña); bloqueo creciente tras 5 fallos, guardado en `app_user`. El intento se cobra **antes** de verificar el hash, así que los intentos concurrentes no pueden saltear el contador. **Contadores separados para la PC y la red**: alguien en la WiFi puede bloquear el acceso desde el celular, nunca al dueño en la PC. Cuerpos de request limitados a 64 KiB |
| Robo de sesión | Token aleatorio de 256 bits en cookie `httpOnly` + `SameSite=Strict`; en la base solo su SHA-256; expiración por inactividad y absoluta; logout borra la fila |
| CSRF | `SameSite=Strict` + verificación del header `Origin` en todo POST/PATCH |
| DNS rebinding (una web externa apuntando a `localhost`) | Allowlist del header `Host`: `localhost`, `127.0.0.1` y la IP LAN detectada |
| Exposición en la red | Por defecto escucha solo en `127.0.0.1`. Con el acceso desde el celular activado, escucha además en las IPs **privadas** de la LAN (192.168.x, 10.x, 172.16–31.x), **nunca en `0.0.0.0`** (que expondría la app en VPNs, switches virtuales o una WiFi pública). Desactivarlo cierra los sockets de la LAN al instante; activarlo requiere reiniciar |
| XSS | CSP estricta en las respuestas del servidor (`default-src 'self'`) |
| **HTTP en la LAN** | Sin TLS, la contraseña y la cookie viajan en claro por la WiFi. Es aceptable en una red doméstica con WPA2/WPA3 y queda documentado. HTTPS en LAN exigiría instalar un certificado propio en el celular (difícil para un usuario no técnico): se evalúa después de v1 |

### 8.8 Backups

- **Snapshot consistente** con `VACUUM INTO` (o `sqlite.backup()`): nunca se copia el `.db` en uso, que con WAL puede quedar corrupto.
- Se escribe primero un archivo temporal en la carpeta destino y después se renombra: el cliente de Drive/OneDrive nunca sube un archivo a medio escribir.
- Nombre `financial-terminal-YYYYMMDD-HHmmss.db`; se conservan los últimos **N** (configurable) y se borran solo los archivos con ese patrón.
- Se ejecuta al iniciar si pasaron más de 24 h desde el último exitoso, y cada 24 h mientras la app corre. Cada intento queda en `backup_runs`, y la UI muestra la fecha del último backup y avisa si tiene más de 3 días.
- Después de cada backup se corre `PRAGMA integrity_check` sobre la copia, para no guardar copias corruptas sin darse cuenta.
- Restauración: pantalla o script que valida el archivo, frena el servidor, reemplaza la base y arranca. Runbook en `docs/runbooks/restore.md`.
- **[DECISIÓN] Sin cifrado en v1**: la carpeta en la nube queda protegida por la cuenta de Google/Microsoft del usuario (activar 2FA). Cifrar con contraseña es posible, pero si el usuario la olvida pierde todos los backups. Se evalúa después de v1.
- Exportación manual CSV/XLSX como segunda copia legible.

### 8.9 Testing y CI

| Nivel | Herramienta | Qué cubre |
|-------|-------------|-----------|
| Unitario | Vitest | Finance Core (sin cambios) |
| Integración | Vitest + SQLite `:memory:` + `app.request()` | Cada endpoint: validación, transacción atómica, rollback ante error, idempotencia (mismo `op_id` dos veces = un efecto; mismo `op_id` con otro payload = 409), triggers de inmutabilidad, FK activas, CASOS 2–5 de punta a punta |
| E2E | Playwright: Chromium desktop, Pixel (Chromium), iPhone (WebKit) | Login, registrar movimiento, acreditar pendiente, constituir PF, dashboard (CASO 7) |
| CI | GitHub Actions | typecheck, tests + cobertura, E2E, `npm audit`, gitleaks, Dependabot (ya existe) |

### 8.10 Etapas revisadas (12)

| Etapa | Contenido | Estado |
|-------|-----------|--------|
| 0 | Cimientos: repo, TS strict, Vitest, CI, Dependabot, ADRs (ESLint se completó en la Etapa 3) | ✅ |
| 1 | Finance Core + casos 1–5 + correcciones de la revisión | ✅ |
| 2 ✅ | Servidor y base: Hono, conexión `node:sqlite` (pragmas, bigint), migrador, esquema de 20 tablas (incluye `color_key`, `icon`, `sort_order`, `archived_at` en metas y `goal_bar_color_mode` en settings, para no migrar después), repositorios, servicio de operaciones idempotentes. Integración: invariantes, idempotencia, rollback | |
| 3 | **ESLint con reglas de capas** (pendiente de la Etapa 0). Auth y seguridad: primer arranque con contraseña/PIN, argon2id, sesiones, rate limit, guards de `Host`/`Origin`, CSP, LAN opcional, comando `reset-password` | ✅ |
| 4 ✅ | Frontend base: Vite + React + Tailwind, design system, layouts PC/celular, login. **Interfaz en español** con traducción de códigos de error (§8.14). **Configuración → Seguridad**: cambiar contraseña/PIN, tiempo de inactividad (15 min / 30 min / 2 h / 8 h), cerrar sesión. **Paleta de metas** (tokens + test automático de distancia contra los colores de estado y de contraste) y **registro de íconos** de metas. Playwright configurado. **E2E: login** | |
| 5 ✅ | Cuentas, saldo inicial, movimientos, corrección por reversión. **E2E: registrar movimiento** | |
| 6 ✅ | Dinero pendiente + préstamo otorgado (acreditar, anular). **E2E: acreditar pendiente** | |
| 7 | Plazos fijos (constituir, vencer, renovar, anular) + job de vencimientos. **E2E: constituir PF** | |
| 8 | Objetivos (módulos 01 y 02) **totalmente editables desde la UI**: crear, editar nombre, monto y fechas, reordenar, archivar y desarchivar; selector de color y de ícono; opción "usar el color de la meta en la barra" en Configuración. + cierre mensual + período anual. **E2E: crear y editar una meta** | |
| 9 | Dashboard con los 3 módulos (tarjetas con el color y el ícono de cada meta) + exportación CSV/XLSX. **E2E: dashboard (CASO 7)** | |
| 10 | Backups automáticos + restauración + aviso de backup viejo | |
| 11 | Arranque para no técnicos: lanzador de doble clic, URL de la LAN (con QR) en Configuración, **acceso directo "Restablecer contraseña de Financial Terminal"**, guía de usuario, README de portfolio | |

### 8.11 Huecos y riesgos nuevos

| # | Tema | Propuesta |
|---|------|-----------|
| 26 | **PWA en el celular**: los service workers exigen HTTPS (o `localhost`). Por `http://192.168…` el celular **no** puede instalar la app ni usarla offline | En la PC funciona (es `localhost`). En el celular, acceso directo a la pantalla de inicio (sin offline). HTTPS en LAN después de v1 |
| 27 | La app solo existe mientras la PC está prendida y la app abierta | Documentarlo; opción de iniciar con el sistema en la Etapa 11 |
| 28 | Sistema operativo de la PC del usuario | Hay que saberlo en la Etapa 11 (lanzador `.cmd` o acceso directo en Windows, `.command` en macOS). Opción a evaluar: ejecutable único (Node SEA), viable porque no hay dependencias nativas |
| 29 | Firewall de Windows | La primera vez que se active el acceso por LAN, Windows pide permiso; se explica en la guía |
| 30 | Zona horaria | Viene de `app_settings`, no del reloj del proceso, para que el cierre mensual no dependa de la configuración del SO |
| 31 | Requisitos del spec que se caen | Multiusuario, offline, PWA en celular, TOTP/WebAuthn, deploy en la nube. Quedan registrados aquí como fuera de alcance |
| 32 | Contraseña olvidada | Sin email no hay recuperación. Comando local `reset-password` (requiere acceso a la PC, que es la barrera real) documentado en la guía |

### 8.12 Metas editables con color e ícono (2026-11-12) — ver [ADR 0016](adr/0016-goal-identity-colors-vs-status-colors.md)

**Edición** (patrimoniales y secundarias):

| Acción | Regla |
|--------|-------|
| Crear | Nombre, monto, módulo, recurrencia (secundarias), fechas, color e ícono opcionales. Una meta temporal nace con su único período; una mensual, con el período del mes en curso |
| Editar nombre, color o ícono | Libre: no afecta números ni historia |
| Editar monto | Afecta a la meta y a su período **abierto**. Los períodos cerrados conservan su `target_minor` congelado: la historia no se reescribe |
| Editar fechas | Solo si ningún aporte del período queda fuera del nuevo rango; si no, se rechaza con un mensaje que lo explica |
| Reordenar | `POST /goals/reorder` con la lista completa de ids del módulo, idempotente. En v1, botones subir/bajar en PC y celular. **Arrastrar en PC queda para después de v1** (decisión del 2026-11-15); en celular siguen los botones, porque arrastrar en pantallas táctiles es poco accesible |
| Archivar / desarchivar | `archived_at` con fecha. Una meta archivada desaparece del dashboard, deja de generar períodos mensuales y conserva todo su historial. No hay borrado |

**Color e ícono:**
- Se guardan **claves** (`color_key`, `icon`), nunca hex ni SVG. Cambiar un hex de la paleta no requiere migrar datos, y una clave desconocida cae en el color neutro sin romper la UI.
- El color de la meta se aplica al **ícono, al borde de la tarjeta y a la leyenda**. La barra de progreso mantiene los colores de estado del spec (§4: rojo, amarillo, verde, cian) y los violetas de pendientes.
- Opción en Configuración, **desactivada por defecto**: "usar el color de la meta en la barra". Con la opción activa, el porcentaje y el estado se muestran siempre en texto ("48,7 % · En curso", "120 % · Superada"), así que no se pierde información. Los segmentos violetas de pendientes **no cambian**: representan composición, no estado.
- Íconos: set curado de Lucide (`target`, `piggy-bank`, `house`, `car`, `plane`, `graduation-cap`, `heart`, `gift`, `briefcase`, `landmark`, `wallet`, `shield`, `trending-up`, `baby`, `laptop`, `umbrella`). Un test verifica que cada clave exista en `lucide-react`.

### 8.13 Empaquetado para Windows (Etapa 11) — investigado 2026-11-12

La PC del usuario es **Windows**. Objetivo: un `.exe` que se ejecute sin instalar Node.

**Herramienta: Node SEA (Single Executable Application)**, la función oficial de Node (estado: *Stability 1.1, active development*).

- Desde Node 25.5 se genera en un paso con `node --build-sea sea-config.json`.
- Admite `mainFormat: "module"` y un campo `assets` para embeber archivos, que se leen con `node:sea`.
- Windows está entre las plataformas que Node prueba en su CI.
- Es viable **porque el proyecto no tiene dependencias nativas** (ADR 0010): `node:sqlite` y `node:crypto` vienen dentro del binario de Node.

**Pipeline:**
1. `esbuild` empaqueta el servidor en un solo archivo JS. Vite compila el frontend a `dist/web`.
2. `sea-config.json`: `main` = el bundle del servidor; `assets` = los archivos de `dist/web`, que el servidor sirve desde `node:sea` y no desde el disco; `useCodeCache: true` para arrancar más rápido.
3. Build en un runner **`windows-latest`** de GitHub Actions: el code cache solo funciona en la misma plataforma, y ahí mismo se puede probar el `.exe`. El artefacto es `FinancialTerminal.exe` más una guía de usuario en PDF o HTML.

**Experiencia del usuario no técnico:**

| Tema | Diseño |
|------|--------|
| **Datos** | `%APPDATA%\FinancialTerminal\` (base, configuración, logs), nunca junto al `.exe`. Reemplazar el `.exe` por una versión nueva no toca los datos. Las migraciones se aplican solas al arrancar |
| **Arranque** | Doble clic → arranca el servidor en `127.0.0.1:4280` y abre el navegador predeterminado. Si ya está corriendo (puerto ocupado por la misma app), solo abre el navegador: nunca dos instancias sobre la misma base |
| **Ventana de consola** | Un ejecutable SEA es una app de consola: se ve una ventana negra. Se le muestra un mensaje claro ("Financial Terminal está corriendo. No cierres esta ventana.") y se ofrece arrancar minimizado. Ocultarla del todo (subsistema GUI) dejaría la app sin forma visible de cerrarla; se decide en la etapa |
| **SmartScreen** | El `.exe` no está firmado (un certificado de firma de código es pago). Windows muestra "Windows protegió su PC". La guía explica, con capturas: **"Más información" → "Ejecutar de todas formas"**, solo la primera vez. Alternativa: clic derecho → Propiedades → "Desbloquear". Algunos antivirus pueden marcar un ejecutable sin firmar: se documenta cómo verificar el SHA-256 publicado junto a cada versión |
| **Firewall** | Solo cuando el usuario activa el acceso desde el celular, la app escucha en la IP de la LAN y Windows Defender pregunta. La guía indica marcar **solo "Redes privadas"**, nunca "públicas". La red WiFi de la casa tiene que estar configurada como **privada** en Windows; la pantalla de Configuración lo recuerda junto a la URL y el QR |
| **Iniciar con Windows** | Opción en Configuración, desactivada por defecto. Escribe o borra el valor `FinancialTerminal` en `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` con `reg.exe` (no requiere permisos de administrador). Al arrancar así, no abre el navegador |
| **Actualizar** | Reemplazar el `.exe`. La base se migra sola, y antes de migrar se hace un backup automático |
| **Desinstalar** | Borrar el `.exe`. La guía explica dónde están los datos, por si se quieren borrar también |

**Riesgos:** SEA sigue en "active development" y puede cambiar entre versiones de Node; se fija la versión de Node usada para el build. Si SEA fallara en la práctica, la alternativa es distribuir `node.exe` portable más el bundle y un lanzador `.cmd` en un `.zip`, sin instalador.

**Implementación (Etapa 12, 2026-11-20).** `npm run build:windows` genera `dist/windows/FinancialTerminal-<fecha>.zip` con `FinancialTerminal.exe`, `Restablecer clave.cmd` (pide escribir SI), `LEEME.txt` y `SHA256.txt`. Cambios respecto del plan:
- **Se compila desde cualquier SO, sin runner de Windows.** El campo `executable` de la config de SEA apunta al `node.exe` oficial de Windows, así que la Mac genera el `.exe`. Code cache y snapshot quedan apagados porque solo sirven en la plataforma que compila. Si el arranque resulta lento en la PC del usuario, el CI en `windows-latest` sigue siendo la opción.
- **El build usa el Node oficial de la máquina, no el instalado.** El Node de Homebrew viene sin soporte SEA ("Single executable application is disabled"). Los dos binarios oficiales se descargan de nodejs.org, se verifican contra `SHASUMS256.txt` y quedan cacheados en `dist/node-cache` (`scripts/lib/node-dist.mjs`).
- **Cómo se prueba sin Windows.** `npm run build:windows -- --host` arma el mismo ejecutable para la máquina local, y `FT_E2E_EXECUTABLE=<ruta> npx playwright test` corre toda la suite E2E contra él. El frontend sale de los assets embebidos (`embeddedWebAssets`, claves `web/<ruta>`), no del disco.
- **Comportamiento de app (solo dentro del ejecutable, `src/server/launcher.ts`):** abre el navegador con `rundll32 url.dll,FileProtocolHandler`, sin shell. Con `--no-browser` no lo abre. Un segundo doble clic reconoce la instancia abierta por `GET /api/health` (`app: "financial-terminal"`) y solo abre el navegador. Ante un error, la ventana espera Enter con un mensaje en español.
- **Pendiente para después de la prueba:** la opción "Iniciar con Windows" (tiene que usar `--no-browser`), el ícono del `.exe` y el QR en Configuración. El zip con `node.exe` (`npm run build:windows-trial`) queda como alternativa si el `.exe` falla.

### 8.14 Idioma, inactividad configurable y restablecer contraseña (2026-11-12)

**Interfaz en español** (Etapa 4 en adelante):
- Todo texto que ve el usuario está en español: pantallas, botones, validaciones y **mensajes de error**.
- El servidor responde con **códigos estables** (`INVALID_CREDENTIALS`, `LOCKED`, `INSUFFICIENT_FUNDS`, …) y un mensaje técnico en inglés que el usuario nunca ve.
- El frontend traduce cada código con un diccionario tipado (`src/web/i18n/errors.ts`). Un test recorre todos los códigos conocidos (los del Finance Core más los del servidor) y falla si alguno no tiene traducción. Un código desconocido muestra un mensaje genérico ("Ocurrió un error inesperado. Probá de nuevo.") y se registra en la consola.
- Los datos que el usuario carga (nombres de cuentas, metas) se muestran tal cual. Los nombres de las cuentas del sistema se traducen por su rol, no por el nombre guardado en la base.
- Formato argentino: `Intl.NumberFormat('es-AR')` y `Intl.DateTimeFormat('es-AR')` sobre los importes que vienen como string, sin pasar por `number` para importes grandes.

**Tiempo de inactividad configurable** (Etapa 4, Configuración → Seguridad):
- Opciones: **15 min, 30 min (por defecto), 2 h, 8 h**. Endpoint `PUT /api/settings/session-idle` con `{ minutes: 15 | 30 | 120 | 480 }`. Cualquier otro valor se rechaza.
- Se aplica a todas las sesiones a partir de la siguiente request. El vencimiento absoluto de 30 días no cambia.

**Restablecer contraseña con doble clic** (Etapa 11):
- Junto al `.exe` se distribuye `Restablecer contraseña de Financial Terminal.cmd`, que ejecuta `FinancialTerminal.exe reset-password`.
- Pide confirmación antes de actuar ("Escribí SI para continuar") y deja la ventana abierta con el resultado.
- Solo borra la contraseña y las sesiones; los datos financieros no se tocan. La nueva contraseña solo se puede crear desde la misma PC (la creación inicial está restringida a loopback).
- La guía de usuario lo explica con capturas, y aclara que cualquiera con acceso a la PC puede usarlo: la protección real es la cuenta de Windows del usuario.

**Paleta final de metas (Etapa 4, 2026-11-13).** De los 6 candidatos del ADR 0016, solo `azure` pasó el test, y los otros dos colores que lo pasan son también azules. Los colores reservados del spec (rojo, amarillo, verde, cian y dos violetas) cubren casi toda la rueda de color. Por eso la paleta se eligió con una búsqueda sobre el espacio HSL, con tres condiciones: ΔE2000 ≥ 22 contra cada color reservado, ΔE2000 ≥ 23 entre los colores de la paleta y contraste ≥ 3,5:1 sobre los paneles. El resultado son 7 colores: `ocean` #207AB6, `sage` #508670, `olive` #87A630, `bronze` #867450, `sand` #CDB7AC, `orange` #EC8713 y `magenta` #C61089. `colors.test.ts` hace cumplir las reglas ante cualquier cambio. La implementación del ΔE2000 está validada contra los pares de referencia de Sharma et al. (2005).

### 8.15 Tablas en PC, listas en celular (2026-11-13)

Criterio para todo listado con muchas filas (Movimientos desde la Etapa 5; **Inversiones en la Etapa 7**):
- **PC y tablet horizontal (≥ 768 px):** tabla con las columnas del spec y **ordenamiento hecho en el servidor**. Ordenar solo la página cargada daría un orden falso apenas haya más de 50 filas. Las columnas de la tabla se ordenan con botones en los encabezados, con `aria-sort`.
- **Celular:** lista de tarjetas agrupada por fecha, de la más nueva a la más vieja.
- **Se renderiza una sola de las dos versiones**, con el hook `useMediaQuery`. No se ocultan copias con CSS: así no hay DOM duplicado ni contenido oculto para tecnologías asistivas.

### 8.16 Etapas reordenadas tras la entrevista al usuario (2026-11-15)

Ver `docs/user-requirements.md`. El usuario no usa inversiones y necesita pesos y dólares y el simulador, así que las etapas que quedan pasan a ser:

| Etapa | Contenido | Estado |
|-------|-----------|--------|
| 7 | Pesos y dólares (ADR 0017): cuentas en USD, cotización oficial y MEP diaria (dolarapi.com) con carga manual y aviso de desactualización, compra/venta de dólares, patrimonio convertido que muestra la cotización usada | ✅ |
| 8 | Objetivos: tres tipos, con o sin fecha, editables, color e ícono, cierre mensual; período anual (Módulo 03, ver §8.17) | ✅ |
| 9 | Inicio con los 3 módulos, filtros y acciones rápidas, exportación CSV/XLSX (ver §8.18) | ✅ |
| 10 | Simulador: interés compuesto, reinversión, aportes, tiempo hasta la meta, escenarios (ver §8.19) | ✅ |
| 11 | Backups automáticos a Drive/OneDrive | ✅ (adelantado el 2026-11-16, antes de la carga de datos reales) |
| 12 | `.exe` para Windows (ver §8.13) | 🧪 en prueba en el Windows del usuario desde el 2026-11-20 |
| Postergado | UI de plazos fijos (el motor ya existe), otras inversiones, ajuste por inflación | |

El 2026-11-16 el usuario volvió al orden original: primero el Inicio y después el simulador (que sigue dentro de v1).

**Mantenimiento pendiente (con fecha):**

| Desde | Tarea | Por qué |
|-------|-------|---------|
| 2026-11-26 | Actualizar `hono` a ≥ 4.13.18 y `@hono/node-server` a ≥ 2.1.8, correr la suite completa y `npm audit` | Advisories moderados (GHSA-h7mg-cq63-vhpq y otros). Los arreglos salieron el 11 y 12/11 y la regla del proyecto pide versiones con al menos dos semanas. Mientras tanto, `session-bypass.test.ts` prueba que la sesión no se saltea (ver §8.18) |

**Postergado a después de v1:** reordenar metas arrastrando en PC (§8.12).

### 8.17 Período anual: Módulo 03 (2026-11-15)

- **Base de comparación:** siempre el capital inicial del año, nunca el mes anterior. En pantalla se aclara que es crecimiento nominal, no ajustado por inflación, y que incluye aportes, ahorros e intereses (no es rentabilidad de inversiones).
- **Objetivo:** el usuario escribe un porcentaje ("50"); se guarda como fracción (`target_growth = '0.5'`). El patrimonio objetivo es `round(capital × (1 + fracción))`, calculado en el core.
- **Snapshots mensuales:** al leer, se registra el cierre de cada mes terminado desde enero del primer período, con los movimientos con fecha hasta fin de mes y la cotización vigente ese día (queda guardada en `fx_rates_used`). Ningún snapshot se reescribe solo: un movimiento con fecha anterior cargado después no lo cambia.
- **Recalcular meses cerrados (2026-11-16):** el usuario empieza a mitad de año y carga movimientos con fechas pasadas. `GET /annual-periods` devuelve `staleFrom`, el primer mes cerrado cuyo snapshot ya no coincide con el libro mayor, y la app muestra un aviso en todas las pantallas. `POST /annual-periods/snapshots/recalculate` (con `Idempotency-Key` y confirmación en la UI) rehace los snapshots desde el mes elegido. Cada mes conserva la cotización con la que se valuó (`fx_rates_used`), aunque después se cargue otra para ese día; solo un mes que no tenía cotización la busca a su fin de mes. Los cierres anuales tomados después del 31/12 siguen al snapshot de diciembre; los cerrados a mano durante el año no cambian. Cada recálculo con cambios queda en `audit_log` (entity `monthly_snapshots`, antes y después por mes).
- **Cierre:** un año pasado se cierra solo con su patrimonio al 31/12; también se puede cerrar a mano con el patrimonio de hoy. Un período cerrado no se edita.
- **Nuevo período:** solo para el año en curso o uno pasado. Se sugiere como capital inicial el cierre del año anterior o, si no existe, el patrimonio de hoy; el usuario puede cambiarlo. Los períodos anteriores se conservan.
- **API:** `GET/POST /annual-periods`, `PATCH /annual-periods/:year`, `POST /annual-periods/:year/close`, `POST /annual-periods/snapshots/recalculate`.

### 8.18 Inicio: filtros, acciones rápidas y módulos personalizables (Etapa 9, 2026-11-16)

Pedido del usuario (ver `docs/user-requirements.md`, pregunta 2). El Inicio tiene el bloque **Patrimonio Global** fijo arriba y debajo los **tres módulos del spec** (01 metas patrimoniales, 02 metas secundarias, 03 evolución anual).

**Filtros.** Viven en la URL del Inicio (`?moneda=USD&periodo=mes&cuenta=…`), así funcionan atrás, favoritos y recarga. No se guardan.

| Filtro | Qué cambia | Qué no cambia |
|--------|------------|---------------|
| **Moneda** (ARS / USD) | Todos los importes del Inicio. Para ver en dólares se usa la inversa de la cotización elegida (compra, ADR 0017), y se muestra cuál y de qué fecha. Las cuentas en dólares no se convierten ida y vuelta: el patrimonio se calcula directamente en la moneda pedida. | Los porcentajes (se calculan en pesos, la moneda de las metas). |
| **Período** (este mes, mes anterior, este año, personalizado) | El resumen del período dentro del bloque Patrimonio Global: ingresos, gastos y resultado. | El patrimonio, que es siempre el de hoy, y las metas, que tienen su propio período. |
| **Cuenta** (todas o una) | El bloque Patrimonio Global (saldo de esa cuenta) y el resumen del período (movimientos que la tocan). | Los módulos 01–03: las metas se miden contra el patrimonio total. La pantalla lo aclara cuando hay una cuenta elegida. |

**EUR:** la app no tiene cotización del euro (dolarapi.com se usa solo para el dólar, y `exchange_rates` guarda USD/ARS). El selector la muestra deshabilitada con el motivo. Sumar el euro requiere una migración y una fuente de cotización; queda como mejora.

**Resumen del período.** Ingresos = líneas de cuentas de ingreso; gastos = líneas de cuentas de gasto, con fecha dentro del período. Las reversiones se netean solas. La compra/venta de dólares y los saldos iniciales no cuentan, porque pasan por cuentas de patrimonio neto. Los importes en otra moneda se convierten con la cotización de hoy, y la pantalla lo dice.

**Acciones rápidas.** Nuevo movimiento, aportar a una meta y acreditar un pendiente, en diálogos que reutilizan los formularios existentes. En el celular, "Nuevo movimiento" es además un botón flotante (hallazgo 21).

**Módulos personalizables.** `app_settings.home_modules` (migración 004) guarda el orden y la visibilidad: `[{"key":"patrimonial","visible":true}, …]`. Por defecto, los tres visibles en el orden del spec. Se editan desde Configuración (mostrar/ocultar y subir/bajar). El bloque Patrimonio Global no se puede ocultar.

**API.** `GET /dashboard?currency=&from=&to=&accountId=` devuelve todo ya calculado y convertido; `PUT /settings/home-modules`.

**Exportación** CSV/XLSX de movimientos y saldos, generada en el navegador desde Reportes. El CSV usa punto y coma, coma decimal y BOM (lo que espera Excel en español) y neutraliza celdas que una planilla ejecutaría como fórmula. El XLSX usa `write-excel-file` 4.1.1 (MIT, solo escritura, una dependencia), cargada recién al exportar; se descartó `xlsx` del registro de npm (advisories conocidos en 0.18.5) y `exceljs` (pensada para Node, muchas dependencias). PDF queda para después de v1.

**Seguridad (2026-11-16):** `npm audit` reporta advisories moderados en `hono` ≤ 4.13.15 y `@hono/node-server` ≤ 2.1.5. Los arreglos (4.13.18 y 2.1.8) tienen menos de dos semanas: se actualizan después del 2026-11-26. El único que podía afectarnos (GHSA-h7mg-cq63-vhpq, middleware comodín salteado) queda cubierto por `session-bypass.test.ts`, que prueba que la sesión no se saltea; el resto toca funciones que no usamos.

### 8.19 Simulador (Etapa 10, 2026-11-16)

Spec §10. Proyección **sin garantía**, nominal por defecto. Inflación y devaluación son **estimaciones opcionales** que carga el usuario (pedido del 2026-11-16; en la entrevista el usuario final dijo que la inflación no le interesaba, por eso empieza vacía y la vista por defecto es nominal).

**Motor (`src/core/projections/projection.ts`, puro).**
- Calendario en días; **un mes = 30 días**, como un plazo fijo a 30 días. Horizonte de 1 a 600 meses.
- Cada plazo (`termDays`) paga interés simple sobre lo invertido al empezar, con la misma regla que los plazos fijos del core (`calculateSimpleInterest`: capital × TNA × días / 365, redondeado una vez por plazo, half up). Así se modelan las **renovaciones sucesivas**.
- **Reinversión:** el interés se suma a lo invertido; sin reinversión se acumula aparte y no genera interés.
- **Aportes mensuales y extraordinarios:** entran al calendario el día de su mes. Lo aportado a mitad de un plazo espera a la renovación siguiente, como con un plazo fijo real. Un aporte del mismo día de una renovación entra en el plazo nuevo.
- **Resultado:** un punto por mes (capital inicial, aportes, intereses y patrimonio proyectado) y, para cada meta, el primer mes en que se alcanza (o `null` dentro del horizonte).

**Escenarios.** Conservador, optimista y personalizado. Cada uno con su TNA, plazo, reinversión y aportes, siempre visibles. En PC lado a lado; en celular, en pestañas. El simulador corre en el navegador, con el mismo core (sin pedidos al servidor por cada cambio). No se inventan tasas de mercado: el usuario carga las TNA.

**Metas.** Por defecto, las metas patrimoniales del usuario; si no tiene, las del spec ($50M, $60M, $80M, $100M). La lista se puede editar en la pantalla. Capital inicial por defecto: el patrimonio de hoy.

**Vistas (`src/core/projections/views.ts`).** La pantalla dice siempre en palabras qué importes muestra.
- **Nominal:** pesos de cada mes, sin descontar nada.
- **Pesos de hoy:** cada mes se divide por la inflación estimada acumulada. La tasa puede ser mensual o anual; la anual se pasa a su equivalente mensual compuesto, (1 + a)^(1/12) − 1.
- **Dólares:** cada mes se divide por la cotización de hoy (la elegida, a precio de compra) aumentada por la devaluación estimada acumulada. Sin cotización cargada, la opción aparece deshabilitada y dice por qué.
- El capital y los intereses se convierten por separado y el total es su suma, así lo que se ve siempre cierra. Las metas se leen como montos de dinero de hoy: en "pesos de hoy", "50 M" son 50 M con el poder de compra actual.

**Pantalla.** Arriba, el aviso "Es una proyección, no una garantía". Cada escenario muestra su TNA, plazo, reinversión, aportes y la inflación o devaluación usadas. Los datos del simulador se guardan solo en ese navegador: son un borrador personal, no registros financieros.
