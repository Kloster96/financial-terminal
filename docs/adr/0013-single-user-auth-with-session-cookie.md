# 0013. Autenticación monousuario con argon2id y cookie de sesión httpOnly

- Estado: Aceptado
- Fecha: 2026-11-12
- Reemplaza a: [0006](0006-csp-over-token-relocation.md)

## Contexto

Hay un solo usuario. El ADR 0006 aceptaba tokens en localStorage porque, sin backend propio, no había forma de usar cookies `httpOnly`. Ahora hay un servidor propio. Además, el servidor puede quedar accesible desde la WiFi de la casa.

## Decisión

- En el primer arranque, el usuario crea una contraseña (mínimo 10 caracteres) o un PIN (mínimo 6 dígitos). Se guarda con **argon2id** de `node:crypto` (parámetros OWASP: 19 MiB, 2 pasadas, paralelismo 1) en formato PHC.
- Sesión: token aleatorio de 256 bits en una cookie `httpOnly`, `SameSite=Strict`, `Path=/`. La base guarda solo su SHA-256. Expira por inactividad y por tiempo absoluto, y el logout la borra.
- Fuerza bruta: demora creciente y bloqueo temporal tras 5 intentos fallidos, guardados en la base para que reiniciar el proceso no los resetee.
- CSRF: `SameSite=Strict` + verificación del header `Origin` en toda mutación.
- DNS rebinding: allowlist del header `Host` (`localhost`, `127.0.0.1`, la IP LAN detectada).
- Escucha en `127.0.0.1` por defecto. El acceso desde la LAN se activa explícitamente en Configuración.
- CSP estricta (`default-src 'self'`) servida por el propio servidor.
- Recuperación: comando local `reset-password`, que exige acceso a la PC.

## Consecuencias

- JavaScript ya no puede leer el token de sesión: queda resuelto el problema que el ADR 0006 solo podía mitigar.
- En la LAN se usa HTTP: la contraseña y la cookie viajan sin cifrar por la WiFi. Es un riesgo aceptado y documentado para una red doméstica con WPA2/WPA3; HTTPS en LAN se evalúa después de v1.
- La cookie no lleva `Secure` cuando se accede por HTTP en la LAN, porque el navegador la descartaría.
