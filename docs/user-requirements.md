# Requisitos del usuario final (entrevista, 2026-11-15)

Respuestas del usuario que va a usar la app, y qué implica cada una para el plan.

| # | Pregunta | Respuesta | Implicancia |
|---|----------|-----------|-------------|
| 1 | ¿Patrimonio real o simulación? | Ambas | El simulador sube de prioridad: pasa de "después de v1" a v1 |
| 2 | ¿Qué ver al abrir? | "Que esté todo, y poder editarlo con un filtro en el inicio" | Inicio completo. **Aclarado el 2026-11-16: quiere las tres cosas.** (1) Filtros que cambian lo que se ve: moneda (ARS/USD/EUR), período y cuenta. (2) Acciones rápidas desde el Inicio: nuevo movimiento, aporte a meta y acreditar pendiente. (3) Personalizar el Inicio: mostrar/ocultar y reordenar módulos desde Configuración, guardado en `app_settings`; por defecto se ven los tres módulos del spec. Ver §8.18 de `ARCHITECTURE_PROPOSAL.md` |
| 3 | ¿Cómo lo lleva hoy? | App del banco + ChatGPT | La carga tiene que ser rápida; sin integración bancaria |
| 4 | Tipos de metas | Monto total, ahorro mensual y compra puntual | Los tres tipos del spec (§4, §5) se confirman |
| 5 | ¿Metas con fecha? | Ambas (con fecha y abiertas) | `starts_on` y `ends_on` opcionales, como ya prevé el esquema |
| 6 | ¿Inversiones (PF, FCI, cripto, acciones)? | **No las necesita** | Plazos fijos y otras inversiones bajan de prioridad. El motor de PF ya está hecho y se conserva |
| 7 | ¿Simular "X al Y % durante Z meses"? ¿Reinversión? | Sí, todo | Simulador completo: interés compuesto, reinversión, aportes mensuales y extraordinarios, tiempo hasta la meta, escenarios |
| 8 | ¿Ajustar por inflación? | No le interesa | Se mantiene nominal (spec §6, §10); el ajuste por inflación queda fuera |
| 9 | ¿Cada gasto o solo los grandes? | Ambos | La carga de movimientos tiene que ser ágil, sobre todo en el celular |
| 10 | ¿Celular o PC? | Ambos | Se confirma el diseño responsive y el acceso por LAN |
| 11 | ¿Dólares? | **Dólares y pesos** | La multimoneda pasa a v1. Reemplaza al ADR 0007 (ARS-only) |
| 12 | ¿Presta plata? | No | Préstamos y pendientes (Etapa 6, ya hechos) quedan, pero con baja visibilidad |
| 13 | ¿PIN? | Le da igual; usa la PC solo | Se mantiene el PIN tal como está |
| 14 | ¿Google Drive u OneDrive? | Sí, tiene cuenta | Se confirma el backup diario a una carpeta sincronizada (ADR 0015) |

## Etapas revisadas (propuesta)

| Etapa | Contenido | Antes |
|-------|-----------|-------|
| 0–6 | Hechas | — |
| 7 | **Multimoneda ARS/USD**: cuentas en dólares, cotizaciones fechadas, total convertido mostrando la cotización usada | No estaba en v1 (ADR 0007) |
| 8 | **Objetivos**: los tres tipos, con o sin fecha, editables, con color e ícono, más el cierre mensual | Etapa 8 |
| 9 | **Inicio** con los 3 módulos, filtros (moneda, período, cuenta), acciones rápidas y módulos personalizables, más la exportación CSV/XLSX | Etapa 9 |
| 10 | **Simulador**: interés compuesto, reinversión, aportes, tiempo hasta la meta, escenarios lado a lado | Después de v1 |

El 2026-11-16 el usuario eligió hacer el Inicio antes que el simulador.
| 11 | Backups automáticos a Drive/OneDrive | Etapa 10 |
| 12 | `.exe` para Windows y arranque simple | Etapa 11 |
| Postergado | Plazos fijos (ya hay motor), otras inversiones, ajuste por inflación | Etapas 7 y v1 |
