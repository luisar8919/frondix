# Informe de QA — Funcionalidades de la sesión (calendario genérico, Punto de Venta, Reservas, recordatorio por correo, link de seguimiento, validación de Excel)

**Fecha de ejecución:** 2026-12-22/23
**Entorno:** `npm run dev` local (localhost:3000), contra la **misma base de Supabase de producción** (no existe entorno de staging separado — ver nota de riesgo al final).
**Método:** 3 negocios de prueba creados de punta a punta desde la interfaz (signup→confirmación de correo vía API admin de Supabase, ya que el entorno no tiene bandeja de correo real para click-confirmar→creación de módulo con plantilla o con Excel subido→configuración de Automatizaciones desde la UI→carga de registros→verificación de efectos).
**Cuentas de prueba:** `qa.pedidos.test@example.com`, `qa.reservas.test@example.com`, `qa.taller.test@example.com` — las 3 cuentas, sus empresas y todos sus datos fueron **eliminados al cierre** de esta sesión de pruebas (no quedan residuos en producción).

---

## Resumen ejecutivo

De 10 capacidades probadas, **8 funcionan correctamente**, **2 tienen defectos reales** — uno de ellos (Hallazgo #1) es **de severidad alta**: afecta el agendamiento/calendario de cualquier negocio que registre una venta o pedido en horario de tarde/noche (después de ~19:00 hora de Lima), que es el uso normal de un delivery o restaurante. El segundo (Hallazgo #2) es un defecto de presentación en una feature nueva (link de seguimiento), de impacto menor pero fácil de confundir para un cliente final.

| # | Funcionalidad | Resultado |
|---|---|---|
| 1 | Calendario genérico en cualquier módulo con columna Fecha | ✅ Funciona, pero hereda el Hallazgo #1 |
| 2 | Campo "Fecha" en el Punto de Venta, default a "ahora" | ✅ Funciona — **pero introduce el Hallazgo #1** |
| 3 | "Pedidos y estados": calendario + filtro de Kanban por día | ✅ Funciona, pero hereda el Hallazgo #1 |
| 4 | Plantilla Reservas/citas con columna Correo | ✅ Correcto |
| 5 | Choque de horario (no permite 2 citas a la misma hora) | ✅ Correcto |
| 6 | Cron de recordatorio de cita por correo | ✅ Correcto en los 4 escenarios probados |
| 7 | Link público de seguimiento + automatización por correo | ⚠️ Funciona, pero con el Hallazgo #2 |
| 8 | Automatizaciones configurables 100% desde la interfaz | ✅ Correcto |
| 9 | Validación de Excel subido (tamaño y extensión) | ✅ Correcto en los 3 endpoints |
| 10 | Genericidad total (sin usar ninguna plantilla, solo un Excel subido) | ✅ Correcto |

---

## Hallazgo #1 — SEVERIDAD ALTA: el calendario y el filtro "por día" muestran la fecha equivocada para ventas con hora, en horario de tarde/noche

**Dónde:** `src/components/CalendarioAgenda.tsx` (función `claveDia`, línea 19) y `src/components/VentanillaAtencion.tsx` (filtro de día del Kanban, línea 125).

**Causa raíz:** ambos archivos calculan "¿a qué día calendario pertenece este registro?" con `fecha.toISOString().slice(0, 10)` — esto toma el día en **UTC**, no en hora de Lima. Perú está en UTC‑5 sin horario de verano. Cualquier hora local entre las **19:00 y las 23:59** ya es, en UTC, el día siguiente. El resultado: un pedido cargado a las 9 de la noche (hora de Lima) se archiva bajo "mañana" en el calendario y en el Kanban de "Pedidos y estados", en vez de bajo "hoy".

Esto **no es un bug teórico**: lo reproduje en vivo. Con el reloj real del servidor marcando **22 de diciembre, 21:19 (hora de Lima)**, registré una venta por el Punto de Venta con la fecha/hora que el propio campo mostraba por defecto (correcta: "22/12/2026 21:19"). Al abrir el calendario de "Pedidos y estados", la venta apareció archivada bajo **"23 de diciembre"**, no bajo el 22 — un día adelantada. El propio calendario, además, marcaba "23 de diciembre" como "hoy" (también incorrecto, por la misma causa).

**Por qué pasa específicamente con el Punto de Venta y no con el resto de formularios:** el formulario genérico de "Agregar un registro" (`DynamicForm.tsx`, línea 211) SÍ normaliza cualquier campo de tipo Fecha a medianoche UTC exacta antes de guardarlo (`T00:00:00.000Z`), así que ahí nunca se filtra una hora real. El Punto de Venta es el único punto que guarda la hora real de la venta (para poder programar una venta futura con hora, como se pidió esta sesión) — y esa hora real, convertida a UTC, es la que después se interpreta mal en el calendario y el Kanban.

**Alcance confirmado (lo que SÍ toca):**
- Calendario embebido en cualquier módulo de Ventas/Pedidos con hora real (vía Punto de Venta).
- Filtro "por día" del Kanban de "Pedidos y estados" para esos mismos módulos.

**Alcance confirmado como NO afectado:**
- Reservas/citas: su campo Fecha es fecha pura (sin hora, la hora vive en la columna "Hora" aparte) y siempre se guarda a medianoche UTC exacta — insensible a este bug. Probé el choque de horario y el recordatorio de citas sin encontrar ningún desfase de día.
- Cualquier registro cargado desde el formulario estándar "Agregar un registro" (no desde el Punto de Venta).

**Mismo patrón, pre-existente, fuera del alcance de esta sesión pero con el mismo riesgo** (no lo re-probé a fondo, solo lo detecté por grep, dejo la lista para que se evalúe aparte): `DynamicForm.tsx:127` (el valor por defecto de un campo Fecha vacío en un formulario nuevo puede mostrar "mañana" en vez de "hoy" en horario de noche), `lib/divisor.ts:136`, `api/upload/auto/route.ts:390,478`, `api/cotizaciones/route.ts:48`, `api/ordenes-compra/[id]/route.ts:35`.

**Corrección sugerida:** crear un helper único (ej. `diaLocalLima(fecha)`) que calcule el día calendario usando `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(fecha)` en vez de `toISOString().slice(0,10)`, y reemplazar los 2 usos de esta sesión (`CalendarioAgenda.tsx`, `VentanillaAtencion.tsx`) por ese helper. Es un cambio acotado (2 archivos para lo de esta sesión) y de bajo riesgo. Los usos pre-existentes listados arriba quedan para una revisión aparte.

---

## Hallazgo #2 — SEVERIDAD MEDIA: el link de seguimiento muestra una fecha/hora inventada cuando el módulo usa Fecha + Hora por separado (plantilla Reservas)

**Dónde:** `src/app/api/seguimiento/[datasetId]/[recordId]/route.ts` + `src/app/seguimiento/[datasetId]/[recordId]/page.tsx`.

**Reproducido en vivo:** creé una reserva real (plantilla Reservas/citas) con Fecha = 23/12/2026 y Hora = "17:00" (campos separados, como está diseñada la plantilla). Al abrir el link público de seguimiento de ese registro, se mostró:

> **22/12/2026, 7:00:00 p. m.**

Esto es incorrecto en 2 sentidos a la vez: el día real de la cita es el 23, no el 22; y el formato "fecha + hora" que se muestra no es ninguna hora real de nada (la cita es a las 17:00, campo "Hora" aparte, que el link ni siquiera lee). Lo que pasa técnicamente: la columna Fecha de Reservas se guarda como medianoche UTC exacta ("2026-12-23T00:00:00.000Z"); el endpoint de seguimiento devuelve ese valor crudo, y la página lo formatea con `toLocaleString()` (fecha+hora) en vez de con un formato de solo-fecha — medianoche UTC, vista en hora de Lima (UTC‑5), es las 7pm del día anterior.

Para un módulo tipo Delivery (donde Fecha sí lleva una hora real, vía Punto de Venta) el link de seguimiento se ve bien — ahí sí probé el caso y mostró fecha/hora correcta y coherente.

**Corrección sugerida:** el endpoint ya puede detectar si el dataset tiene una columna `hora` (texto, mismo criterio que usa `esAgenda()`); si la tiene, debería devolver `hora` como campo aparte y la página debería mostrar la Fecha SOLO como fecha (sin conversión horaria) + la Hora como texto literal, en vez de combinar ambas con `new Date(fecha).toLocaleString()`.

---

## Detalle de lo probado y resultado

### 1) Negocio "QA Pedidos Delivery" — plantilla Delivery / pedidos a domicilio

- Alta de cuenta, activación de prueba gratis, creación del módulo desde el catálogo de plantillas: **sin errores**.
- Se agregó a mano la columna "Correo" (rol Correo electrónico) vía "Editar módulo y campos", para poder probar la automatización nueva sobre este módulo: **funcionó sin problemas**, persiste correctamente.
- **Automatizaciones**: activé "Enviarle el link de seguimiento por correo" desde la pantalla de Automatizaciones (un clic, sin tocar código) — apareció disponible exactamente cuando el módulo tuvo Correo + Estado, como se diseñó.
- **Punto de Venta**: el campo "Fecha" apareció con la fecha/hora real de ahora por defecto, con botón "Usar la fecha y hora de ahora"; el checkbox "Es delivery" reveló el campo Dirección de entrega correctamente. Cobré una venta de S/ 45 con cliente, dirección y la fecha/hora tal cual mostrada — **venta registrada sin errores**.
  - *Nota de diseño, no un bug:* el carrito del Punto de Venta no tiene campos para Correo/Repartidor/Teléfono/Estado — un pedido cargado por POS nunca puede disparar la automatización de correo/link de seguimiento, porque esos campos simplemente no se capturan ahí. Si se quiere que el link de seguimiento también llegue a ventas hechas por POS, haría falta agregar esos campos al carrito o completarlos después a mano desde el módulo.
- **Pedidos y estados**: el calendario mostró el pedido correctamente agendado (aunque bajo el día equivocado, ver Hallazgo #1); el filtro por día funcionó (al seleccionar el día, el Kanban mostró solo ese pedido); mover la tarjeta entre columnas del Kanban es funcionalidad previa a esta sesión, no se tocó ni se re-probó a fondo.

### 2) Negocio "QA Reservas Clinica" — plantilla Reservas / citas

- Creación del módulo: **la columna "Correo" ya viene incluida por defecto** en la plantilla (confirma el cambio pedido esta sesión), junto a Fecha/Hora/Cliente/Teléfono/Servicio/Estado.
- **Choque de horario**: cree una reserva a las 15:00; al intentar crear una segunda a la MISMA fecha y hora, el sistema la rechazó con el mensaje "Ya hay una cita a las 15:00 ese día (Juan QA Reservas). Elige otro horario o cambia el estado de esa cita." — **correcto**. Con un horario distinto (16:00), la segunda reserva se creó sin problema.
- **Enviarle el link de seguimiento por correo**: activé la automatización, creé una reserva nueva con correo de prueba, y el link público (`/seguimiento/...`) cargó correctamente mostrando empresa + estado + servicio — **funciona**, aunque con el Hallazgo #2 de arriba.
- **Cron de recordatorio de citas** (`/api/cron/recordatorio-citas`), probado directamente vía HTTP con el secreto real:
  - Con 2 citas confirmadas para "mañana" (ambas con correo) y 1 sin correo: el cron reportó `avisos: 2` — correcto, la sin correo quedó afuera.
  - Verificado en la base de datos: las 2 citas avisadas quedaron marcadas `_recordatorio_enviado: true`.
  - Se volvió a correr el cron inmediatamente después: `avisos: 0` — **correcto, no reenvía dos veces**.
  - Se creó una 3ra cita para "mañana" con correo pero Estado = "Cancelada": al correr el cron de nuevo, **no la avisó** — confirma que `liberaElHorario` filtra correctamente las canceladas/no-asistió.
  - Se llamó al endpoint sin el secreto correcto: respondió **401 No autorizado**, como corresponde.

### 3) Negocio "QA Taller Generico" — SIN ninguna plantilla, solo un CSV subido

Pensado para probar la promesa central de esta sesión: que el calendario y las automatizaciones nuevas **apliquen a cualquier rubro**, no solo a los 2 módulos con nombre reconocido.

- Subí un CSV con columnas `fecha, cliente, estado, correo, servicio` (sin ningún encabezado especial ni nombre de plantilla). El asistente de sugerencia de roles detectó automáticamente **las 5 columnas correctamente** (Fecha, Cliente, Estado con sus opciones, Correo electrónico, Servicio) sin que yo tuviera que corregir nada.
- El módulo resultante mostró el **Calendario** igual que los módulos de plantilla, con los 2 registros de prueba correctamente ubicados en sus fechas.
- En Automatizaciones, "Enviarle el link de seguimiento por correo" apareció disponible con un solo clic de "Activar" (sin pedir agregar ningún campo) — confirma que la detección es 100% estructural (por rol de columna), no depende de que el módulo venga de una plantilla reconocida.

### 4) Validación de Excel (tamaño y extensión)

Probado contra los 3 endpoints que reciben el archivo crudo, con y sin sesión:

- Archivo de 16 MB (por encima del límite de 15 MB): rechazado con `400 — "El archivo pesa demasiado (máx. 15 MB)."`
- Archivo `.xlsm` (extensión no soportada, simulando el vector de "macro maliciosa" que preocupaba al dueño): rechazado con `400 — "El archivo debe ser un Excel (.xlsx, .xls) o CSV."`, tanto llamando al endpoint directo como subiéndolo de verdad por la interfaz de "Subir Excel".
- Archivo `.csv` válido y liviano: aceptado y parseado normalmente en los 3 endpoints, sin ninguna regresión.

---

## Lo que NO se pudo verificar en esta pasada (limitaciones del entorno de prueba)

- **Recepción real del correo**: no hay una bandeja de entrada real disponible en este entorno para abrir y confirmar visualmente que el correo (recordatorio de cita, link de seguimiento) llega bien formateado al cliente final. Se verificó que el servidor ejecuta el envío sin lanzar ninguna excepción y que los efectos secundarios en base de datos (`_recordatorio_enviado`) son correctos, pero **no la entrega/renderizado real en un cliente de correo**. Recomendado: que el dueño del negocio pruebe una vez con su propio correo real antes de confiar en esto para clientes reales.
- **Yape (monto confiado del servidor)** y **`npm audit`**: no se re-probaron en esta pasada porque ya estaban marcados como confirmados/corregidos en producción en una sesión anterior y no son parte de lo construido en esta sesión de trabajo.
- El entorno de prueba corrió contra la **misma base de datos de producción** (no hay un Supabase de staging separado) — se tuvo cuidado de usar cuentas/empresas claramente marcadas "QA..." y de borrarlas por completo al cerrar, pero cualquier prueba futura debería considerar armar un proyecto de Supabase aparte para pruebas, para eliminar este riesgo por completo.

## Prioridad de corrección recomendada

1. **Hallazgo #1** (alta) — corregir antes de que más negocios usen el Punto de Venta con pedidos de tarde/noche; el desfase de día en el calendario/Kanban puede hacer que un pedido real "desaparezca" del día de hoy a ojos del negocio.
2. **Hallazgo #2** (media) — corregir antes de habilitar el link de seguimiento en producción para módulos tipo Reservas (hoy mostraría una fecha/hora confusa al cliente final).

¿Avanzo con los 2 arreglos ahora (son acotados, 2-3 archivos cada uno) o prefieres revisarlos primero?
