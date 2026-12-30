# Caso: un vendedor que solo quiere usar Frondix como gestor de clientes

Para alguien que no vende productos con inventario (un vendedor independiente,
un corredor, un freelance con cartera propia) y solo quiere tener ordenado en
qué anda cada prospecto/cliente, quién lo está llevando y qué se habló con
cada uno — sin subir ningún Excel ni crear ningún módulo.

## Lo que ya soportaba Frondix (verificado, sin cambios de código)

El Pipeline (`/dashboard/pipeline`) funciona con **cero módulos creados**:
`pipelineCompleto()` solo junta 2 fuentes — clientes que vienen de un módulo de
Ventas (si no hay ninguno, esa parte simplemente devuelve vacío) y prospectos
cargados a mano en `etapas_cliente`. No pide plan activo ni ningún Excel.

### Paso a paso real

1. **Crear la cuenta.** El dashboard vacío solo muestra "Subir Excel" — se
   ignora, no hace falta.
2. Ir directo a **Pipeline** (menú "Seguimiento" → Pipeline en la barra
   lateral). Entra vacío, sin pedir nada más.
3. **"+ Nuevo prospecto"** por cada contacto: nombre y, opcional, teléfono.
   Cae en la columna "Prospecto".
4. Mover la tarjeta de etapa (arrastrando, o con las flechas ←/→) a medida que
   avanza la conversación: Prospecto → Contactado → Negociación → Cliente, o
   Perdido si no prosperó.
5. **Tocar el nombre de la tarjeta** abre su Ficha de cliente
   (`/dashboard/clientes/<nombre>`): ahí se dejan **notas de texto libre**
   ("le interesa el plan X", "llamar la próxima semana", etc.) y se ve su
   historial de compras real si alguna vez compró algo (para este perfil,
   normalmente vacío, y no es un problema).

### Un detalle importante para no confundirse

Hay **dos botones distintos** para agregar un cliente a mano, y no hacen lo
mismo:

- **"+ Nuevo prospecto" dentro de Pipeline** → lo correcto para este caso.
  Cae en la etapa "Prospecto".
- **"+ Nuevo cliente" en Historial** (`/dashboard/clientes/nuevo`) → guarda en
  una tabla distinta (`clientes_manual`) que no tiene etapa — si ese mismo
  nombre después aparece en el Pipeline, cae directo en la columna "Cliente"
  por defecto, no en "Prospecto". Para seguir el embudo completo, usar
  siempre el botón de Pipeline.

### Qué NO hace falta activar

- Ningún Excel.
- Ningún módulo de Ventas/Compras/Stock.
- La prueba gratis/plan pago — el Pipeline en sí es gratis, sin esa gate.

## Lo nuevo de hoy: asignar cada cliente a un vendedor del equipo

Si el negocio tiene más de una persona vendiendo, ahora cada tarjeta del
Pipeline tiene un selector para asignarla a un miembro del equipo, y arriba
aparece un filtro "Ver solo de: <vendedor>" para que cada quien vea su propia
cartera sin tocar la de los demás.

- El selector y el filtro solo aparecen si la empresa ya tiene **2 o más
  miembros** (invitados desde `/dashboard/team`) — con una sola persona no
  tendría sentido mostrarlo.
- **Invitar más gente al equipo es parte del plan pago** (el plan gratis es
  de 1 solo usuario) — eso no cambió, sigue siendo requisito para que esta
  parte tenga sentido.
- Solo dueño/admin/miembro pueden asignar (mismo permiso que ya tenía el
  resto del Pipeline); los roles "vendedor"/"mozo" siguen sin acceso a esta
  pantalla, sin cambios ahí.

### ⚠️ Pendiente antes de usar esto: correr la migración 49

El código ya está listo y compila (`npx tsc --noEmit` limpio), pero la
columna nueva (`vendedor_id` en `etapas_cliente`) todavía no existe en la
base de datos real. **Hay que correr esto una vez en Supabase > SQL Editor
antes de desplegar**, si no, el Pipeline entero se rompe para todos
(la consulta pide una columna que no existe):

```sql
alter table etapas_cliente add column if not exists vendedor_id uuid references auth.users(id) on delete set null;
```

Archivo: `supabase/migracion-49-vendedor-asignado.sql`.

## Archivos tocados

- `supabase/migracion-49-vendedor-asignado.sql` (nuevo)
- `src/lib/equipo.ts` (nuevo — helper para listar el equipo con su email)
- `src/lib/pipeline.ts` — agrega `vendedorId` a cada tarjeta
- `src/app/api/pipeline/route.ts` — el GET ahora también devuelve el equipo
- `src/app/api/pipeline/[clave]/route.ts` — el PATCH acepta `vendedorId`,
  validando que sea un miembro real de la empresa
- `src/components/Pipeline.tsx` — selector de vendedor por tarjeta, filtro
  arriba, y fix: el nombre de CUALQUIER tarjeta (prospecto o cliente real)
  ahora enlaza a su Ficha, antes solo enlazaba si ya había comprado algo

## Pendiente real

- [ ] Correr `migracion-49-vendedor-asignado.sql` en Supabase (ver arriba).
- [ ] Probar en vivo después de correrla: asignar un prospecto a un 2do
  miembro del equipo, confirmar que el filtro "Ver solo de" funciona, y que
  desasignar (volver a "Sin asignar") también persiste.
