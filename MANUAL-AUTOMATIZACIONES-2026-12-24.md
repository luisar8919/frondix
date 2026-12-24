# Manual: cómo activar las Automatizaciones de Frondix

Fecha: 2026-12-24. Cubre la pantalla **Automatizaciones** (`Configuración → Automatizaciones`,
`/dashboard/recetas`) — el catálogo de 1 clic. El editor técnico **Condicionales**
(`Configuración → Condicionales`) es el "modo avanzado" para lo que no entra en ninguna plantilla;
no se documenta acá en detalle, pero cualquier regla armada a mano ahí que tenga la misma forma que
una plantilla (ver "Reconocimiento" más abajo) también se muestra como "Activa" en Automatizaciones.

## 1. Dónde está y cómo se llega

1. Entra a cualquier módulo con al menos un campo con significado marcado (Cliente, Monto, Estado...).
2. Arriba a la derecha, abre **Configuración → Automatizaciones**.
3. Vas a ver una tarjeta por cada módulo de tu empresa que tenga algo mapeado, y dentro de cada una,
   una tarjeta por cada automatización del catálogo general (son las mismas 11 en todos los módulos)
   más, si tu módulo es de un rubro con plantilla propia (hoy: Obras/proyectos), una sección aparte
   de automatizaciones **específicas**.

Si no tienes ningún módulo todavía, o ninguno tiene un campo mapeado, la pantalla te lo dice y te
manda a Inicio — primero sube tu Excel, o crea un módulo desde cero (`Inicio → Agregar módulo`, el
asistente por tipo de negocio) y márcale significado a sus campos desde **Editar módulo y campos**.

## 2. Cómo se lee una tarjeta

- **Apagada (gris, texto en cursiva "No disponible: ...")**: a tu módulo le falta algo (un campo con
  cierto significado, o ser de cierto tipo) para que esta regla tenga sentido. El texto dice
  exactamente qué falta.
- **"Activar" (botón verde)**: ya se puede prender tal cual. Si lleva un cuadro de texto/número arriba
  (ej. el monto de "Avisarme en registros grandes") o un desplegable (ej. el Estado de "No contar los
  cancelados"), completa eso primero.
- **"Activar (agrega el campo)"**: te falta un solo campo puntual, pero es de los que el sistema
  puede agregar solo con un valor por defecto razonable (ej. "Correo electrónico"). Un clic agrega el
  campo Y activa la regla a la vez.
- **Insignia verde "Activa" + botones "Actualizar"/"Desactivar"**: ya está prendida. "Actualizar" guarda
  un cambio de valor (ej. subir el umbral de "registros grandes" de 500 a 1000) sin crear una regla
  duplicada. "Desactivar" la apaga (`activa: false`) sin borrarla — reactivarla más tarde la deja tal
  como estaba.

## 3. Las 12 plantillas, una por una

| # | Automatización | Qué necesita tu módulo | Qué hace |
|---|---|---|---|
| 1 | 📦 Ajustar Stock automáticamente | Ser Ventas o Compras, con un campo Producto enlazado a un módulo que **de verdad sea** Stock o Menú (no cualquier enlace — ver el hallazgo de hoy, sección 6) | Cada venta/compra resta o suma la Cantidad real en el Stock |
| 2 | 🔔 Avisarme en registros grandes | Un campo "Monto" | Notificación push si el Monto de un registro nuevo supera el número que pongas |
| 3 | 📣 Enviarme una notificación personalizada | Nada (siempre disponible) | Push con el texto que escribas, en cada registro nuevo |
| 4 | 📧 Enviarle un correo al cliente | "Correo electrónico" (se puede agregar solo) | Correo con tu texto a cada registro nuevo que traiga correo cargado |
| 5 | 🔗 Enviarle el link de seguimiento por correo | "Correo electrónico" + una columna "Estado" | Igual que la 4, pero el correo incluye un link público de seguimiento del pedido |
| 6 | 🗑️ Avisarme si se elimina un registro | Nada | Push apenas alguien borra una fila |
| 7 | 🚫 No contar los cancelados en Reportes | "Estado" con lista cerrada de opciones | El valor que elijas (ej. "Cancelado") deja de sumar como ingreso en Reportes |
| 8 | 🔄 Completar Cliente si queda vacío | "Cliente" de texto libre, en un módulo donde Cliente NO sea obligatorio | Si el Cliente queda en blanco, lo completa con el texto que pongas (ej. "Cliente mostrador") |
| 9 | 👀 Activar Seguimiento de clientes solo | "Cliente" | Cada registro nuevo prende el seguimiento de ese cliente (Seguimiento avisa si deja de comprar) |
| 10 | ⚠️ Avisarme cuando el Stock esté por agotarse | Ser un módulo de Stock, con "Stock mínimo" (se puede agregar solo) | Push cuando la Cantidad de un producto llega a su mínimo |
| 11 | 🥘 Descontar insumos de una receta por cada venta | Ser Ventas, con Producto enlazado | Por cada venta, descuenta del Stock real de la empresa lo que escribas como receta (`Carne:0.2, Papa:0.3`) |
| 12 | 🧹 Borrar producto si su Cantidad queda negativa | Ser un módulo de Stock | Elimina la fila si su Cantidad queda por debajo de 0 |

Hay además plantillas **específicas** por rubro (hoy: "Avisarme cuando una obra se marque
Finalizada", solo en módulos creados desde la plantilla "Obras / proyectos"). Aparecen solas, en su
propia sección, solo si tu módulo de verdad califica — nunca se listan apagadas.

### Reconocimiento de reglas armadas a mano

Si ya armaste algo parecido desde "Condicionales" (ej. una notificación push con condición
"siempre", solo en creación), la tarjeta de Automatizaciones la va a reconocer como "Activa" aunque
nunca hayas tocado el botón "Activar" — se fija en la **forma** de la regla, no en si viene de acá.

## 4. Casos donde la pista de "qué falta" no alcanza

Dos casos reales (encontrados hoy probando un negocio desde cero) donde el texto de "No disponible"
te manda en una dirección que no termina de resolver el problema:

- **"Completar Cliente si queda vacío" en un módulo que YA tiene un campo Producto/Servicio** (ej.
  Reservas/citas, Delivery, Órdenes de servicio): la pista dice "marca el significado Cliente en
  Editar módulo y campos" — pero si ese módulo ya tiene Producto, marcar Cliente lo reclasifica
  automáticamente como "Ventas", y en Ventas el Cliente pasa a ser obligatorio (nunca puede quedar
  vacío), así que la automatización sigue sin poder activarse. No hay forma de usarla ahí sin antes
  quitarle el significado al campo Producto/Servicio — y eso probablemente no es lo que quieres (ver
  caso documentado 4 más abajo).
- **"Ajustar Stock automáticamente"** podía mostrarse activable (o quedar "Activa" para siempre) en
  un módulo cuyo Producto está enlazado a un catálogo que **no es** un Stock real — ver el hallazgo
  de la sección 6, ya corregido hoy.

## 5. Checklist rápido para activar TODO en un negocio nuevo

1. Sube tu Excel o crea tus módulos desde `Inicio → Agregar módulo`.
2. En cada módulo, `Editar módulo y campos` → marca significado a Cliente/Monto/Estado/Producto según
   corresponda. Revisa que el Producto esté enlazado al Stock/Menú correcto desde `Configuración →
   Enlaces` si no se armó solo.
3. `Configuración → Automatizaciones`: recorre cada módulo y activa lo que te sirva. Empieza por
   "Avisarme en registros grandes" y "No contar los cancelados en Reportes" (son los 2 que casi
   cualquier negocio quiere).
4. Si vendes con Stock: confirma que "Ajustar Stock automáticamente" diga "Activar" (no "No
   disponible") antes de prenderla — si dice "No disponible" con un Producto que sí tiene enlace,
   revisa en Enlaces que apunte a un módulo que de verdad tenga una columna "Cantidad".
5. Lo que no entre en ninguna plantilla (una condición con "y"/"o", comparar dos campos entre sí,
   eliminar un registro con tu propia condición), arma en **Condicionales**.

## 6. Testing de hoy: negocio nuevo + prueba premium, hallazgo encontrado y corregido

Se probó de punta a punta, en una cuenta de prueba 100% nueva (sin ningún dato) simulando un
negocio que recién activa su mes de prueba: `Inicio` vacío solo ofrece "Subir Excel" — para crear un
módulo sin Excel hay que ir directo a `/dashboard/modulos/nuevo` (no hay un link visible desde el
Inicio vacío, ver nota abajo). Ahí, **todas** las plantillas de rubro (Delivery, Reservas, Órdenes de
servicio...) aparecen con 🔒 hasta activar la prueba gratis — un clic en "Activar prueba gratis" las
desbloquea al instante, sin pedir tarjeta.

Se creó un módulo "Delivery / pedidos a domicilio" (el sistema le enlazó su Producto solo a un
catálogo "Servicios" nuevo, porque la empresa todavía no tenía ningún Stock ni Menú real — esto es
el comportamiento esperado, no un bug) y se activaron 6 automatizaciones generales desde la interfaz,
una por una, confirmando en cada caso que la regla quedó bien guardada y que crear un registro real
no rompía nada con las 6 reglas corriendo a la vez.

**Hallazgo real encontrado y corregido**: la tarjeta "Ajustar Stock automáticamente" se dejaba
activar en ese mismo Delivery aunque su Producto estuviera enlazado a "Servicios" (que no es un
Stock ni un Menú) — quedaba marcada "Activa" para siempre sin ajustar ningún Stock de verdad
(confirmado: el registro de Servicios no cambiaba tras la venta). La pantalla "Condicionales" ya
tenía el chequeo correcto para esto (verificaba contra el módulo real al que apunta el enlace); la
pantalla "Automatizaciones" tenía su propio chequeo, más simple, que solo miraba "¿hay un enlace?"
sin importar a qué apunta. Se corrigió para que las dos pantallas (y la API que usa la app nativa de
Android) usen exactamente el mismo chequeo — confirmado en vivo: ahora la tarjeta muestra
correctamente "No disponible" en ese caso, y sigue mostrando "Activar"/ajustando el Stock bien en un
caso real (Producto enlazado a un Stock de verdad, probado con una venta real que bajó la Cantidad
de 10 a 9).

También se corrigió el texto de ayuda de "Completar Cliente si queda vacío" (ver sección 4) para que
ya no mande a la trampa de reclasificar el módulo como Ventas sin advertirlo.

Nota aparte, no es un bug: desde un negocio recién creado (0 módulos), `Inicio` no muestra ningún
link directo al asistente "Agregar módulo" sin pasar por "Subir Excel" primero — hay que conocer la
ruta `/dashboard/modulos/nuevo` o ya tener un módulo para que aparezca el botón en el menú. Queda
como posible mejora de UX a futuro, no se tocó en esta sesión.
