# 0015. Backup diario del archivo .db a una carpeta configurable

- Estado: Aceptado
- Fecha: 2026-11-12
- Reemplaza a: la parte de backups de [0009](0009-free-tier-infrastructure.md)

## Contexto

Todos los datos están en un único archivo en el disco de la PC. Copiar un `.db` de SQLite mientras se escribe, sobre todo en modo WAL, puede producir una copia corrupta. Una carpeta sincronizada con la nube (Google Drive, OneDrive) puede subir un archivo a medio escribir.

## Decisión

- Snapshot consistente con `VACUUM INTO` (o `sqlite.backup()`), nunca copiando el archivo directamente.
- Primero se escribe un archivo temporal en la carpeta destino y después se renombra, para que la nube nunca suba una copia parcial.
- Se verifica la copia con `PRAGMA integrity_check` antes de darla por buena.
- Se conservan los últimos N (configurable) y solo se borran los archivos con el patrón propio de la app.
- Se ejecuta al iniciar (si el último backup exitoso tiene más de 24 h) y cada 24 h mientras la app corre. Cada intento queda en `backup_runs`, y la UI avisa si el último backup exitoso tiene más de 3 días.
- Sin cifrado en v1: la carpeta queda protegida por la cuenta en la nube del usuario. Si el usuario olvidara la contraseña de un backup cifrado, perdería todos sus backups. Se reevalúa después de v1.
- Además, exportación manual CSV/XLSX de movimientos y saldos.

## Consecuencias

- Una falla del disco de la PC se recupera desde la nube, perdiendo como máximo un día.
- Los backups en la nube son legibles por quien acceda a esa cuenta: se recomienda activar 2FA, y queda documentado en la guía.
- Restaurar es un procedimiento manual documentado (`docs/runbooks/restore.md`) que valida el archivo antes de reemplazar la base.

## Implementación (2026-11-16)

- `src/server/services/backup.ts`: `VACUUM INTO` a un temporal oculto en la carpeta destino, `integrity_check`, modo de diario `DELETE` (un solo archivo, sin `-wal`) y renombre. Solo se podan archivos `financial-terminal-backup-AAAA-MM-DD-HHMMSS.db`.
- Carpeta por defecto: `backups` dentro de la carpeta de datos. Configuración sugiere las carpetas de OneDrive y Google Drive que encuentra en la PC. Cambiar la carpeta solo se permite desde la PC (`LOCAL_ONLY`): desde la red podría apuntar a cualquier ruta.
- Se revisa al iniciar y cada hora; se hace si la última copia exitosa tiene 24 h o más. La UI avisa en todas las pantallas si pasan más de 3 días sin una copia exitosa.
- **Antes de migrar** una base existente se hace una copia; si falla, la app no arranca y no cambia nada.
- `POST /backups/run` no pasa por `runOperation`: `VACUUM INTO` no puede correr dentro de una transacción, y repetirlo solo genera otra copia fechada.
- Restauración: `docs/runbooks/restore.md`.
