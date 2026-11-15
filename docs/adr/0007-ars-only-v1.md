# 0007. v1 monomoneda (ARS)

- Estado: Reemplazado por [0017](0017-ars-usd-with-daily-rates.md)
- Fecha: 2026-11-11

## Contexto

Sumar activos en distintas monedas exige cotizaciones fechadas, elegir un tipo de cambio (oficial, MEP, CCL, blue) y definir qué pasa si falta una cotización. Las cotizaciones y las "otras inversiones" quedaron fuera de la v1.

## Decisión

- En v1 todas las cuentas son ARS.
- El Finance Core lanza `MULTI_CURRENCY_NOT_SUPPORTED` si una cuenta de activo con saldo está en otra moneda, en lugar de sumarla mal.
- El modelo de datos ya contempla `currency` en cada importe, así que habilitar multimoneda no requiere migrar datos.

## Consecuencias

- Los activos en dólares del usuario quedan fuera del patrimonio hasta la versión con cotizaciones.
- No hay forma de que se muestre un total incorrecto por mezclar monedas.
