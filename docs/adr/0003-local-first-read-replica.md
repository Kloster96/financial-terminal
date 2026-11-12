# 0003. Réplica local de lectura; outbox después de v1

- Estado: Reemplazado por [0012](0012-online-client-against-local-server.md)
- Fecha: 2026-11-11

## Contexto

El spec pide consultar y registrar sin conexión. El registro offline exige outbox, idempotencia, resolución de rechazos y un estado optimista. Para la v1, lo prioritario es que el usuario empiece a cargar datos reales.

## Decisión

- Las lecturas de la UI salen de una réplica en IndexedDB (Dexie), que se refresca después de cada escritura confirmada y al recuperar el foco o la conexión.
- En v1, sin conexión las escrituras se deshabilitan.
- La UI escribe a través del puerto `OperationGateway`. En v1 su adapter llama directo a la RPC; después de v1 se reemplaza por uno que encola en Dexie.
- TanStack Query se usa para mutaciones y datos que viven solo en el servidor, no como segunda caché de lectura.

## Consecuencias

- La v1 funciona offline para consultar y la arquitectura no cambia cuando llegue la escritura offline.
- Hay que borrar la réplica al cerrar sesión.
- Safari puede desalojar IndexedDB en sitios no instalados: se pide `navigator.storage.persist()` y se recomienda instalar la PWA.
