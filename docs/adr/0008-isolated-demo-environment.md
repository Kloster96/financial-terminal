# 0008. Demo aislada con usuarios anónimos

- Estado: Reemplazado por [0010](0010-local-single-user-architecture.md)
- Fecha: 2026-11-12

## Contexto

El proyecto se muestra como portfolio, pero maneja datos financieros reales y la producción no tiene registro libre. La demo no puede tocar datos reales ni exponer las cifras del usuario.

## Decisión

- Proyecto Supabase y proyecto Vercel separados para la demo. No comparten base, claves ni variables de entorno con producción.
- "Entrar como invitado" usa el sign-in anónimo de Supabase (solo en el proyecto demo, con CAPTCHA). Cada visitante recibe su propio usuario, aislado por las mismas políticas RLS que producción.
- Al entrar, `seed_demo_session()` carga datos ficticios marcados `is_demo`, con montos distintos de los del spec.
- pg_cron borra a diario los usuarios anónimos con más de 24 h.
- El código del invitado solo existe en el build con `VITE_DEMO_MODE=true`.

## Consecuencias

- Un visitante no ve ni rompe lo que cargó otro, y la demo también muestra que las RLS funcionan.
- Las migraciones se aplican a dos proyectos. El seed demo vive en `supabase/demo/` y nunca corre en producción.
- Pendiente para la Etapa 9: verificar la configuración vigente de anonymous sign-ins y CAPTCHA en Supabase.
