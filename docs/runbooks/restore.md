# Restaurar una copia de seguridad

Las copias son archivos `financial-terminal-backup-AAAA-MM-DD-HHMMSS.db`: una base SQLite completa, verificada con `PRAGMA integrity_check` antes de guardarse (ADR 0015). También se guarda una copia automática antes de cada actualización que cambia la base.

## Pasos (Windows)

1. Cerrá Financial Terminal (la ventana negra).
2. Abrí la carpeta de datos: tecla Windows + R, escribí `%APPDATA%\FinancialTerminal` y Enter.
3. Renombrá `financial-terminal.db` a `financial-terminal.db.anterior`. Si existen `financial-terminal.db-wal` y `financial-terminal.db-shm`, renombralos igual (agregando `.anterior`).
4. Copiá la copia elegida (de la carpeta de copias: la de Google Drive/OneDrive o `%APPDATA%\FinancialTerminal\backups`) a esta carpeta y renombrala a `financial-terminal.db`.
5. Iniciá Financial Terminal. Si la copia es de una versión anterior, la app la actualiza sola (y antes guarda otra copia).

Si algo sale mal, cerrá la app y volvé a dejar los archivos `.anterior` con su nombre original: nada se perdió.

## Por qué no copiar la base con la app abierta

Con la app abierta, SQLite escribe en `-wal` y una copia directa del `.db` puede quedar incompleta. El botón "Hacer una copia ahora" (Configuración → Copias de seguridad) hace una copia consistente sin cerrar la app.
