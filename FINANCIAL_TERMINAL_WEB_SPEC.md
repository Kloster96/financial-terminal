# FINANCIAL TERMINAL

> **Nota de vigencia (2026-11-12).** El proyecto pasó a ser una aplicación **local y monousuario**.
>
> - **Reemplazadas:** las secciones técnicas de este documento (stack tecnológico, Supabase y base de datos en la nube, despliegue en Vercel, modo offline y sincronización, seguridad y autenticación) quedaron reemplazadas por [`docs/ARCHITECTURE_PROPOSAL.md` §8](docs/ARCHITECTURE_PROPOSAL.md#8-arquitectura-local-monousuario-2026-11-12--vigente) y los [ADRs vigentes](docs/adr/README.md).
> - **Siguen vigentes:** las reglas de negocio (patrimonio, metas, inversiones, plazos fijos, dinero pendiente, movimientos, evolución anual), la identidad visual y los casos de aceptación.
> - **Ante una contradicción**, mandan los ADRs y el §8.

## MASTER DEVELOPMENT SPECIFICATION — VERSIÓN WEB (PC + CELULAR)

Actúa como un Senior Software Architect, Senior Full-Stack Developer, Product Designer y especialista en sistemas financieros.

Tu objetivo es diseñar y desarrollar una aplicación web profesional de gestión patrimonial personal denominada FINANCIAL TERMINAL.

No desarrolles solamente un prototipo visual. Construye una aplicación funcional, modular, escalable, segura y preparada para producción.

La aplicación debe permitir administrar patrimonio, inversiones, plazos fijos, ahorros, objetivos financieros, intereses pendientes, movimientos y proyecciones de crecimiento.

La prioridad es la precisión matemática, la integridad de los datos, la experiencia de usuario y la consistencia visual.

La aplicación debe funcionar correctamente en navegadores de escritorio (PC) y de celular, con un diseño que se adapte a cada uno, y debe poder instalarse como PWA (Progressive Web App) en Android, iOS y escritorio.

---

# 1. STACK TECNOLÓGICO

Desarrollar como aplicación web responsive (mobile-first) e instalable como PWA.

Tecnologías:

* React + TypeScript (modo estricto) con Vite.
* React Router (o TanStack Router) para navegación.
* Tailwind CSS para estilos, con los colores de la identidad visual definidos como tokens del tema.
* Supabase para autenticación, base de datos y sincronización.
* PostgreSQL como base de datos principal.
* IndexedDB (mediante Dexie.js) para persistencia local y funcionamiento offline.
* vite-plugin-pwa (Workbox) para service worker, caché e instalación.
* TanStack Query para datos del servidor (caché, reintentos, estados de carga).
* Zustand para estado global de la interfaz.
* Framer Motion para animaciones.
* Recharts (o TradingView Lightweight Charts para series temporales) para gráficos.
* Decimal.js para cálculos financieros.
* Zod para validación de formularios y datos.
* Despliegue en Vercel (frontend) + Supabase (backend).

Arquitectura modular, separación entre interfaz, lógica financiera, persistencia y servicios. El motor financiero debe ser TypeScript puro, sin dependencias de React, para poder testearlo de forma aislada.

No utilizar números de punto flotante tradicionales para cálculos monetarios críticos. Almacenar importes como enteros en centavos (BIGINT) en la base de datos y operar con Decimal.js en el cliente. Las tasas se almacenan como NUMERIC con precisión suficiente.

Las operaciones que modifican varios registros a la vez (acreditar un pendiente, transferir entre cuentas, renovar un plazo fijo, trasladar superávits, cierre mensual y anual) deben ejecutarse como funciones de PostgreSQL (RPC de Supabase) dentro de una transacción, para garantizar atomicidad. Nunca encadenar varias escrituras independientes desde el cliente para una misma operación.

La aplicación debe funcionar sin conexión para consultar y registrar datos localmente, sincronizando posteriormente cuando exista conexión:

* Las operaciones creadas offline se guardan en una cola local (outbox) en IndexedDB con un identificador único (UUID generado en el cliente) para que el reenvío sea idempotente y nunca duplique movimientos.
* Al recuperar conexión, la cola se procesa en orden.
* Los conflictos se resuelven con la versión del servidor como fuente de verdad, informando al usuario si alguna operación fue rechazada.
* El patrimonio mostrado offline debe indicar claramente que está pendiente de sincronizar.

---

# 2. IDENTIDAD VISUAL

Diseñar una interfaz inspirada en:

* Bloomberg Terminal.
* Plataformas institucionales de inversión.
* Fintech premium.
* Interfaces financieras de nueva generación.
* Estética cyberpunk elegante y minimalista.

## Paleta de colores obligatoria

Fondo principal: #080D0B

Paneles: #0B100E

Verde eléctrico: #00F58A

Cian eléctrico: #00E5FF

Amarillo: #FFD34E

Rojo: #FF5B5B

Violeta: #BF80FF

Violeta claro: #D6A0FF

Texto principal: blanco o gris claro.

Texto secundario: gris neutro.

## Características visuales

* Dark mode como apariencia principal.
* Tarjetas financieras premium.
* Bordes finos y discretos.
* Tipografía monoespaciada para cifras (por ejemplo JetBrains Mono o IBM Plex Mono, con dígitos tabulares).
* Números grandes y legibles.
* Gráficos financieros.
* Barras de progreso segmentadas.
* Animaciones suaves (respetando `prefers-reduced-motion`).
* Iconografía minimalista (por ejemplo Lucide).
* Diseño responsive mobile-first.

## Adaptación por dispositivo

* Celular (< 768px): navegación inferior fija, una columna, tarjetas apiladas, formularios en hojas inferiores (bottom sheets), objetivos táctiles de al menos 44px.
* Tablet (768px – 1279px): dos columnas donde tenga sentido.
* PC (≥ 1280px): barra lateral de navegación, dashboard en grilla de varias columnas, tablas completas en Movimientos e Inversiones, formularios en paneles laterales o modales, atajos de teclado para acciones frecuentes (nuevo movimiento, buscar).
* Sin scroll horizontal de la página en ningún tamaño; las tablas anchas se convierten en listas de tarjetas en celular.

Evitar una apariencia bancaria convencional.

La aplicación debe transmitir precisión, tecnología, control patrimonial y profesionalismo.

No modificar la identidad visual ni los colores sin autorización.

---

# 3. DASHBOARD PRINCIPAL

La pantalla de inicio debe mostrar exactamente tres módulos principales.

En celular se muestran apilados; en PC se distribuyen en una grilla con el bloque de Patrimonio Global ocupando el ancho completo arriba.

## ENCABEZADO

Mostrar:

* Nombre FINANCIAL TERMINAL.
* Estado de sincronización (sincronizado / pendiente / sin conexión).
* Fecha de última actualización.
* Selector de moneda.
* Acceso a configuración.

## Moneda

La moneda base es ARS. Los activos en otras monedas (USD, cripto) guardan su moneda original y se convierten a la moneda seleccionada usando una cotización registrada con fecha. La cotización puede cargarse manualmente; si en el futuro se integra un proveedor externo, la carga manual debe seguir funcionando. Siempre mostrar qué cotización y de qué fecha se usó.

## PATRIMONIO GLOBAL

Mostrar en la parte superior:

* Patrimonio global.
* Crecimiento nominal anual.
* Capital inicial del año.
* Capital disponible.
* Intereses pendientes.
* Devoluciones de préstamos pendientes.

El patrimonio global se calcula como: capital disponible + valor de inversiones + intereses pendientes + devoluciones pendientes, donde cada activo se cuenta una única vez.

Nunca duplicar activos.

---

# 4. MÓDULO 01 — METAS PATRIMONIALES

Objetivos iniciales:

* $47.000.000.
* $50.000.000.
* $60.000.000.
* $100.000.000.

Permitir modificar y agregar objetivos desde configuración.

Cada objetivo debe mostrar:

* Monto objetivo.
* Patrimonio actual.
* Porcentaje de cumplimiento.
* Barra de progreso.
* Dinero faltante.
* Excedente.
* Distribución de capital disponible y pendiente.

## Sistema de colores

Menos de 50%: rojo.

Entre 50% y 79,99%: amarillo.

Entre 80% y 100%: verde.

Más de 100%: barra limitada al 100% en cian.

El porcentaje real debe seguir mostrando el valor superior al 100%.

## Barras patrimoniales segmentadas

Implementar barras que diferencien:

1. Capital disponible.
2. Intereses pendientes.
3. Devoluciones de capital prestado pendientes.

Colores:

* Disponible: color correspondiente al progreso normal.
* Intereses pendientes: #BF80FF.
* Devoluciones pendientes: #D6A0FF.

Los segmentos violetas deben identificarse tanto visualmente como mediante una leyenda. En PC, al pasar el mouse sobre cada segmento se muestra su importe; en celular, al tocarlo.

La barra debe representar la composición real del patrimonio contabilizado, sin exceder el 100%.

Accesibilidad: la información de las barras no debe depender solo del color; incluir importes y porcentajes en texto y atributos ARIA.

---

# 5. MÓDULO 02 — METAS SECUNDARIAS

Este módulo debe funcionar independientemente del patrimonio principal.

## Objetivo fijo

Ahorro mensual: $500.000.

## Objetivos temporales

Permitir crear objetivos personalizados.

Ejemplos:

* Mercado Pago.
* Inversiones adicionales.
* Ahorros extraordinarios.
* Objetivos específicos del usuario.

Cada objetivo debe incluir:

* Nombre.
* Fecha de inicio.
* Fecha de finalización.
* Monto objetivo.
* Capital acumulado.
* Porcentaje de cumplimiento.
* Faltante.
* Superávit.
* Estado.

## Reglas

Cuando un objetivo se supera:

* Mostrar cumplimiento real superior al 100%.
* Limitar la barra visual al 100%.
* Utilizar cian #00E5FF.
* Mostrar el superávit por separado.

Permitir trasladar superávits disponibles a objetivos futuros.

No contabilizar dos veces el dinero trasladado: el traslado se registra como un crédito de superávit consumido en el objetivo de origen y aplicado en el de destino, dentro de una misma transacción.

## Historial mensual

Cada mes debe conservar su información histórica.

Al iniciar un nuevo mes:

* Reiniciar las metas mensuales cuando corresponda.
* Mantener los objetivos históricos.
* Conservar los superávits pendientes de utilización.
* Permitir consultar meses anteriores.

El cambio de mes se determina según la zona horaria configurada por el usuario (por defecto America/Argentina/Buenos_Aires). El cierre debe ser idempotente: si se ejecuta dos veces, no genera duplicados. Puede dispararse al abrir la aplicación en un mes nuevo o mediante una tarea programada en Supabase (pg_cron).

---

# 6. MÓDULO 03 — EVOLUCIÓN ANUAL

Capital inicial 2026: $30.000.000.

Objetivo nominal anual: +50%.

Patrimonio objetivo inicial: $45.000.000.

Mostrar:

* Capital inicial del año.
* Patrimonio actual.
* Crecimiento nominal en pesos.
* Crecimiento porcentual.
* Objetivo anual.
* Diferencia respecto al objetivo.
* Evolución histórica.

Incorporar un gráfico de línea temporal.

La comparación debe realizarse siempre contra el capital inicial del año.

No utilizar el mes anterior como base de comparación.

IMPORTANTE:

El crecimiento patrimonial incluye:

* Aportes personales.
* Ahorros.
* Intereses.
* Nuevas inversiones.
* Otros activos registrados.

No presentar este crecimiento como rentabilidad pura de las inversiones. Indicar claramente que se trata de crecimiento nominal (no ajustado por inflación).

Permitir crear nuevos períodos anuales conservando los anteriores.

---

# 7. SISTEMA DE INVERSIONES

Crear una sección independiente denominada INVERSIONES.

En PC se muestra como tabla con filtros y ordenamiento; en celular como lista de tarjetas.

Debe permitir administrar:

## Plazos fijos

Cada inversión debe tener:

* Entidad financiera.
* Capital inicial.
* TNA.
* Cantidad de días.
* Fecha de constitución.
* Fecha de vencimiento.
* Interés estimado.
* Capital al vencimiento.
* Estado.
* Renovación automática o manual.

Calcular intereses utilizando la tasa y el plazo correspondiente.

Para un plazo fijo tradicional con TNA nominal anual:

Interés = Capital × TNA × Días / 365.

Permitir configurar convenciones diferentes si una entidad utiliza otra metodología. Definir y documentar la regla de redondeo (al centavo, al momento de calcular el interés total).

## Renovaciones

Permitir:

* Renovar capital.
* Renovar capital e intereses.
* Retirar intereses.
* Agregar aportes adicionales.
* Comparar tasas.
* Simular distintas duraciones.

Una renovación cierra el plazo fijo anterior y crea uno nuevo vinculado a él, conservando la trazabilidad.

## Otras inversiones

Permitir registrar:

* Fondos comunes.
* Acciones.
* Bonos.
* Dólares.
* Criptomonedas.
* Otros activos personalizados.

La carga manual debe funcionar incluso sin conexión a proveedores externos.

---

# 8. SISTEMA DE DINERO PENDIENTE

Crear una categoría específica para dinero que ya pertenece al patrimonio, pero todavía no está disponible.

Dos categorías:

INTERESES PENDIENTES:
#BF80FF

DEVOLUCIONES DE CAPITAL PRESTADO:
#D6A0FF

Cada registro debe incluir:

* Concepto.
* Importe.
* Fecha esperada.
* Origen.
* Estado.
* Fecha de acreditación real.

Cuando se acredita (en una única transacción de base de datos):

1. Eliminar el importe de la categoría pendiente.
2. Incorporarlo al saldo disponible correspondiente.
3. Mantener intacto el patrimonio global.
4. Registrar el movimiento en el historial.

Implementar controles para impedir duplicaciones: un pendiente acreditado no puede volver a acreditarse (restricción de estado en base de datos, no solo en la interfaz).

---

# 9. REGISTRO DE MOVIMIENTOS

Crear una sección MOVIMIENTOS.

En PC: tabla con búsqueda, filtros por fecha, categoría, cuenta y tipo, y paginación. En celular: lista agrupada por fecha con filtros en una hoja inferior.

Permitir registrar:

* Ingresos.
* Egresos.
* Aportes.
* Transferencias.
* Intereses.
* Renovaciones.
* Compras de activos.
* Ventas de activos.
* Devoluciones de préstamos.

Cada movimiento debe tener:

* Fecha.
* Categoría.
* Descripción.
* Importe.
* Cuenta de origen.
* Cuenta de destino.
* Tipo de operación.

IMPORTANTE:

Una transferencia entre cuentas propias no debe aumentar ni reducir el patrimonio global.

Una compra de inversión debe trasladar dinero entre categorías de activos, no duplicar el patrimonio.

Todas las operaciones deben tener trazabilidad y permitir correcciones controladas: los movimientos no se borran ni se editan destructivamente; una corrección genera un movimiento de reversión y uno nuevo, registrados en audit_logs.

Los saldos se derivan de los movimientos (o se mantienen con una verificación de consistencia que pueda recalcularlos desde los movimientos).

---

# 10. PROYECCIONES FINANCIERAS

Crear una sección PROYECCIONES.

Permitir simular:

* Interés compuesto.
* Reinversión de intereses.
* Aportes mensuales.
* Aportes extraordinarios.
* Diferentes TNA.
* Diferentes plazos.
* Renovaciones sucesivas.

Objetivos predeterminados:

* $50M.
* $60M.
* $80M.
* $100M.

Mostrar:

* Tiempo estimado para alcanzar cada meta.
* Capital inicial.
* Intereses acumulados.
* Aportes adicionales.
* Patrimonio proyectado.
* Evolución mediante gráficos.

Permitir comparar escenarios optimistas, conservadores y personalizados. En PC, los escenarios pueden verse lado a lado; en celular, mediante pestañas.

Identificar siempre las tasas, plazos y aportes utilizados.

No garantizar resultados futuros. Las proyecciones son nominales y no contemplan inflación salvo que el usuario cargue una tasa de inflación estimada.

---

# 11. NAVEGACIÓN

Secciones principales:

1. Inicio.
2. Movimientos.
3. Inversiones.
4. Objetivos.
5. Más.

Dentro de Más:

* Proyecciones.
* Historial.
* Reportes.
* Configuración.
* Seguridad.

Celular: barra de navegación inferior fija con las cinco secciones.

PC: barra lateral fija con todas las secciones (incluidas las de "Más" visibles directamente) y botón de acción rápida para registrar un movimiento.

Cada sección tiene su propia URL, de modo que funcionen el botón atrás del navegador, los marcadores y la recarga de página.

La navegación debe ser rápida e intuitiva. Cargar las secciones de forma diferida (lazy loading) para reducir el tiempo de carga inicial.

---

# 12. BASE DE DATOS

Diseñar un esquema relacional normalizado.

Tablas recomendadas:

* users (o profiles, vinculada a auth.users de Supabase)
* accounts
* assets
* asset_categories
* transactions
* investments
* fixed_deposits
* pending_receivables
* financial_goals
* goal_contributions
* surplus_credits
* annual_snapshots
* monthly_snapshots
* exchange_rates
* projections
* app_settings
* audit_logs

Cada entidad financiera debe tener un identificador único (UUID).

Implementar restricciones de integridad, claves foráneas, CHECK constraints (importes, estados válidos), transacciones atómicas mediante funciones de PostgreSQL e índices adecuados (por usuario y fecha).

Importes en BIGINT (centavos) más columna de moneda.

Los registros históricos deben conservar su trazabilidad.

Utilizar políticas RLS en todas las tablas para impedir que un usuario acceda a información financiera de otro usuario. Las funciones RPC deben validar `auth.uid()`.

Gestionar el esquema con migraciones versionadas (Supabase CLI).

No almacenar contraseñas en texto plano (las gestiona Supabase Auth).

---

# 13. SEGURIDAD Y PRIVACIDAD

La aplicación administra información financiera sensible.

Implementar:

* Autenticación segura con Supabase Auth (email + contraseña o enlace mágico) y segundo factor opcional (TOTP).
* Desbloqueo biométrico opcional mediante WebAuthn / passkeys (huella o rostro en celulares y PCs compatibles).
* PIN de bloqueo de la aplicación que se solicita al abrirla y tras un período de inactividad configurable.
* HTTPS obligatorio y cabeceras de seguridad (Content-Security-Policy, HSTS, X-Frame-Options).
* Protección de sesiones: expiración, cierre de sesión en todos los dispositivos.
* No guardar tokens ni datos financieros en localStorage; los datos offline en IndexedDB deben poder borrarse al cerrar sesión, y cifrarse localmente cuando corresponda.
* Copias de seguridad (backups de Supabase + exportación manual).
* Exportación de datos.
* Eliminación segura de cuenta (borrado de datos del servidor y del dispositivo).
* Validación de todas las entradas en cliente y servidor.

No solicitar credenciales bancarias.

No realizar transferencias ni operaciones bancarias reales.

La aplicación funciona como sistema de seguimiento y administración patrimonial.

---

# 14. EXPORTACIÓN Y REPORTES

Permitir exportar:

* Reporte patrimonial mensual.
* Evolución anual.
* Historial de inversiones.
* Metas completadas.
* Superávits.
* Dinero pendiente.
* Movimientos.

Formatos:

* PDF.
* CSV.
* XLSX.

Generación en el navegador (por ejemplo SheetJS para XLSX y pdfmake o react-pdf para PDF), con descarga directa tanto en PC como en celular.

Incluir fecha de generación y moneda utilizada.

---

# 15. REQUISITOS DE CALIDAD

La aplicación debe:

* Ser rápida (objetivo: Lighthouse ≥ 90 en rendimiento y accesibilidad en móvil).
* Tener buena accesibilidad (WCAG 2.1 AA: contraste, navegación por teclado, lectores de pantalla).
* Adaptarse a diferentes tamaños de pantalla, desde 360px hasta monitores anchos.
* Funcionar en Chrome, Edge, Firefox y Safari (incluido Safari en iOS).
* Mantener consistencia matemática.
* Evitar duplicaciones.
* Recuperar datos después de cerrar la pestaña o el navegador.
* Permitir uso offline.
* Sincronizar correctamente.
* Manejar errores de red.
* Mostrar estados de carga.
* Confirmar operaciones importantes.
* Mantener historial de modificaciones.

No incluir información ficticia en producción.

Los datos de demostración deben estar claramente identificados.

---

# 16. TESTING Y VALIDACIÓN

Crear pruebas unitarias (Vitest) para:

* Cálculo de patrimonio.
* Porcentajes de cumplimiento.
* Faltantes.
* Superávits.
* Intereses.
* Interés compuesto.
* Renovaciones.
* Transferencias.
* Acreditación de pendientes.
* Reinicio mensual.
* Cierre anual.

Crear pruebas de integración para verificar que los movimientos se reflejen correctamente en el patrimonio, incluyendo las funciones de PostgreSQL contra una base Supabase local.

Crear pruebas end-to-end con Playwright en viewport de escritorio y en emulación de celular (Android e iPhone), incluyendo el escenario offline → online.

## Casos de aceptación obligatorios

CASO 1:
Objetivo de $500.000 y acumulado de $600.000.

Resultado:
120% real, barra 100% cian, superávit $100.000.

CASO 2:
Patrimonio de $47.000.000 con $1.400.000 de intereses pendientes.

El importe pendiente debe identificarse en violeta y no sumarse dos veces.

CASO 3:
Un interés pendiente de $200.000 se acredita.

El disponible aumenta $200.000, los pendientes disminuyen $200.000 y el patrimonio global permanece igual.

CASO 4:
Se transfieren $500.000 entre dos cuentas propias.

El patrimonio global no cambia.

CASO 5:
Se inicia un nuevo mes.

Se reinician los objetivos mensuales, pero el historial anterior permanece intacto.

CASO 6:
Se registra un movimiento sin conexión y luego se recupera la conexión dos veces seguidas.

El movimiento se sincroniza una sola vez y el patrimonio no se duplica.

CASO 7:
La misma pantalla se abre en PC y en celular.

Ambas muestran los mismos importes y el diseño se adapta sin scroll horizontal.

---

# 17. METODOLOGÍA DE DESARROLLO

Trabajar mediante etapas.

ETAPA 1:
Arquitectura, estructura del proyecto, sistema de diseño (tokens, tipografía, componentes base) y layouts responsive (barra lateral en PC, navegación inferior en celular).

ETAPA 2:
Dashboard principal con los tres módulos.

ETAPA 3:
Motor financiero y cálculos matemáticos (TypeScript puro + tests).

ETAPA 4:
Base de datos, autenticación, RLS, registro de movimientos y gestión de cuentas.

ETAPA 5:
Inversiones y plazos fijos.

ETAPA 6:
Objetivos, superávits e historial.

ETAPA 7:
Proyecciones financieras.

ETAPA 8:
Seguridad, modo offline, sincronización, exportaciones y pruebas.

ETAPA 9:
Optimización, PWA instalable y despliegue en producción (Vercel + Supabase).

No avanzar a la siguiente etapa sin validar que la anterior funciona correctamente en PC y en celular.

---

# 18. INSTRUCCIÓN FINAL

Quiero un producto de calidad profesional.

No simplifiques la lógica financiera para facilitar el desarrollo.

No cambies las reglas visuales.

No elimines funcionalidades solicitadas.

No inventes saldos.

No dupliques movimientos ni activos.

Si existe una decisión técnica importante que no esté especificada, propone la solución más robusta y explica brevemente por qué.

Primero presenta:

1. Arquitectura propuesta.
2. Estructura de carpetas.
3. Modelo de datos.
4. Diseño inicial de las pantallas (versión PC y versión celular).
5. Plan de implementación.

Después comienza el desarrollo real.

El objetivo final es crear una aplicación web financiera personal premium, confiable, escalable y visualmente distintiva, capaz de administrar todo el patrimonio del usuario desde la PC y desde el celular.
