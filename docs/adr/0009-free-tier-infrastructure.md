# 0009. Infraestructura en planes gratuitos: anti-pausa y backups propios

- Estado: Reemplazado por [0010](0010-local-single-user-architecture.md) y [0015](0015-daily-database-backup-to-folder.md)
- Fecha: 2026-11-12

## Contexto

Todo debe correr en Vercel Hobby y Supabase Free, con dos proyectos (prod y demo) y ninguna función paga. Verificado en la documentación de Supabase el 2026-11-12:

- Los proyectos Free se pausan tras una semana de baja "actividad de usuario sobre la base". La documentación menciona consultas y llamadas a la API; no dice que pg_cron cuente.
- El plan Free **no incluye backups automáticos**, y Supabase recomienda que esos proyectos exporten sus datos por su cuenta. PITR es pago.
- La conexión directa es solo IPv6 (IPv4 es un add-on pago) y GitHub Actions solo tiene IPv4. El pooler compartido es IPv4 en todos los planes.
- GitHub desactiva los workflows programados de repos públicos tras 60 días sin actividad.

## Decisión

1. **Job diario externo** desde GitHub Actions, para prod y demo. Se conecta por el session pooler con el rol `ops_runner`, que solo puede ejecutar `private.daily_tick()`. Esa función idempotente registra un latido, cierra el mes y procesa los vencimientos de plazos fijos. pg_cron, si está disponible en Free, es un segundo disparador redundante.
2. **Backup semanal** de prod con `pg_dump` (cliente fijado a la versión mayor del servidor) por el session pooler. Se cifra con **age** (clave pública en el repo, clave privada solo offline en manos del dueño) y se guarda como artifact con 90 días de retención.
3. **Exportación CSV/XLSX** de movimientos y saldos dentro de la v1, como copia en manos del usuario.
4. **Healthcheck externo gratuito** (dead-man's switch) que avisa por email si el job diario o el backup dejan de correr.
5. Ninguna función de plan pago: ni IPv4 add-on, ni PITR, ni backups gestionados, ni Vercel Pro.

## Consecuencias

- La base de prod no se pausa mientras corra el job diario, y el mantenimiento no depende de que pg_cron exista en Free.
- Comprometer GitHub no expone los backups: sin la clave privada no se descifran. Perder la clave privada significa perder los backups, por eso se guarda en dos lugares.
- El simulacro de restauración es manual (trimestral), porque automatizarlo exigiría la clave privada en CI.
- El job diario y el backup dependen de GitHub Actions. Si GitHub los desactiva por inactividad, el healthcheck avisa y el runbook explica cómo reactivarlos.
- No hay staging en la nube (los 2 proyectos ya están ocupados): las migraciones se prueban en Supabase local y en CI antes de aplicarse.
- Si alguna vez se migra a un plan pago, se escribe un ADR que reemplace a este.
