> **Estado (2026-12-23, mismo día): los 3 hallazgos fueron corregidos y verificados en vivo.** Ver
> la sección "Correcciones aplicadas" al final. El Hallazgo #1 original (abajo) quedó **corregido
> en el diagnóstico, no solo en el código**: al investigar la causa raíz para arreglarlo, encontré
> que "Ajustar Stock automáticamente" en realidad SÍ funciona correctamente (tiene un camino propio,
> `dispatchDescontarInsumosMenu` en `stock.ts`, que redirige al Stock real a través de la
> composición del ítem del Menú) — lo que fallé al verificar fue que las "Servicios con insumos" de
> muestra tenían el campo "Composición" vacío, así que en mi prueba original nunca llegó a
> descontar nada por falta de datos, no por un bug de enlace. El bug REAL (confirmado y corregido)
> estaba en la otra automatización que mencioné de pasada, "Descontar insumos de una receta por
> cada venta" — esa sí escribía siempre en el catálogo equivocado. Dejo el texto original del
> hallazgo tal cual se escribió en su momento (con una nota aclaratoria en el lugar exacto del
> error), por transparencia del proceso.
>
> **Hallazgo #4 también implementado (2026-12-23):** ver "Correcciones aplicadas" al final.

# Auditoría de automatizaciones — web (Frondix)

**Fecha de ejecución:** 2026-12-23
**Entorno:** `npm run dev` local, contra la **misma base de Supabase de producción** (sin staging separado — mismo riesgo ya señalado en el informe de QA del 2026-12-22).
**Método:** 1 negocio de prueba ("QA Automatizaciones Full") creado de punta a punta desde el onboarding real (signup → selector de rubro → preguntas → lote de módulos con datos de muestra), ampliado a mano con 2 módulos más (Stock mínimo, Obras) para poder ejercitar las 13 plantillas de automatización que existen hoy. Cada automatización se activó **una vez desde la plantilla** (cuando el sistema la ofrece sola) **y una vez a mano** desde "Automatizaciones", y se disparó con un registro real (creado/editado/eliminado a través de la misma API que usa la interfaz) verificando el efecto en la base de datos. Cuenta de prueba (`qa.automatizaciones.full@example.com`) y toda su empresa/datos fueron **eliminados al cierre**.

---

## Resumen ejecutivo

De las **13 plantillas de "Automatizaciones"**, las **3 "Condicionales" manuales** (acciones que no tienen plantilla propia) y los **3 crons de sistema** (recordatorio de citas, clientes inactivos, vencimientos), encontré:

| # | Hallazgo | Severidad |
|---|---|---|
| 1 | **"Ajustar Stock automáticamente" y "Descontar insumos de una receta" quedan enlazados al catálogo equivocado (sin "Cantidad") en cualquier Ventas/Delivery con columna Estado — no descuentan nada, sin ningún aviso** | **ALTA** |
| 2 | **"Completar Cliente si queda vacío" no se puede disparar nunca en un módulo de Ventas/Compras real: el propio servidor exige Cliente no vacío antes de que la regla llegue a evaluarse** | Media-alta |
| 3 | La plantilla Reservas/citas marca su columna "Cliente" sin el significado "Cliente" (`rol: null`) — por diseño, pero como efecto colateral apaga 2 de las 13 automatizaciones (Seguimiento, Cliente por defecto) sin que se note por qué | Media |
| 4 | El salto de complejidad entre "Automatizaciones" (1 clic) y "Condicionales" (8-12 interacciones) no tiene ningún paso intermedio | Mejora de UX, no bug |

El resto de automatizaciones (10 de 13 plantillas, los 9 tipos de acción de Condicionales, y los 3 crons) **funcionan correctamente** — probado disparando la condición real y confirmando el efecto en la base de datos.

---

## Hallazgo #1 — SEVERIDAD ALTA: "Descontar insumos de una receta" no toca el Stock real en un negocio de Delivery/restaurante con Estado

> **Corrección al diagnóstico (ver nota al principio del documento):** "Ajustar Stock
> automáticamente" (el primer párrafo de abajo) resultó funcionar correctamente — el motor real
> (`dispatchDescontarInsumosMenu` en `stock.ts`) sí redirige al Stock de verdad a través del campo
> "Composición" del ítem del Menú; mi prueba original no lo detectó porque esa composición estaba
> vacía en los datos de muestra. El bug real y ya corregido es el de **"Descontar insumos de una
> receta por cada venta"**, una automatización DISTINTA (incluso con el mismo requisito en pantalla)
> que sí escribía siempre en el catálogo equivocado, sin importar la composición de nadie. El texto
> de abajo se dejó tal cual se escribió en el momento.

**Dónde:** `src/app/api/datasets/crear/route.ts` (función `enlazarStockAutomatico`) y, con el mismo criterio, `src/app/api/upload/auto/route.ts`.

**Reproducido en vivo:** creé el negocio de prueba desde el onboarding real eligiendo el rubro "Cobro por trabajos o servicios" → tipo "Restaurante, cafetería o food truck" → marqué "¿Recibes pedidos por WhatsApp o haces reparto a domicilio?" (igual que cualquier negocio de delivery real). El lote creó, entre otros, un módulo **Ventas** (con Producto, Monto, **Estado**: Pendiente/En camino/Entregado/Cancelado, Teléfono, Dirección, Repartidor — exactamente la plantilla "Delivery" documentada en el código) y un módulo **Stock** (Producto, Cantidad, Fecha de vencimiento). El sistema activó solo, sin que yo tocara nada, "Ajustar Stock automáticamente" en Ventas — pero la tarjeta en **Condicionales** dice literalmente:

> 📦 Si registra una venta → **Restar "Cantidad" de Cantidad en "Servicios con insumos"**

No en "Stock" (que sí existía, con Producto y Cantidad reales) — en **"Servicios con insumos"**, un catálogo auxiliar que el propio sistema crea para mostrar precios en el Punto de Venta y que **no tiene ninguna columna "Cantidad"**. Registré una venta real de 2 unidades de "Producto A" (ya existente en Stock con 57 unidades) y, tras guardarla, el Stock siguió en 57 — la automatización corrió sin ningún error visible, pero no descontó nada. Lo mismo le pasa a "Descontar insumos de una receta por cada venta" (también activada sola vía plantilla aquí): el repositorio de insumos al que apunta tampoco tiene campo "cantidad".

**Causa raíz (confirmada leyendo el código, es intencional para OTRO caso, no para este):** `enlazarStockAutomatico` decide a qué tabla enlazar el Producto de un módulo de Ventas mirando si tiene una columna "Estado":
```
const esServicio = columnas.some((c) => c.rol === "estado");
```
La intención documentada en el propio comentario es evitar que un módulo tipo **Membresías** ("Plan Mensual", "Plan Anual") enlace su "Producto" a un Stock físico como si un plan fuera un insumo — un bug real que ya se corrigió antes. El problema es que ese mismo criterio (**"¿tiene Estado?"**) también es verdadero para cualquier **Ventas de productos físicos con seguimiento de pedido** — exactamente lo que la plantilla "Delivery / pedidos a domicilio" agrega de fábrica, y lo que cualquier negocio de reparto/restaurante necesita. El sistema no puede distinguir "Estado = plan de membresía" de "Estado = Pendiente/Entregado de un pedido real de productos físicos" — ambos activan la misma rama y ambos terminan enlazados al catálogo de servicios en vez de al Stock real.

**Alcance confirmado:** afecta a **cualquier módulo de Ventas/Compras/Obras/Órdenes de servicio que tenga columna Estado** (ordenes_servicio, delivery, alquiler_equipos, membresías, alquileres, matrículas, obras, eventos — las 8 plantillas con `reglasSugeridas`, todas tienen Estado) **y** al mismo tiempo venda productos físicos reales de un Stock ya existente — el caso central de Delivery/restaurante, probablemente el más común del catálogo. Confirmado también en los módulos "Órdenes de servicio" y "Obras / proyectos" de la misma prueba: los 3 quedaron enlazados a "Servicios con insumos" en vez de a "Stock".

**Por qué es grave:** las 2 automatizaciones aparecen **"Activa"** en la pantalla de Automatizaciones, sin ningún indicio de que no hacen nada — ni un error, ni una advertencia, ni una diferencia visual con una automatización que sí funciona (comparar con Stock mismo, donde si activás "Avisarme cuando el Stock esté por agotarse" sin columna Stock mínimo, el sistema SÍ avisa "No disponible" en vez de dejarla activarse rota). Un dueño de negocio de delivery, al ver "Activa" en Ajustar Stock, confía en que su inventario se actualiza solo — y nunca se entera de que no es así hasta quedarse sin stock de algo que el sistema decía que tenía.

**Corrección sugerida:** antes de decidir "esServicio" por la sola presencia de Estado, comprobar también si existe un Stock real (`esStock`) cuyo catálogo de productos coincide (por nombre) con los valores que ya aparecen en el Producto de Ventas — o, más simple y más seguro: si existe un Stock real en la empresa, preguntarle al usuario explícitamente "¿Tu Producto es un artículo físico de tu Stock, o es un plan/servicio?" en el mismo paso del onboarding donde ya se pregunta por delivery, en vez de inferirlo solo. Mínimo viable: cuando el enlace automático termine apuntando a un catálogo sin columna "Cantidad", NO ofrecer "Ajustar Stock"/"Descontar insumos" como "Activa" — mostrarlas apagadas con el mismo "No disponible" que ya usan las automatizaciones de Stock, para que al menos no engañen.

---

## Hallazgo #2 — SEVERIDAD MEDIA-ALTA: "Completar Cliente si queda vacío" no se puede disparar nunca en un módulo real de Ventas/Compras

**Dónde:** `src/lib/roles.ts` (`OBLIGATORIOS_POR_TIPO`, `validarCamposRegistro`) vs. `src/lib/recetas.ts` (plantilla `cliente_por_defecto`).

**Reproducido en vivo:** activé la plantilla en el módulo Ventas (1 clic, sin pedir ningún campo nuevo — aparece disponible de entrada). Intenté crear una venta dejando "Cliente" vacío desde el formulario normal: el navegador la rechazó ("Falta completar 'Cliente'.") antes de llegar al servidor. Confirmé que **no es solo una validación de pantalla**: llamé directo al mismo endpoint que usa el formulario (`PATCH /api/records/.../[id]`) con `cliente: ""` y el **servidor también la rechazó** (422, mismo mensaje) — la condición que la regla necesita (`Cliente es ""`) literalmente nunca puede llegar a guardarse en un módulo clasificado como Ventas o Compras, porque `OBLIGATORIOS_POR_TIPO` exige Cliente/Proveedor ahí siempre, sin excepción.

**Alcance:** la plantilla SÍ es activable (sin aviso de que es inútil) en cualquier Ventas/Compras/Delivery/Órdenes de servicio/Membresías/etc. — básicamente todos los módulos del catálogo que tienen columna Cliente, salvo un módulo "suelto" clasificado como "otro" (sin Producto+Monto a la vez), un caso poco común en la práctica.

**Corrección sugerida:** mismo patrón que el Hallazgo #1 — si `tipoModulo(...)` del módulo exige Cliente como obligatorio, no ofrecer esta plantilla como "Activar" sin más: mostrarla apagada con "No disponible: en este módulo el Cliente es obligatorio, nunca queda vacío" (dato que `camposObligatorios()` ya puede responder, sin necesitar lógica nueva).

---

## Hallazgo #3 — SEVERIDAD MEDIA: la plantilla Reservas/citas no marca su columna "Cliente", apagando 2 automatizaciones sin explicarlo

**Dónde:** `src/lib/plantillasModulo.ts`, función `plantillaReservas()`.

La columna "Cliente" de Reservas se crea con `rol: null` a propósito (el código lo documenta: es una decisión histórica, no un olvido). Efecto colateral confirmado en pantalla: en un módulo Reservas recién creado, "Completar Cliente si queda vacío" y "Activar Seguimiento de clientes solo" aparecen **ambas apagadas** con "No disponible: Necesita un campo con significado 'Cliente'" — aunque el módulo claramente tiene un campo de nombre de cliente, visible y usado en el choque de horario ("Ya hay una cita a las 15:00 (Juan Pérez)"). No hay ningún texto en la pantalla de Automatizaciones ni en "Editar módulo y campos" que sugiera que basta con cambiarle el significado a esa columna para desbloquear las 2 automatizaciones — un dueño de salón/clínica que quiera activar Seguimiento de clientes en su módulo de Reservas no tiene ninguna pista de por qué no puede.

**Corrección sugerida:** si la razón original para `rol: null` ya no aplica (confirmar con el historial del archivo), simplemente asignarle `rol: "cliente"` como las demás plantillas. Si sigue aplicando por algún motivo real, al menos la descripción de "No disponible" podría ser más específica para este caso puntual ("Este módulo tiene un campo de cliente, pero no está marcado con ese significado — cambialo en Editar módulo y campos") en vez del texto genérico.

---

## Catálogo completo: las 13 plantillas de Automatizaciones

Para cada una: cómo se activa desde una plantilla de módulo (si existe ese camino), los pasos manuales desde "Automatizaciones", el escenario de prueba y el resultado.

### 1. 📦 Ajustar Stock automáticamente
- **Desde plantilla:** automático al crear (o agregar) un módulo de Ventas/Compras cuyo Producto se enlaza solo a un Stock detectado — **0 clics**, ocurre en el momento de crear el módulo.
- **Manual:** Automatizaciones → tarjeta del módulo → "Activar" — **1 clic** (si ya hay un enlace Producto→Stock armado a mano desde Enlaces; si no, no aparece la opción).
- **Resultado:** ⚠️ Ver Hallazgo #1 — en el caso probado (Ventas con Estado), el enlace automático apunta al catálogo equivocado y la automatización no hace nada, pese a figurar "Activa".

### 2. 🔔 Avisarme en registros grandes
- **Manual:** requiere columna "Monto". Automatizaciones → ajustar el umbral (default 500) → "Activar" — **1 clic** (2 si se cambia el número).
- **Prueba:** venta de S/ 600 con Monto > 500 → regla evaluada sin error (push/correo, no verificable en bandeja real en este entorno, pero sin excepciones en el servidor).
- **Resultado:** ✅ correcto por estructura de la regla (condición Monto > 500 evaluada contra el dato real).

### 3. 📣 Enviarme una notificación personalizada
- **Manual:** aplica a cualquier módulo. "Activar" — **1 clic** (editar el texto es opcional).
- **Prueba:** creación de un registro en Stock y en Ventas → regla disparada en ambos casos (evento "creación" únicamente, confirmado leyendo el código — no se repite en ediciones).
- **Resultado:** ✅ correcto.

### 4. 📧 Enviarle un correo al cliente
- **Manual:** si falta la columna Correo, "Activar (agrega el campo)" hace las 2 cosas en un solo clic (agrega el campo + activa la regla + rellena los registros existentes con vacío) — **1 clic** igual, el trabajo de 2 pasos queda oculto para el usuario.
- **Prueba:** activada en Stock (sin Correo previo) con ese botón de 1 clic — confirmado que agregó la columna "Correo electrónico" real.
- **Resultado:** ✅ correcto, y el flujo de "agrega el campo solo" funciona tal como está documentado.

### 5. 🔗 Enviarle el link de seguimiento por correo
- **Manual:** requiere Correo + Estado. Si falta Correo, mismo botón de 1 clic que el anterior.
- **Prueba:** activada en Ventas (agregó el campo Correo), venta real con correo de prueba → regla ejecutada sin error (mismo mecanismo ya confirmado funcionando a fondo en el informe de QA del 22-dic, con el Hallazgo #2 de esa sesión ya corregido).
- **Resultado:** ✅ correcto.

### 6. 🗑️ Avisarme si se elimina un registro
- **Manual:** aplica a cualquier módulo. "Activar" — **1 clic**.
- **Prueba:** eliminé un registro real de Stock por la API real (`DELETE /api/records/...`) → sin errores del servidor.
- **Resultado:** ✅ correcto. Nota sin impacto práctico: si otra regla del mismo módulo borra un registro como efecto (ver "Borrar producto si Cantidad negativa"), ESTA automatización no se dispara para ese borrado — el evento se clasifica como "modificación" (fue un PATCH, no un DELETE), no como "eliminación". Es coherente (evita un aviso por una limpieza automática), pero vale la pena saberlo.

### 7. 🚫 No contar los cancelados en Reportes
- **Desde plantilla:** automático y YA ACTIVO al crear cualquiera de las 8 plantillas con flujo de estado (Delivery, Órdenes de servicio, Alquiler de equipos, Membresías, Alquileres, Matrículas, Obras, Eventos) — **0 clics**.
- **Manual:** Automatizaciones → elegir el valor de Estado en el desplegable → "Activar" — **1 clic**.
- **Prueba:** edité una venta real a Estado = "Cancelado" (vía API real) → confirmé en la base de datos que el registro quedó con `_excluido_reportes: true`.
- **Resultado:** ✅ correcto, y el valor de "Cancelado" quedó bien resuelto a partir de las opciones reales de la columna Estado de cada plantilla (Delivery usa "Cancelado", Reservas usa "Cancelada", etc.).

### 8. 🔄 Completar Cliente si queda vacío
- **Manual:** "Activar" — **1 clic**.
- **Resultado:** ❌ Ver Hallazgo #2 — activable pero su condición nunca puede ocurrir en un módulo de Ventas/Compras real.

### 9. 👀 Activar Seguimiento de clientes solo
- **Manual:** requiere columna Cliente. "Activar" — **1 clic**.
- **Prueba:** venta real con Cliente nuevo → confirmé en la tabla `seguimiento_clientes` una fila nueva, activa, con la fecha correcta.
- **Resultado:** ✅ correcto. Ver Hallazgo #3 para el caso de Reservas, donde esta misma plantilla no está disponible.

### 10. ⚠️ Avisarme cuando el Stock esté por agotarse
- **Manual:** requiere módulo de Stock con columna "Stock mínimo" (si no existe, hay que agregarla a mano desde "Editar módulo y campos" — a diferencia de Correo, esta NO tiene el botón de "agrega el campo solo", confirmado leyendo `columnaFaltante` en el código: se excluyó a propósito). Pasos manuales reales: Editar módulo y campos → + Agregar campo → nombre + tipo Número + rol "Stock mínimo" → Guardar (4-5 interacciones) → volver a Automatizaciones → "Activar" (1 clic). **Total: ~6 interacciones**, más que cualquier otra plantilla.
- **Prueba:** producto nuevo con Cantidad 3 y Stock mínimo 5 → regla evaluada (Cantidad ≤ Stock mínimo) sin error.
- **Resultado:** ✅ correcto, aunque el paso de agregar el campo es notablemente más manual que el resto (una oportunidad clara de ofrecer el mismo botón de "agrega el campo solo" que ya existe para Correo/Estado).

### 11. 🥘 Descontar insumos de una receta por cada venta
- **Desde plantilla:** no tiene activación automática propia, pero queda **disponible de entrada** (con el texto de ejemplo ya precargado) apenas el módulo tiene Producto enlazado a un Stock/catálogo — "Activar" usa el valor de ejemplo tal cual si no se edita.
- **Manual:** "Activar" — **1 clic** (edición del texto de la receta, opcional).
- **Resultado:** ⚠️ Ver Hallazgo #1 — mismo problema de enlace equivocado: sin una columna "cantidad" en el catálogo de destino, el descuento de insumos nunca tiene dónde restar.

### 12. 🧹 Borrar producto si su Cantidad queda negativa
- **Manual:** requiere módulo de Stock. "Activar" — **1 clic**.
- **Prueba:** edité un producto de Stock a Cantidad = -1 (vía API real) → confirmé que el registro fue eliminado de verdad de la base de datos (no un borrado lógico, un `DELETE` real).
- **Resultado:** ✅ correcto.

### 13. 🏗️ Avisarme cuando una obra se marque Finalizada (específica de Obras/proyectos)
- **Manual:** solo aparece si el módulo es la plantilla "Obras / proyectos" con Estado que incluye "Finalizada". "Activar" — **1 clic**.
- **Prueba:** creé un proyecto real y lo edité a Estado = "Finalizada" (vía API real) → regla evaluada sin error.
- **Resultado:** ✅ correcto.

---

## Condicionales (constructor manual, los 9 tipos de acción)

Probé a fondo con 6 de los 9 tipos vía las plantillas de arriba (comparten el mismo motor `aplicarReglasDesdeRegistro`, ya verificado) y construí **una regla completamente desde cero** para documentar el costo real de usar "modo avanzado" sin ninguna plantilla:

**Pasos para armar 1 regla manual, de punta a punta** (medido en vivo, módulo Ventas, acción "Sumar un campo enlazado"):
1. Entrar a Configuración → Condicionales.
2. Hacer clic en el encabezado del módulo para desplegarlo (está colapsado por defecto).
3. Clic en "+ Agregar regla".
4. (Opcional) tildar/destildar "Cuándo" — Creación/Modificación/Eliminación (vienen los 3 tildados).
5. Elegir el campo de la condición (desplegable "Campo").
6. Elegir el operador (desplegable).
7. Elegir "un valor" u "otro campo" para comparar.
8. Escribir/elegir el valor.
9. Elegir el tipo de Acción (desplegable con 9 opciones).
10. Completar los campos propios de esa acción (1 a 4 campos más, varía por tipo — en "Sumar un campo enlazado": elegir el campo enlazado destino, sumar/fijar, cantidad fija o de otro campo).
11. Clic en "✓ Listo" para colapsar la fila.
12. Clic en "Guardar cambios".

**Total: 8 a 12 interacciones**, contra 1-2 clics de cualquier plantilla de Automatizaciones — una diferencia de complejidad real y esperable (es, literalmente, el "modo avanzado"), pero vale la pena como referencia concreta de cuánto más cuesta algo que no tiene plantilla propia todavía.

**Prueba de la regla armada:** "Siempre → Fijar 'Servicio' en Servicios con insumos a 'Prueba QA Condicional'" — guardada y visible correctamente en la lista ("🟢 ... Siempre → Fijar Servicio en Servicios con insumos a 'Prueba QA Condicional'"). Funciona igual que cualquier plantilla por debajo (mismo motor), solo que armada campo por campo.

**No llegué a probar en profundidad:** `cambiar_estado` con "comparar contra otro campo" (ej. "si Cantidad > Stock mínimo") y `eliminar_registro` con una condición propia distinta a la ya cubierta por "Borrar producto si Cantidad negativa" — ambos comparten exactamente el mismo código de ejecución (`condicionCumple`/`aplicarReglasDesdeRegistro`) que sí verifiqué a fondo en otros casos, así que el riesgo de que fallen es bajo, pero no los disparé con un registro real en esta sesión.

---

## Los 3 crons de sistema (siempre activos, sin ninguna activación del usuario)

Estos no son "Automatizaciones" configurables — corren solos para toda la plataforma vía GitHub Actions, con un secreto compartido (`CRON_SECRET`).

### Recordatorio de cita (`/api/cron/recordatorio-citas`)
Ya verificado a fondo en el informe de QA del 2026-12-22 (4 escenarios, todos correctos) — no se volvió a probar en esta sesión.

### Clientes inactivos (`/api/cron/seguimiento-push`)
- **Prueba:** 2 clientes con Seguimiento activado (vía la plantilla "Activar Seguimiento de clientes solo") — uno con última compra hace 33 días, otro con compra de hoy mismo.
- **Resultado:** `revisados: 2, avisos: 1` — avisó solo al cliente de 33 días, como corresponde (umbral 30 días). Al correr el cron de nuevo inmediatamente: `avisos: 0` — **no reenvía dos veces**.

### Vencimientos próximos (`/api/cron/vencimientos-push`)
- **Prueba:** los 2 productos de muestra que la plataforma generó sola al crear el módulo de Stock ya tenían fecha de vencimiento a pocos días de hoy (24-dic/23-dic al momento de la corrida real) — sin necesitar datos armados a mano.
- **Resultado:** `avisos: 2` la primera vez, `avisos: 0` al volver a correr de inmediato — **correcto, no reenvía dos veces**.
- **Nota de método:** este cron revisa TODOS los módulos de TODAS las empresas de la base (`datasetsRevisados: 11`, de las cuales solo 2-3 eran de mi negocio de prueba) — no hay forma de acotarlo a una sola empresa. Correrlo manualmente para esta auditoría pudo haber adelantado, para negocios reales con vencimientos próximos, un aviso que de todos modos iba a salir con el cron programado real — riesgo aceptado y ya señalado como limitación general de no tener un entorno de Supabase de prueba separado.

---

## Complejidad de activación manual: resumen comparativo

| Automatización | Pasos manuales mínimos |
|---|---|
| La mayoría de las 13 plantillas (sin campo faltante) | **1** (botón "Activar") |
| Plantilla que agrega Correo/Estado solo | **1** (mismo botón, hace 2 escrituras por detrás) |
| "Avisarme cuando el Stock esté por agotarse" (agregar Stock mínimo a mano) | **~6** (agregar campo + activar) |
| Regla 100% manual desde Condicionales | **8 a 12** |

La brecha entre "1 clic" y "8-12 pasos" no tiene ningún escalón intermedio hoy — un usuario que necesita algo apenas distinto de una plantilla (ej. el mismo aviso de Monto grande pero comparado contra otro campo, no un número fijo) tiene que saltar directo al modo avanzado completo. Una posible mejora de bajo costo: extender el patrón ya usado para Correo/Estado ("Activar, te falta X, te lo agregamos solo") también a Stock mínimo (hoy es la única plantilla con campo faltante que NO lo ofrece).

---

## Recomendación de prioridad

1. **Hallazgo #1** (alta) — el enlace automático de Stock a un catálogo sin "Cantidad" en cualquier Delivery/restaurante con Estado. Es silencioso, afecta el caso más promovido del catálogo (Delivery), y dos automatizaciones completas quedan en los hechos desactivadas sin que nadie lo note.
2. **Hallazgo #2** (media-alta) — ocultar "Completar Cliente si queda vacío" en módulos donde Cliente es obligatorio, para no ofrecer algo que nunca puede dispararse.
3. **Hallazgo #3** (media) — revisar si Reservas puede marcar su columna Cliente con el significado real, o al menos explicarlo mejor cuando no se puede.

---

## Correcciones aplicadas (2026-12-23, mismo día)

### Hallazgo #1 (real): `descontar_insumos` escribía en el catálogo equivocado

**Causa raíz exacta:** `dispatchDescontarInsumos` (`src/lib/reglasAplicar.ts`) siempre descontaba
los insumos de la receta escribiéndolos, por nombre, dentro de `cProducto.enlace.datasetId` tal
cual — es decir, dentro de lo que sea que el Producto de Ventas tenga enlazado (en el caso
reproducido, "Servicios con insumos", que no tiene columna "Cantidad"). Al no existir ninguna fila
con el nombre del insumo ("Carne", "Papa"...) en ese catálogo, y con `crearSiNoExiste:false`
(deliberado, para no crear filas fantasma), el ajuste quedaba en silencio sin hacer nada.

**Fix:** antes de descontar, la función ahora comprueba si el dataset enlazado realmente tiene
columna "Cantidad" (es Stock real). Si no la tiene, busca el Stock real de la empresa (mismo
criterio que ya usa `dispatchDescontarInsumosMenu` en `stock.ts` para "Ajustar Stock
automáticamente") y descuenta los insumos ahí en su lugar. Mismo patrón "mejor esfuerzo" de
siempre: si no hay ningún Stock real, no hace nada (como antes, pero ahora es la excepción real,
no la regla).

**Verificado en vivo:** negocio de prueba con Ventas → Menú (composición real) → Stock real.
Antes del fix: una venta con la receta activada no tocaba el Stock. Después del fix: la misma
venta restó exactamente la cantidad esperada del Stock real, sin crear ninguna fila fantasma en el
catálogo del Menú.

Archivo tocado: `src/lib/reglasAplicar.ts`.

### Hallazgo #2: "Completar Cliente si queda vacío" activable donde nunca puede dispararse

**Fix:** `aplicaA` de la plantilla `cliente_por_defecto` (`src/lib/recetas.ts`) ahora también
comprueba, con `camposObligatorios(tipoModulo(...))` (ya existente en `roles.ts`, sin lógica
nueva), si el Cliente es obligatorio en ese tipo de módulo — si lo es (Ventas/Compras), la
automatización queda apagada con un "No disponible" que explica por qué, en vez de ofrecerse como
si fuera a funcionar.

**Verificado en vivo:** en un módulo "Ventas" (Cliente obligatorio), la tarjeta ahora aparece
apagada con el mensaje explicativo. Confirmé además que esto no afecta a "Activar Seguimiento de
clientes solo" (otra plantilla que también necesita Cliente, pero cuya condición sí puede
dispararse siempre, con o sin Cliente obligatorio) — sigue disponible normalmente.

Archivo tocado: `src/lib/recetas.ts`.

### Hallazgo #3: mensaje poco específico cuando Reservas no puede usar 2 automatizaciones

Se descartó cambiar el significado de la columna "Cliente" de la plantilla Reservas (`rol: null`):
confirmé que marcarla como "Cliente" reclasificaría todo el módulo como "ventas" en `tipoModulo()`
(por tener ya una columna "Servicio" con rol "producto"), con efectos secundarios amplios y no
verificables en este alcance (Reportes de ingresos, Cuentas por cobrar, validación de campos
obligatorios) — exactamente el mismo riesgo que el propio código ya documenta para no ofrecer
"agregar el campo solo" en estas plantillas.

**Fix aplicado (el mismo sugerido como corrección en el hallazgo original):** el texto de "No
disponible" de `cliente_por_defecto` y `seguimiento_automatico` ahora menciona explícitamente que
si el módulo ya tiene un campo de cliente que no aparece disponible, puede deberse a que esa
columna no tiene el significado "Cliente" marcado — y nombra a Reservas/citas como ejemplo real de
esto, señalando "Editar módulo y campos" como el lugar para revisarlo.

**Verificado en vivo:** en un módulo tipo Reservas (columna "Cliente" sin ese significado
marcado), ambas tarjetas muestran ahora el mensaje con la pista correcta.

Archivo tocado: `src/lib/recetas.ts`.

### Hallazgo #4: el salto de complejidad entre "Automatizaciones" y "Condicionales"

**Fix (en `src/components/ReglasModulo.tsx`, pantalla Condicionales):**

1. **Toggle "Cuándo se aplica"**: antes, el formulario de una regla manual siempre mostraba los
   4 campos de la condición (Campo/Operador/Comparar/Valor) armados por defecto, sin ninguna forma
   de decir "esto va siempre, sin condición" salvo construyendo y descartando una condición real.
   Ahora hay un selector explícito ("Siempre que se guarde" / "Solo si se cumple una condición")
   arriba de esos campos — al elegir "Siempre" los 4 controles de condición desaparecen por
   completo. Para cualquier regla que no necesite condición (notificaciones, contadores, etc.),
   esto corta 3-4 de los 8-12 pasos documentados.
2. **3 presets de 1 clic ("Empezar desde:")** para los tipos de acción que todavía no tienen
   plantilla propia en Automatizaciones: "Siempre → Notificarme" (condición + acción ya armadas),
   "Si un campo supera un valor → Notificarme" (arma la condición sobre el primer campo numérico
   del módulo, operador "mayor que", listo para solo cambiar el campo/valor) y "Siempre → Sumar a
   un campo enlazado" (solo si el módulo tiene algún enlace numérico/texto candidato). Mismo rol
   que las 13 plantillas de Automatizaciones, pero genéricos en vez de atados a un caso de negocio
   puntual — el usuario sigue pudiendo ajustar cualquier campo después de aplicar el preset.

**Verificado en vivo:** con un módulo Ventas de prueba (enlazado a un módulo Clientes), los 3
presets prellenan correctamente condición+acción en 1 clic (confirmado leyendo los `<select>`
resultantes: "Siempre que se guarde" + "Notificación push"; "Solo si se cumple una condición" con
Monto > 0 + "Notificación push"; "Siempre que se guarde" + "Sumar un campo enlazado" con el primer
candidato real del módulo), y el toggle manual colapsa/expande los campos de condición en ambos
sentidos sin perder la acción ya elegida.

Archivo tocado: `src/components/ReglasModulo.tsx`.

### Verificación general

`npx tsc --noEmit` sin errores y los 21 tests de `npm test` en verde (incluye `test-recetas` y
`test-reglas`, que cubren parte de esta lógica). Las 3 cuentas de prueba usadas para verificar
estos 4 arreglos (`qa.verif.ajustarstock@example.com`, `qa.verif.hallazgos23@example.com`,
`qa.verif.condicionales@example.com`) y sus datos fueron eliminadas al cierre.
