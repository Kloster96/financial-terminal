# Architecture Decision Records

Formato Nygard: Contexto, Decisión, Consecuencias. Los ADR aceptados no se editan: si una decisión cambia, se escribe uno nuevo que la reemplaza y se marca el anterior como "Reemplazado por".

| # | Decisión | Estado |
|---|----------|--------|
| [0001](0001-double-entry-ledger.md) | Libro mayor de doble entrada | Aceptado |
| [0002](0002-writes-through-idempotent-rpc.md) | Escrituras solo vía RPC idempotentes | Aceptado |
| [0003](0003-local-first-read-replica.md) | Réplica local de lectura; outbox después de v1 | Aceptado |
| [0004](0004-money-representation.md) | Dinero en BIGINT unidades menores, cantidades en NUMERIC | Aceptado |
| [0005](0005-fixed-deposit-interest-at-maturity.md) | Interés de plazo fijo reconocido al vencimiento | Aceptado |
| [0006](0006-csp-over-token-relocation.md) | CSP estricta en lugar de mover tokens fuera de localStorage | Aceptado |
| [0007](0007-ars-only-v1.md) | v1 monomoneda (ARS) | Aceptado |
| [0008](0008-isolated-demo-environment.md) | Demo aislada con usuarios anónimos | Aceptado |
| [0009](0009-free-tier-infrastructure.md) | Planes gratuitos: anti-pausa y backups propios | Aceptado |
