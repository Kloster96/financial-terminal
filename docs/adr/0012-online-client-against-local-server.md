# 0012. Cliente siempre conectado al servidor local, sin réplica offline

- Estado: Aceptado
- Fecha: 2026-11-12
- Reemplaza a: [0003](0003-local-first-read-replica.md)

## Contexto

El ADR 0003 preveía una réplica en IndexedDB y una outbox para trabajar sin conexión contra la nube. Ahora el servidor corre en la misma PC (o en la misma WiFi para el celular): "sin conexión" significa que la PC está apagada, y en ese caso tampoco hay nada con qué sincronizar.

## Decisión

- El frontend lee y escribe siempre contra la API local. TanStack Query maneja caché, reintentos y estados de carga.
- No hay réplica en IndexedDB ni outbox. No se guardan datos financieros en el navegador.
- Los saldos y totales los calcula el servidor con el Finance Core. El frontend los muestra, no los recalcula.
- Si el servidor no responde, la UI lo indica y deshabilita las acciones.

## Consecuencias

- Una sola fuente de verdad y mucho menos código.
- Cerrar sesión no deja datos en el dispositivo.
- El celular no funciona fuera de la casa. Es el comportamiento esperado para una app local.
