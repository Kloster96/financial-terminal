# 0001. Libro mayor de doble entrada

- Estado: Aceptado
- Fecha: 2026-11-11

## Contexto

El spec exige que una transferencia entre cuentas propias, la compra de una inversión y la acreditación de un pendiente no cambien el patrimonio, que ningún activo se cuente dos veces y que los saldos se deriven de los movimientos. Con un modelo de "saldo por cuenta + lista de movimientos", cada una de esas reglas depende de que cada operación esté bien programada.

## Decisión

Cada movimiento es una transacción con dos o más líneas cuya suma por moneda es cero. Todo lo que guarda valor es una cuenta: efectivo (`cash`), cada inversión (`investment`) y los pendientes (`receivable`). Las contrapartidas son cuentas nominales (`income`, `expense`, `equity`). Patrimonio = suma de las cuentas de activo.

El invariante se valida en el Finance Core (`createTransaction`) y en la base (constraint trigger diferido).

## Consecuencias

- Transferir, comprar o acreditar no puede alterar el patrimonio: las líneas se compensan por construcción.
- Los saldos se recalculan siempre desde las líneas, y se puede reconstruir el patrimonio a cualquier fecha.
- Las correcciones son reversiones exactas más una transacción nueva. Nunca se edita historia.
- Costo: cada operación requiere conocer su cuenta de contrapartida, y los reportes se apoyan en vistas.
