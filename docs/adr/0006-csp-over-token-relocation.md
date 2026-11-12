# 0006. CSP estricta en lugar de mover tokens fuera de localStorage

- Estado: Reemplazado por [0013](0013-single-user-auth-with-session-cookie.md)
- Fecha: 2026-11-11

## Contexto

El spec pide no guardar tokens en localStorage. supabase-js los guarda ahí por defecto. Moverlos a IndexedDB o a otro almacenamiento accesible desde JavaScript no protege frente a XSS: cualquier script que corra en la página lee ambos. La única alternativa realmente más fuerte (cookies `httpOnly`) requiere un backend propio (BFF), que el stack no contempla.

## Decisión

- Se mantiene el almacenamiento por defecto de supabase-js.
- La defensa se concentra en impedir el XSS: Content-Security-Policy estricta (sin `unsafe-inline` ni `unsafe-eval` en scripts, `connect-src` limitado a Supabase), HSTS, `X-Frame-Options: DENY` y `Referrer-Policy`, configuradas en `vercel.json`.
- Los datos financieros offline sí se borran de IndexedDB al cerrar sesión.

## Consecuencias

- Se cumple la intención del requisito (proteger la sesión) sin un cambio que solo aparentaba seguridad.
- Si en el futuro se agrega un BFF, se escribe un ADR que reemplace a este.
