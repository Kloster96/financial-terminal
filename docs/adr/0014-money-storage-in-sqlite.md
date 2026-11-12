# 0014. Almacenamiento de dinero y decimales en SQLite

- Estado: Aceptado
- Fecha: 2026-11-12
- Reemplaza a: [0004](0004-money-representation.md) (mantiene sus principios y cambia el almacenamiento)

## Contexto

El ADR 0004 definía `BIGINT` para importes y `NUMERIC(38,18)` para cantidades en PostgreSQL. SQLite no tiene esos tipos: una columna `NUMERIC` convierte `'0.35'` a punto flotante, justo lo que el proyecto prohíbe. Además, `node:sqlite` devuelve los enteros como `number` de JavaScript salvo que se pida otra cosa.

## Decisión

- Tablas `STRICT`, para que SQLite no convierta tipos en silencio.
- Importes: `INTEGER` (64 bits con signo) en unidades menores + columna `currency`.
- Tasas (TNA, crecimiento objetivo), precios y cantidades fraccionarias: `TEXT` con el decimal exacto. Se parsean y validan con decimal.js en el Finance Core.
- Lectura con `setReadBigInts(true)`: los importes llegan como `bigint` y se convierten a `Money` sin pasar por `number`.
- En la API JSON, los importes viajan como string decimal (`"287671.23"`), porque JSON no tiene `bigint`.
- Se mantienen del ADR 0004: nunca punto flotante, `fromMajor` sin redondeo implícito y redondeo explícito por operación.

## Consecuencias

- Las consultas SQL no pueden hacer aritmética con las tasas (son texto). Es aceptable: todo cálculo financiero vive en el Finance Core.
- `SUM(amount_minor)` sigue siendo exacto, porque es aritmética entera de 64 bits.
