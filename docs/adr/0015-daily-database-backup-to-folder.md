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
