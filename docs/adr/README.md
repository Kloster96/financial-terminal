# Architecture Decision Records

Formato Nygard: Contexto, Decisión, Consecuencias. Los ADR aceptados no se editan: si una decisión cambia, se escribe uno nuevo que la reemplaza y en el anterior solo se actualiza la línea de estado.

## Vigentes

| # | Decisión |
|---|----------|
| [0001](0001-double-entry-ledger.md) | Libro mayor de doble entrada |
| [0005](0005-fixed-deposit-interest-at-maturity.md) | Interés de plazo fijo reconocido al vencimiento |
| [0010](0010-local-single-user-architecture.md) | Arquitectura local monousuario: Node + SQLite |
| [0011](0011-sqlite-transactions-with-idempotency-keys.md) | Operaciones compuestas como transacciones SQLite idempotentes |
| [0012](0012-online-client-against-local-server.md) | Cliente conectado al servidor local, sin réplica offline |
| [0013](0013-single-user-auth-with-session-cookie.md) | Autenticación monousuario con argon2id y cookie httpOnly |
| [0014](0014-money-storage-in-sqlite.md) | Almacenamiento de dinero y decimales en SQLite |
| [0015](0015-daily-database-backup-to-folder.md) | Backup diario del archivo .db a una carpeta configurable |
| [0016](0016-goal-identity-colors-vs-status-colors.md) | Colores de identidad de meta vs colores de estado |
| [0017](0017-ars-usd-with-daily-rates.md) | Pesos y dólares con cotización oficial y MEP diaria |

## Reemplazados

| # | Decisión | Reemplazado por |
|---|----------|-----------------|
| [0002](0002-writes-through-idempotent-rpc.md) | Escrituras solo vía RPC idempotentes | 0011 |
| [0003](0003-local-first-read-replica.md) | Réplica local de lectura; outbox después de v1 | 0012 |
| [0004](0004-money-representation.md) | Dinero en BIGINT, cantidades en NUMERIC | 0014 |
| [0006](0006-csp-over-token-relocation.md) | CSP en lugar de mover tokens fuera de localStorage | 0013 |
| [0008](0008-isolated-demo-environment.md) | Demo aislada con usuarios anónimos | 0010 |
| [0009](0009-free-tier-infrastructure.md) | Planes gratuitos: anti-pausa y backups propios | 0010, 0015 |
| [0007](0007-ars-only-v1.md) | v1 monomoneda (ARS) | 0017 |
