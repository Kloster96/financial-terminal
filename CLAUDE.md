# Financial Terminal

Aplicación local y monousuario de gestión patrimonial: servidor Node (Hono + `node:sqlite`) en la PC del usuario, frontend React + Vite + Tailwind, acceso opcional desde el celular por la LAN.

## Fuentes de verdad (orden de precedencia)

1. **ADRs vigentes** en `docs/adr/` (ver el índice en `docs/adr/README.md`).
2. **`docs/ARCHITECTURE_PROPOSAL.md` §8**: arquitectura local, esquema, API, etapas.
3. **`FINANCIAL_TERMINAL_WEB_SPEC.md`**: solo reglas de negocio, identidad visual y casos de aceptación. Sus secciones técnicas quedaron reemplazadas.

**Ante una contradicción, mandan los ADRs y el §8.** Las secciones 1–7 de `ARCHITECTURE_PROPOSAL.md` son históricas (diseño en la nube con Supabase) y valen solo en lo que §8 no contradiga.

## Reglas del proyecto

- `src/core` es TypeScript puro: sin React, sin acceso a la base, sin I/O. Todo cálculo financiero vive ahí.
- Nunca punto flotante para dinero: `bigint` en unidades menores; decimales como string (decimal.js).
- Toda escritura pasa por un servicio del servidor dentro de una transacción SQLite, con `Idempotency-Key`.
- Historial inmutable: las correcciones son reversiones, nunca `UPDATE`/`DELETE` de movimientos.
- Strict TDD: test que falla → implementación → verde → commit por unidad de trabajo.
- Conventional commits.

## Comandos

```bash
npm test               # Vitest
npm run test:coverage  # umbral 95 %
npm run typecheck
npm run lint           # ESLint con reglas de capas
npm run dev:server     # servidor local (datos en la carpeta del SO; FT_DATA_DIR/FT_PORT para sobreescribir)
npm run dev:web        # frontend con recarga en caliente (proxy /api → dev:server)
npm run test:e2e       # build del frontend + Playwright en desktop, Android e iPhone
npm run reset-password # borra la contraseña (los datos financieros no se tocan)
```

Al editar archivos, usar Edit para reemplazos de varias líneas: `sd -F` con saltos de línea en el patrón falla en silencio.
