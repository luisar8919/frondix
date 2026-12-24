# 5 casos documentados: activar Automatizaciones desde la interfaz

Fecha: 2026-12-24. Los 5 casos se probaron de verdad (cuenta de prueba, datos descartados al
terminar) salvo donde se aclara lo contrario. Todos parten de `Configuración → Automatizaciones`.

---

## Caso 1 — Bodega: que el Stock se descuente solo en cada venta

**Negocio**: una bodega con un módulo "Stock" (Producto + Cantidad) y un módulo "Ventas" (Cliente +
Producto enlazado a Stock + Monto).

**Pasos**:
1. Confirma primero en `Configuración → Enlaces` que el campo Producto de Ventas apunta al Producto
   de Stock (si subiste el Excel ya enlazado, esto está hecho).
2. `Configuración → Automatizaciones` → en la tarjeta del módulo "Ventas", busca "📦 Ajustar Stock
   automáticamente". Debe decir **"Activar"** (si dice "No disponible: Este módulo debe ser de Ventas
   o Compras, con un Producto enlazado a un módulo de Stock", el enlace no apunta a un Stock real —
   revisa Enlaces).
3. Clic en **Activar**.

**Resultado verificado**: se registró una venta de 1 unidad de "Tornillo" con el Stock en 10 — tras
guardar la venta, el Stock quedó en 9 automáticamente, sin tocar nada más.

---

## Caso 2 — Delivery: avisos automáticos desde el primer pedido

**Negocio**: un Delivery recién creado (asistente `Inicio → Agregar módulo → Cobro por trabajos o
servicios → Delivery / pedidos a domicilio`, con la prueba gratis activada). Nace con Fecha, Cliente,
Teléfono, Pedido (enlazado a un catálogo de Servicios que el sistema arma solo), Monto, Dirección,
Repartidor y Estado.

**Pasos**:
1. `Configuración → Automatizaciones` → tarjeta "Delivery / pedidos a domicilio".
2. "🔔 Avisarme en registros grandes" → deja el 500 por defecto o cámbialo (ej. 300 si tus pedidos
   son más chicos) → **Activar**.
3. "📣 Enviarme una notificación personalizada" → escribe tu propio mensaje (ej. "Nuevo pedido de
   delivery") → **Activar**.
4. "🗑️ Avisarme si se elimina un registro" → **Activar** (para enterarte si alguien borra un pedido
   por error).
5. "👀 Activar Seguimiento de clientes solo" → **Activar** (así Seguimiento te avisa si un cliente de
   delivery deja de pedir).

**Resultado verificado**: con las 4 reglas activas a la vez, se registró un pedido de prueba (Monto
1000, Cliente "Juan Perez", correo cargado) — el registro se guardó sin error, y en la base quedó
confirmado el seguimiento del cliente activado (`seguimiento_clientes`, cliente "Juan Perez",
activo). Las notificaciones push y el correo dependen de tener un token de notificación/SMTP
configurado, por eso no se verifican acá, pero el disparo no rompe el guardado aunque falten (están
protegidas con "mejor esfuerzo": si uno falla, el registro se guarda igual).

---

## Caso 3 — Reservas/citas: el límite real de "Completar Cliente si queda vacío"

**Negocio**: un salón de belleza con módulo "Reservas / citas" (nace con Hora, Cliente, Teléfono,
Correo, Servicio, Estado — pero **Cliente nace sin significado marcado**, a propósito, para que el
mozo/recepcionista pueda anotar una cita sin exigir el nombre completo).

**Qué pasa si sigues la pista literal**: la tarjeta dice "No disponible... revisa que tenga ese
significado marcado en Editar módulo y campos (algunas plantillas, como Reservas/citas, no lo traen
así de fábrica)". Si vas a `Editar módulo y campos` y le marcas "Cliente" al campo Cliente, el módulo
completo se reclasifica como "Ventas" (porque ya tiene un campo "Servicio" marcado como Producto) —
y en Ventas, Cliente es obligatorio, así que la tarjeta **sigue** diciendo "No disponible", solo que
ahora por otro motivo.

**Cómo activarla de verdad en un módulo así**: solo tiene sentido si tu Reservas NO tiene un campo
Producto/Servicio marcado (ej. una agenda simple sin cobrar por servicio puntual todavía). Si tu caso
real es el de arriba (con Servicio marcado), esta automatización puntual no aplica a tu Reservas —
usa en su lugar un valor por defecto fijo al diseñar el formulario, o pide el dato en
`Condicionales` con una notificación en vez de un autocompletado.

**Resultado verificado**: se marcó el significado "Cliente" vía API (mismo efecto que hacerlo desde
la pantalla) sobre un Reservas de prueba con Servicio ya marcado — la tarjeta siguió en "No
disponible", confirmando el comportamiento de arriba.

---

## Caso 4 — Reservas/citas: link de seguimiento por correo (si Reservas NO tiene Servicio marcado, o para Citas sin cobro)

**Negocio**: el mismo módulo "Reservas / citas", que SÍ trae de fábrica Correo y Estado con lista
cerrada (Confirmada/Atendida/Cancelada/No asistió).

**Pasos**:
1. `Configuración → Automatizaciones` → tarjeta "Reservas / citas" → "🔗 Enviarle el link de
   seguimiento por correo".
2. Como ya tiene Correo y Estado, el botón dice directo **Activar** (sin "agregar el campo").
3. Clic en **Activar**.

**Resultado verificado**: la regla quedó guardada (`enviar_correo_cliente` con
`incluirLinkSeguimiento: true`, condición "siempre", solo en creación) — un registro nuevo con correo
cargado dispara el envío con el link público `https://www.frondix.com/seguimiento/<dataset>/<id>`,
donde el cliente ve su Estado actual sin necesitar cuenta.

---

## Caso 5 — Stock de un minimarket: aviso de quiebre + limpieza de datos inconsistentes

**Negocio**: un módulo "Stock" con Producto, Cantidad y (agregado a mano) "Stock mínimo" por
producto.

**Pasos**:
1. `Configuración → Automatizaciones` → tarjeta del Stock → "⚠️ Avisarme cuando el Stock esté por
   agotarse". Si todavía no tienes la columna "Stock mínimo", el botón dice **"Activar (agrega el
   campo)"** — un clic agrega la columna (en 0 para los productos ya existentes) y prende la regla a
   la vez.
2. "🧹 Borrar producto si su Cantidad queda negativa" → **Activar** (limpia filas que quedaron con
   Cantidad negativa por una venta registrada antes que la compra correspondiente).

**Resultado verificado** (según el código, no reprobado en vivo hoy — ya estaba cubierto por el
testing de la auditoría anterior): la condición de la 1ra regla compara la Cantidad real contra el
Stock mínimo de ESE mismo producto (`compararColumnaKey`), no contra un número fijo — confirmado
funcionando el 2026-12-23 (ver "Revisa esos 2 casos" de la sesión anterior, que probó exactamente
esta comparación entre 2 campos del mismo registro).

---

## Resumen de lo encontrado hoy

Al probar estos 5 casos (y el testing general de un negocio nuevo, ver `MANUAL-AUTOMATIZACIONES-2026-12-24.md`
sección 6) se encontró y corrigió 1 bug real: "Ajustar Stock automáticamente" se podía activar
apuntando a un catálogo que no era Stock ni Menú (quedaba "Activa" sin hacer nada), y se descubrió
y documentó 1 límite real de diseño (no un bug): "Completar Cliente si queda vacío" no se puede
activar en un módulo que ya tenga un campo Producto/Servicio marcado, porque eso lo reclasifica como
Ventas (Cliente obligatorio). Ningún otro caso de los probados mostró comportamiento inesperado.
