# 0004. Dinero en BIGINT unidades menores, cantidades en NUMERIC

- Estado: Reemplazado por [0014](0014-money-storage-in-sqlite.md)
- Fecha: 2026-11-11

## Contexto

El spec prohíbe el punto flotante en cálculos monetarios y pide importes en centavos (BIGINT). Pero las cuotapartes y las criptomonedas tienen cantidades fraccionarias que no entran en "centavos" (BTC usa 8 decimales, ETH 18).

## Decisión

- Importes fiat: `BIGINT` en unidades menores + código de moneda. En TypeScript, `bigint` (`Money`).
- Cantidades de activos: `NUMERIC(38,18)` en una columna aparte (`quantity_delta`), separada del valor fiat.
- Tasas y precios: `NUMERIC`, y `decimal.js` (constructor aislado, 50 dígitos) en el cliente.
- `fromMajor` nunca redondea: más decimales de los permitidos es un error de entrada.
- El redondeo es explícito y por operación (`half_up`, `half_even`, `truncate`). `half_up` equivale a `round()` de PostgreSQL.

## Consecuencias

- Las sumas son exactas y los totales no se desvían por centavos.
- La UI formatea desde `bigint` y nunca convierte importes a `number`.
