# 0005. Interés de plazo fijo reconocido al vencimiento

- Estado: Aceptado
- Fecha: 2026-11-11

## Contexto

El patrimonio suma "valor de inversiones" e "intereses pendientes". El interés estimado de un plazo fijo vigente podría caer en cualquiera de los dos, y contarlo en ambos viola "nunca duplicar activos".

## Decisión

- Mientras el plazo fijo está activo, su cuenta vale el capital. El interés estimado se muestra en la tarjeta, pero no suma al patrimonio.
- Al vencer, el interés entra al patrimonio de una de dos formas: acreditado en efectivo, o como interés pendiente si el banco todavía no lo pagó.
- El interés real puede diferir del estimado (redondeo del banco), y el vencimiento acepta el monto efectivamente pagado.
- La renovación cierra el plazo anterior y abre uno nuevo vinculado (`renewedFromId`), en una sola transacción.

## Consecuencias

- Es la regla conservadora: el patrimonio nunca muestra dinero que todavía no se ganó.
- El crecimiento del patrimonio refleja el interés en saltos al vencimiento, no día a día.
