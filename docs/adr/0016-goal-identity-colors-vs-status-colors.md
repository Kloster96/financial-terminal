# 0016. Colores de identidad de meta vs colores de estado

- Estado: Aceptado
- Fecha: 2026-11-12

## Contexto

El usuario quiere elegir un color y un ícono por meta para reconocerlas de un vistazo. Pero el spec ya les da significado a varios colores:

- **Estado del progreso** (§4): rojo `#FF5B5B` (< 50 %), amarillo `#FFD34E` (50–79,99 %), verde `#00F58A` (80–100 %) y cian `#00E5FF` (> 100 %).
- **Composición** (§4, §8): violeta `#BF80FF` (intereses pendientes) y violeta claro `#D6A0FF` (devoluciones pendientes).

Si una meta pudiera ser "verde", el usuario no sabría si el verde significa "está cumplida" o "es la meta del auto". Mezclar identidad y estado destruye la información que la barra comunica.

## Decisión

1. **Dos canales separados.**
   - El color de **identidad** se aplica al ícono, al borde de la tarjeta y a la leyenda.
   - El color de **estado** es exclusivo de la barra de progreso.
   - Los violetas de composición son exclusivos de los segmentos de pendientes.
2. **Paleta curada y cerrada.** El usuario elige entre claves predefinidas, no un color libre. Cada color de la paleta debe cumplir dos condiciones, verificadas por un **test automático** en el design system (Etapa 4):
   - distancia perceptual ΔE2000 ≥ 20 contra cada color de estado y de composición;
   - contraste ≥ 3:1 contra el fondo de los paneles `#0B100E` (WCAG 1.4.11, elementos no textuales).
   Un color que no pase el test no entra en la paleta.
3. **Candidatos iniciales**, a validar con ese test: `azure` `#4C8DFF`, `magenta` `#F25FC4`, `copper` `#D4895C`, `silver` `#AEB8C2`, `sand` `#CDBB98`, `indigo` `#7A86FF`. `indigo` y `sand` son los más cercanos a un violeta y al amarillo, y pueden quedar fuera.
4. **Se guardan claves, no valores.** `financial_goals.color_key` e `icon` son texto validado en la app (Zod), **sin `CHECK` en SQLite**: cambiar un `CHECK` en SQLite obliga a reconstruir la tabla, y la paleta puede evolucionar. Una clave desconocida se muestra con el color neutro.
5. **Opción "usar el color de la meta en la barra"**, desactivada por defecto. Con la opción activa:
   - el porcentaje real y el estado se muestran siempre en texto, así que el estado no depende del color;
   - los segmentos violetas de pendientes no cambian;
   - el tope visual del 100 % se mantiene.
6. **Íconos**: set curado de Lucide, guardado como clave. Un test verifica que cada clave exista en `lucide-react`.

## Consecuencias

- La barra sigue comunicando el estado exactamente como pide el spec, y la identidad de cada meta se reconoce sin interferir.
- La paleta es chica a propósito: más colores implican menos distancia entre ellos y contra los reservados.
- La opción de color en la barra es una concesión al gusto del usuario. Es segura porque el estado nunca depende solo del color, lo mismo que exige el spec para accesibilidad (§4).
- Sumar o cambiar colores no requiere migraciones; sacar una clave de la paleta hace que las metas que la usaban se vean neutras hasta que se elija otra.
