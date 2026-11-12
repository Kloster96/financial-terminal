# 0002. Escrituras solo vía RPC idempotentes

- Estado: Reemplazado por [0011](0011-sqlite-transactions-with-idempotency-keys.md)
- Fecha: 2026-11-11

## Contexto

Acreditar un pendiente, renovar un plazo fijo o cerrar un mes modifican varias filas. Si el cliente encadena escrituras independientes, un corte de red deja datos a medias. Además, la futura cola offline reenvía operaciones, y un reenvío no puede duplicar movimientos (CASO 6).

## Decisión

- Las tablas del mayor y del historial no tienen políticas de INSERT/UPDATE/DELETE: solo se escriben mediante funciones PostgreSQL `SECURITY DEFINER` con `search_path = ''` que validan `auth.uid()`.
- Cada RPC recibe un `p_op_id` UUID generado en el cliente y lo registra en `sync_operations`. Si el `op_id` ya existe, devuelve el resultado guardado sin volver a aplicar la operación.
- Las tablas del mayor llevan triggers que impiden UPDATE/DELETE.

## Consecuencias

- Atomicidad garantizada: cada operación es una transacción de base de datos.
- Reintentar es seguro desde el día uno, aunque la outbox llegue después de v1.
- La lógica de posteo existe en TypeScript (estado optimista) y en PL/pgSQL (autoridad). La paridad se asegura corriendo los mismos fixtures en Vitest y contra Supabase local.
