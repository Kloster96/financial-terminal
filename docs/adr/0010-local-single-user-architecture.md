# 0010. Arquitectura local monousuario: Node + SQLite en la PC del usuario

- Estado: Aceptado
- Fecha: 2026-11-12
- Reemplaza a: [0008](0008-isolated-demo-environment.md), [0009](0009-free-tier-infrastructure.md)

## Contexto

El proyecto pasó a ser personal: un solo usuario, que lo usa sobre todo en su PC y a veces desde el celular por la WiFi de la casa. Una arquitectura en la nube (Supabase, RLS, deploy, demo pública, anti-pausa) agrega costo operativo y superficie de ataque sin aportar nada a ese caso.

## Decisión

- Un único proceso Node (≥ 26 LTS) corre en la PC del usuario y sirve la API (Hono) y el frontend compilado en el mismo origen.
- Persistencia en un archivo SQLite mediante `node:sqlite`, incluido en Node (release candidate desde v25.7). No se usa better-sqlite3.
- Sin dependencias nativas: hash con `node:crypto` y base de datos con `node:sqlite`.
- Los datos viven en la carpeta de datos del usuario del sistema operativo, separados de la carpeta de la app.
- Se eliminan Supabase, RLS, pg_cron, modo demo, deploy en Vercel, TOTP y sincronización offline.

## Consecuencias

- Costo cero e infraestructura cero: no hay nada que pausar, actualizar ni pagar.
- Instalar no requiere herramientas de compilación, y queda abierta la opción de un ejecutable único.
- La app solo está disponible con la PC prendida. Un fallo del disco sin backup significa perder los datos, por eso el backup diario es obligatorio (ADR 0015).
- Ya no hay multiusuario, y el aislamiento por usuario deja de ser un requisito.
