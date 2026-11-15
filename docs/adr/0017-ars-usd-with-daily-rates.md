# 0017. Pesos y dólares con cotización oficial y MEP actualizada a diario

- Estado: Aceptado
- Fecha: 2026-11-15
- Reemplaza a: [0007](0007-ars-only-v1.md)

## Contexto

El usuario tiene dinero en pesos y en dólares, y quiere ver el total (entrevista, `docs/user-requirements.md`). Pidió las cotizaciones oficial y MEP, actualizadas solas todos los días. La app es local y puede usarse sin internet.

## Decisión

- Las cuentas pueden ser **ARS o USD**. Cada importe conserva su moneda original; la conversión es solo para mostrar el total (spec §3).
- **Fuente:** `dolarapi.com` (`/v1/dolares/oficial` y `/v1/dolares/bolsa` = MEP), gratuita y sin clave. La consulta la hace **el servidor**, al iniciar y cada 24 h. No envía ningún dato del usuario.
- **Se guarda** cada cotización en la tabla `exchange_rates` (`rate_type`: `oficial` | `mep`, `buy`, `sell` como texto decimal, `rate_date`, `source`: `api` | `manual`). Los valores llegan como números JSON y se convierten a texto decimal antes de guardarlos; nunca se opera con punto flotante.
- **Valuación:** se usa el precio **comprador**, que es lo que se recibiría al vender los dólares. El usuario elige en el encabezado si el total se calcula con el oficial o con el MEP (por defecto MEP). Siempre se muestra qué cotización se usó y de qué fecha.
- **Sin internet:** se usa la última cotización guardada, con un aviso si tiene más de 3 días. La carga manual funciona siempre, como pide el spec. Si nunca hubo una cotización, los dólares se muestran en USD y quedan **fuera del total en pesos**, con un aviso explícito. La app nunca inventa una cotización.

## Consecuencias

- Se levanta la restricción `MULTI_CURRENCY_NOT_SUPPORTED` del cálculo de patrimonio: pasa a convertir con la cotización elegida.
- Las transferencias entre cuentas de distinta moneda (compra o venta de dólares) usan el asiento con cuenta de conversión previsto en §1.3 del diseño.
- Si `dolarapi.com` deja de existir, solo se cambia el adaptador de la fuente; las cotizaciones guardadas y la carga manual siguen funcionando.
