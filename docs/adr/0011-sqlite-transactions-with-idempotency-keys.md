# 0011. Operaciones compuestas como transacciones SQLite idempotentes

- Estado: Aceptado
- Fecha: 2026-11-12
- Reemplaza a: [0002](0002-writes-through-idempotent-rpc.md)

## Contexto

Acreditar un pendiente, renovar un plazo fijo o cerrar un mes modifican varias filas, y deben aplicarse completas o no aplicarse. Desde el celular, un doble toque o un reintento por mala señal pueden enviar la misma operación dos veces. SQLite no tiene funciones almacenadas ni triggers diferidos.

## Decisión

- Cada operación de escritura es un servicio del servidor que ejecuta el Finance Core y los repositorios dentro de **una** transacción `BEGIN IMMEDIATE`.
- El cliente envía un UUID en el header `Idempotency-Key` (`op_id`). La tabla `operations` guarda el `op_id`, un hash del payload y la respuesta:
  - mismo `op_id` y mismo payload: se devuelve la respuesta guardada sin volver a aplicar nada;
  - mismo `op_id` con otro payload: 409.
- El balanceo por moneda se valida en el Finance Core y se vuelve a verificar con un `SUM … GROUP BY currency` antes del `COMMIT`.
- La inmutabilidad del historial y la regla "moneda de la línea = moneda de la cuenta" se imponen con triggers `BEFORE` y `RAISE(ABORT)`.

## Consecuencias

- La lógica de posteo existe en un solo lugar (TypeScript): desaparece la doble implementación TS/PL-pgSQL que exigía el ADR 0002.
- Las garantías dependen de que todas las escrituras pasen por el servidor. Es aceptable: la base solo es accesible desde ese proceso.
