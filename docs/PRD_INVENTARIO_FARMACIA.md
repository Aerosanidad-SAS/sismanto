# PRD: inventario de insumos y medicamentos (farmacia)

> **Estado:** borrador de planeación, 2026-12-15. No hay código ni migraciones todavía.
> **Fuente:** reunión de el PO con la regente de farmacia, y revisión del repo en `dev` (77ceef2).
> **Convención:** **[SUPUESTO]** marca lo que no está confirmado y **[DECIDIR]** marca una decisión pendiente de el PO u la regente.

---

## 1. Problema

1. **El inventario no se cuenta.** En el CRA y en las ambulancias, el inventario diario de salida se llena copiando el del día anterior. Cuando se pide reposición dicen que no hay, y el análisis día a día no cuadra.
2. **La aplicación no cuadra con la reposición en domiciliaria.** Las médicas registran la curación o el procedimiento, pero muchas veces no lo que gastaron. la regente no repone sin justificación. Eso atrasa la reposición y genera quejas de que falta medicamento.
3. **No hay trazabilidad para auditoría.** Formatos, manuales y procedimientos de farmacia están dispersos. Los medicamentos de control no tienen un registro que ligue el gasto con el paciente, la historia clínica y la fórmula.
4. **Hay bodegas sin dueño.** Ya se desmontó una bodega del CRA que nadie inventariaba. El sistema debe evitar que vuelvan a aparecer ubicaciones de stock sin responsable.

**Resultado esperado:** el inventario se cuenta en el sitio y en el momento. Cada salida tiene una causa (un servicio, una reposición, un trasvase o una baja). la regente ve en vivo qué falta y dónde, y repone con justificación.

## 2. Principios (marco de el PO)

- **Formato ≠ procedimiento.**
  - Un formato (conteo, consumo, control, entrega) es un registro en el tiempo: no se edita ni se sobrescribe; una corrección es un registro nuevo.
  - Un procedimiento o manual tiene versiones: la vigente reemplaza a la anterior, que queda como histórico.
- **Información almacenada ≠ información viva.** Los formatos son lo almacenado. El inventario en vivo (saldo por ubicación) se calcula a partir de ellos y no se digita.
- **El dato se capta donde se origina**: en el celular o la tablet del auxiliar, en el vehículo, al momento.
- **Iteraciones cortas**, con los tableros diseñados junto con la regente como usuaria.

## 3. Qué ya existe en SISMANTO y cómo se usa

| Existe | Dónde | Cómo lo usa este módulo |
|---|---|---|
| **Dotación de la auxiliar**: `supply_checks` + `supply_check_items`, con el catálogo en `checklist_items` (`lista = 'DOTACION'`) | migraciones 060, 061 y 062; `/dotacion`; `components/dotacion/*` | Es el antecedente directo: un chequeo diario OK/FALLA con `cantidad_ok`, por usuario, vehículo y día. **El catálogo nunca se cargó** (la 062 deja un ítem «PENDIENTE»). No sirve como inventario porque no lleva saldo, mínimos, consumos ni reposiciones. **[DECIDIR]** Propuesta: el conteo nuevo **reemplaza** la pantalla de dotación, en vez de convivir con ella. Dos listas para la misma persona repetirían el problema de copiar. |
| Preoperacional del OVEM: `checklist_items` (PREOPERACIONAL), `severidad_falla` y motor de alertas | 090, 094, 142; `lib/preoperacional-alertas.ts` | Es el patrón de «inventario del auxiliar en paralelo al preoperacional». La criticidad del ítem copia la idea de `severidad_falla`. |
| Tripulación del día: `vehicle_assignments` (rol_en_turno OVEM, MEDICO o AUXILIAR_ENFERMERIA) y `vehicle_operacion_diaria` | `regulacion.ts` (asignarTripulacion), `programacion.ts` | El conteo diario se exige al auxiliar asignado a ese vehículo ese día. Así se sabe quién responde por el inventario. |
| Tablero de aptitud de Regulación | `lib/aptitud-vehiculo.ts`, `tablero-vehiculos` | Se le agrega el criterio «inventario del día: hecho, pendiente o con faltante vital», para que Regulación dé el tiempo de contar. |
| Servicios: tipos TAB, TAM, MD, aéreo y teleconsulta; tripulación por servicio; pasos del recorrido | `servicios-medicos.ts`, `estado-servicio.ts` | El consumo se registra contra el servicio (`servicio_id`). El inicio de desplazamiento es el momento de la alerta «salió sin inventario». |
| Cierre de turno | `cierre-turno.ts` (cerrarTurno), entrega de turno (PR #449) | **«No se puede cerrar el día sin el inventario»:** el cierre se bloquea o pide justificación. **[DECIDIR]** ¿Bloqueo duro o con motivo? |
| Avisos a la tripulación (app + push) | PR #471, migración 165 | Es la misma tubería para las alertas a la regente: aviso en la app con sonido, y push. Hay que generalizar el destinatario (ver §7). |
| Correo de avisos con destinatarios configurables | `correo-config*`, migración 100 (destinatarios por área) | Para las alertas a la regente y a el PO por correo, con una nueva área FARMACIA en la configuración. |
| Exportar a Excel | `components/comun/boton-exportar-excel.tsx` | Para el pedido consolidado. |
| Storage con buckets privados | `servicios-boletas`, `tickets-adjuntos` | Un bucket privado nuevo para la evidencia: foto de entrega, de discrepancia y de fórmula. |
| Inventario de equipos (biomédica y sistemas) | `equipos`, migración 100 | **No se mezcla.** Eso son activos con mantenimiento; esto son consumibles con saldo. |

**Lo que no existe:** rol de farmacia, catálogo de insumos con atributos, saldo por ubicación, consumo por servicio, formato de medicamentos de control, reposición, trasvase, lotes ni vencimientos, y gestión documental versionada.

## 4. Usuarios y roles

| Rol | Existe | Qué hace en este módulo |
|---|---|---|
| **FARMACIA** (regente: la regente) | **No: rol nuevo** | Dueña del catálogo, de mínimos y criticidad, del tablero y del pedido. Hace reposiciones y trasvases, y atiende discrepancias y alertas. |
| AUXILIAR_ENFERMERIA | Sí | Hace el conteo diario del vehículo asignado y registra consumos por servicio. Responde por el inventario del vehículo ese día. |
| MEDICO | Sí | Registra consumos (sobre todo en MD) y el formato de control cuando aplica la fórmula. **[SUPUESTO]** En TAM el consumo lo registra quien aplica, sea médico o auxiliar. |
| OVEM | Sí | No cuenta ni consume. Ve si el inventario está hecho (para saber si puede salir). **[DECIDIR]** ¿Cuenta el OVEM cuando no hay auxiliar (MD, por ejemplo)? |
| REGULACION | Sí | Ve en el tablero de aptitud si el inventario está hecho y da tiempo para hacerlo. No edita el inventario. |
| ADMIN | Sí | Todo. Recibe las alertas de vehículo («la del vehículo le llega a el PO»). **[DECIDIR]** ¿el PO como ADMIN o como destinatario configurado? |
| COORDINACION, GERENCIAL, ANALISTA | Sí | Solo lectura del tablero, para indicadores. **[SUPUESTO]** |

## 5. Catálogo

Por ítem:
- Nombre.
- Presentación y unidad.
- Categoría.
- **Tipo**: consumo o dotación fija (equipo menor que no se gasta).
- **Cantidad estándar por tipo de lista** (ambulancia TAB, ambulancia TAM, domiciliaria).
- **Mínimo** = la cantidad (STOCK) de la lista de chequeo actual. **Decidido por el PO, 2026-12-16.** Si la regente quiere además un estándar mayor que el mínimo, se agrega después.
- **Criticidad**: VITAL, ALTA, MEDIA o BAJA.
- **Propiedades** (decidido por el PO: cada insumo tiene propiedades distintas, y la lista puede crecer):
  - `de_control`: exige el formato de control (paciente, historia clínica, fórmula, reposición). el PO define cuáles son.
  - `reposicion_inmediata`: bajo el mínimo genera urgencia de reposición en el momento, no en el pedido consolidado.
  - `requiere_formula`.
  - `contable`: si es falso (el algodón, por ejemplo), se controla por rango de consumo esperado.
  - Modelo: tabla de propiedades (`farmacia_propiedades`) + asignación ítem–propiedad, editable por FARMACIA sin tocar código, para sumar propiedades nuevas sin migración. Las que disparan reglas (control, reposición inmediata) tienen código fijo.
- **[DECIDIR]** Lote y fecha de vencimiento por ítem en vehículo. Habilitación y auditoría suelen exigirlo para medicamentos. Propongo dejarlo en la fase 2 si la regente lo confirma.

Los catálogos de ambulancia y de domiciliaria son **listas distintas sobre un mismo maestro de ítems**.

### 5.1 Lo que traen las listas actuales (recibidas 2026-12-16)

Están en la carpeta SISMANTO de OneDrive, en `listas-chequeo/`. No se suben al repo porque la de domiciliaria trae el nombre de una médica.

| Lista | Formato | Contenido |
|---|---|---|
| **Ambulancias** (`G-TECN-F 001`, v1, 01-08-2025) | Una hoja por tipo: **Básica CRA** y **Medicalizada CRA**. Es una planilla mensual por placa, con una columna por día (1 a 31) y una sola columna **STOCK** por ítem. | **Básica:** unos 78 insumos en secciones por color: circulatorio, respiratorio, pediátrico, quirúrgico, vendajes, antisépticos, sondas y protección personal. Además trae inmovilización, equipos metálicos, residuos y documentación. **Medicalizada:** lo mismo, más unos 19 insumos de vía aérea avanzada y unos 50 medicamentos por grupo terapéutico. Ambas traen un **área de biomédica**: verificación del funcionamiento de unos 20 equipos (monitor, glucómetro, regulador de O₂, ventilador, etc.). |
| **Domiciliaria** (actualizada 2025) | Una hoja por **médico** y por mes, con columnas por día, STOCK y «fecha de reposición». | 35 ítems: 6 medicamentos inyectables, circulatorio, quirúrgico, antisépticos, residuos e insumos. También incluye equipos (pulsoxímetro, fonendoscopio, equipo de órganos). |

**Hallazgos que cambian el diseño:**
1. **La planilla mensual con columnas por día es la causa del «copiar el día anterior».** Al tener la fila de ayer al lado, la marca se arrastra sin contar. El conteo ciego de §6.1 rompe justo eso.
2. **Las listas solo traen STOCK**, que se toma como el mínimo. No traen criticidad, si es de control, si requiere fórmula ni si es contable. Esas columnas hay que pedírselas a la regente: sin ellas no hay alertas (pregunta 1).
3. **Corrección (2026-12-16):** todos los ítems traen cantidad. La lectura inicial que hablaba de «unos 30 medicamentos sin stock» era un error: en esas filas el nombre ocupa tres celdas combinadas y la cantidad está en la cuarta columna.
4. **Hay candidatos a medicamento de control:** tramadol (Tramal) en medicalizada y en domiciliaria, clonazepam, diazepam y midazolam. **[SUPUESTO]** La lista definitiva la confirma la regente contra la normativa del FNE.
5. **Domiciliaria es un maletín por médico, no por vehículo.** Eso responde la pregunta 2: la ubicación de stock es el médico. Su lista ya trae «fecha de reposición», que es la base del flujo de §6.3.
6. **El área de biomédica no es farmacia.** Es verificación funcional de equipos, y SISMANTO ya tiene el módulo de equipos biomédicos. **[DECIDIR]** Propongo que esa parte la cubra el módulo de biomédica, o el preoperacional si la hace la auxiliar, y no este inventario.
7. **Básica y medicalizada comparten el 80 % de los ítems.** Eso confirma el modelo de un maestro de ítems con listas por tipo.

### 5.2 Servicios médicos de aeropuerto (lista pendiente)

el PO confirmó, el 2026-12-16, que cada servicio médico de aeropuerto tiene su propio inventario de insumos y medicamentos. Funciona con la misma lógica que un vehículo: es una ubicación de stock con su lista, su conteo diario, sus consumos y su reposición. La lista todavía no está.

SISMANTO ya tiene el rol `AEROPUERTO` (migración 076) y aeropuertos en el catálogo. **[SUPUESTO]** El responsable del conteo es el personal de ese servicio, y la asignación diaria no sale de `vehicle_assignments`. Cómo se sabe quién está de turno está en la pregunta 3 para el PO.

## 6. Flujos de punta a punta

### 6.1 Conteo diario obligatorio (inicio de turno)

1. Regulación asigna la tripulación por la mañana; eso ya existe.
2. Al entrar, el auxiliar asignado ve «Inventario de la [placa]: pendiente». Está en su pantalla de inicio, en paralelo al preoperacional del OVEM.
3. Cuenta ítem por ítem.
   - **La pantalla nunca precarga la cantidad del día anterior**: cada campo arranca vacío. El sistema conoce el saldo esperado pero no lo muestra antes de contar, para que el conteo sea ciego.
   - Los ítems no contables se marcan como «hay suficiente» o «falta».
4. Al guardar, el sistema compara el conteo con el saldo esperado (último conteo + reposiciones + trasvases − consumos registrados).
   - Si cuadra, el conteo queda como saldo vivo.
   - Si no cuadra, se crea una **discrepancia**: se pide observación y foto en el momento, y se avisa a la regente.
   - Si hay un ítem bajo el mínimo, sale una urgencia de reposición.
   - Si falta un ítem VITAL, sale una **alerta roja inmediata a la regente** y el vehículo se marca en el tablero de aptitud.
5. El conteo es un formato inmutable. Si hay un error, se corrige con un conteo nuevo y queda el historial.

### 6.2 Consumo por servicio

1. En el servicio (la pantalla del auxiliar o del médico), aparece «Registrar insumos usados»: se buscan ítems del inventario del vehículo, o del maletín en MD, y se indica la cantidad.
2. Si el ítem es de control, se abre el **formato de control** obligatorio:
   - El paciente viene del servicio.
   - Hay que poner el número de historia clínica, la fórmula (número y foto) y la cantidad. Firma quien aplica.
   - Sin el formato completo, el consumo no se guarda.
3. **[DECIDIR]** Cuándo se exige el registro de consumo:
   - Opción a: obligatorio para finalizar el servicio, con un «no se usó nada» explícito.
   - Opción b: opcional, con la alerta de consumo cero como red de seguridad.
   - Propongo la (a) solo para TAM y MD, y la (b) para TAB.

### 6.3 Reposición a vehículo

1. El tablero de la regente lista los faltantes de cada placa: mínimo menos saldo, o estándar menos saldo **[DECIDIR]** cuál de las dos reglas.
2. la regente entrega, marca lo entregado por ítem, con foto si aplica. Eso genera un movimiento de entrada en el vehículo.
3. **El siguiente conteo debe cuadrar con ese estado.** Si no cuadra, sale una discrepancia, que se atiende en el momento con foto.
4. Un medicamento de control solo se repone contra formatos de control registrados. Esa es la regla de la regente: no repone sin justificación.

### 6.4 Trasvase entre vehículos

Por ejemplo, de un vehículo detenido en mantenimiento a otro que sí opera:
- Lo hace la regente, o el auxiliar con aprobación de la regente **[DECIDIR]**.
- Elige origen, destino, ítems y cantidades. Se generan dos movimientos ligados: salida del origen y entrada al destino.
- Si el origen queda en cero, se puede marcar «inventario retirado».

### 6.5 Pedido consolidado

- Se consolidan los faltantes por vehículo y en total, más una sugerencia por consumo de los últimos N días.
- la regente ajusta y decide qué compra. Se exporta a Excel.
- **[SUPUESTO]** Las compras y la recepción en bodega de farmacia quedan fuera del MVP. El pedido es un documento y no mueve inventario.

### 6.6 Alertas

| Evento | A quién | Cuándo |
|---|---|---|
| Vehículo inicia un servicio (inicio de desplazamiento) sin conteo del día | la regente (farmacia) y el PO (vehículo) **[DECIDIR]** | En el momento |
| Faltante de ítem VITAL | la regente: alerta roja con sonido y push | En el momento |
| Ítem bajo el mínimo | la regente, en el tablero; urgencia según criticidad | Al guardar el conteo |
| Discrepancia con la última reposición o con el saldo esperado | la regente, y queda en el historial del auxiliar | Al guardar el conteo |
| Consumo fuera de rango o en cero (ítems no contables) | la regente, en un resumen periódico **[DECIDIR]** con qué frecuencia | Diario o semanal |
| Cierre de turno sin conteo | Bloqueo o motivo; la regente | Al cerrar |

Las alertas por consumo fuera de rango generan **preguntas, no sanciones automáticas**. La ruta con el personal (capacitación, recapacitación, conciencia y descargos) se gestiona fuera del sistema; el sistema solo deja la evidencia.

### 6.7 Tablero de la regente

- Inventario en vivo de todos los vehículos de ambulancia y de domiciliaria: semáforo por placa, con faltantes VITAL arriba.
- Conteos del día: hechos, pendientes y con discrepancia.
- Discrepancias abiertas, control de medicamentos de control y vencimientos (fase 2).
- Accesible desde el celular.
- **Se diseña con la regente** a su regreso.

### 6.8 Cierre de turno: dos cierres, un turno completo (decisión del PO, 2026-12-21)

El turno de una ambulancia tiene **dos cierres independientes**, uno por cada responsable:

| Cierre | Quién | Qué incluye |
|---|---|---|
| Cierre del vehículo | OVEM | Km final, combustible, limpieza, a quién entrega y el **reporte obligatorio de novedades** (entrega del vehículo). Ya existe (migración 115). |
| Cierre del inventario | Auxiliar (o el médico en una TAM sin auxiliar) | El conteo de insumos y medicamentos, como lo defina la regente. |

- **Ninguno bloquea al otro.** El OVEM puede cerrar aunque la auxiliar no haya cerrado, y al revés.
- **El turno queda completo solo con los dos.** Si falta uno, el vehículo queda como **«turno no cerrado»** y así se ve en el tablero de Regulación y en el reporte a la regente. Son un equipo: se apoyan entre ellos para cerrar bien.
- **Cierre del inventario = conteo del turno.** Si la auxiliar ya contó al recibir, cierra con ese conteo. Si no contó, el cierre la obliga a contar y ese conteo queda marcado «al cierre» (omitió el conteo al inicio). **[SUPUESTO]** No se pide un segundo conteo completo al salir; si la regente quiere conteo de entrada y de salida, se cambia la regla, no el modelo.

**Novedades al cerrar el vehículo:**
1. El OVEM responde siempre si hubo novedades (sí o no).
2. Si dice que sí, ve las **novedades abiertas** del vehículo.
3. Si lo que reporta es una de ellas y sigue activa, **reporta sobre esa misma**. No se abre otra: así no quedan siete novedades abiertas que son la misma cosa.
4. Si es algo nuevo, abre una novedad nueva.

**Qué es «un turno» mientras no exista el módulo de turnos [SUPUESTO, 2026-12-21]:** hay turnos que cruzan medianoche (N1 18–06) y vehículos con turno de día y de noche, así que el turno **no es un día de calendario**. La clave es vehículo + turno. Sin turnos programados, un turno de una ambulancia va desde su preoperacional hasta el preoperacional siguiente, y su fecha de negocio es la del inicio. El cierre del OVEM y el conteo de la auxiliar que caen en esa ventana son los de ese turno. El estado «completo / no cerrado» se calcula, no se guarda: cuando exista el módulo de turnos, se cambia la ventana sin migrar datos.

Brecha que esto corrige: hoy, si el vehículo ya tiene una novedad abierta, lo que el OVEM escribe al cerrar queda solo en el registro del cierre. No se liga a ninguna novedad y Mantenimiento no lo ve. Hace falta un historial de reportes por novedad, con quién, cuándo y desde qué cierre.

## 7. Modelo de datos propuesto

Los nombres son tentativos. Los movimientos son un **libro mayor**: el saldo se calcula y no se digita.

| Tabla | Qué guarda |
|---|---|
| `farmacia_propiedades` + `farmacia_item_propiedades` | Catálogo de propiedades (CONTROL, REPOSICION_INMEDIATA, REQUIERE_FORMULA, NO_CONTABLE…) y su asignación por ítem. |
| `farmacia_items` | Maestro: nombre, presentación, unidad, categoría, tipo (consumo/dotación), criticidad, propiedades (vía la tabla anterior), rango de consumo esperado y `activo`. |
| `farmacia_listas` + `farmacia_lista_items` | Lista por tipo (TAB, TAM, MD): ítem, cantidad estándar y mínimo. |
| `farmacia_ubicaciones` | Dónde hay stock, con un tipo: VEHICULO (`vehicle_id`), MALETIN_MEDICO (domiciliaria, `user_id`), SERVICIO_AEROPUERTO (el servicio médico de cada aeropuerto) y BODEGA (farmacia del CRA); y farmacia o bodega del CRA. Cada ubicación tiene un responsable, para evitar bodegas sin dueño. |
| `farmacia_conteos` + `farmacia_conteo_items` | Formato de conteo: ubicación, fecha, usuario, asignación del día, cantidades contadas, diferencia con el esperado, observación y foto. Inmutable. |
| `farmacia_movimientos` | Libro mayor. Tipo: AJUSTE_CONTEO, CONSUMO, REPOSICION, TRASVASE_SALIDA, TRASVASE_ENTRADA o BAJA (vencido o dañado). Lleva ubicación, ítem, cantidad con signo, `servicio_id`, `conteo_id`, `reposicion_id`, `trasvase_id`, quién y cuándo. Solo INSERT. |
| `farmacia_saldos` (vista) | Saldo vivo por ubicación e ítem, como la suma de los movimientos desde el último conteo. |
| `farmacia_control_formatos` | Medicamento de control: servicio, paciente, historia clínica, fórmula (número y foto), ítem, cantidad, quién aplica y firma. Ligado al movimiento de CONSUMO. |
| `farmacia_reposiciones` + ítems | Entrega de la regente a una ubicación, con evidencia. |
| `farmacia_discrepancias` | Conteo, ítem, esperado, contado, foto, estado (ABIERTA o ATENDIDA) y resolución. |
| `farmacia_alertas` | O mejor: **generalizar** `avisos_tripulacion` (PR #471) a `avisos_usuario` con un campo `modulo`, para usar la misma tubería de push. **[DECIDIR]** antes de mergear #471 sería lo más barato. |
| Bucket `farmacia-evidencias` (privado) | Fotos de fórmula, entrega y discrepancia. |

### RLS por rol (borrador; la matriz final va a `docs/RBAC.md`)

| Tabla | FARMACIA | AUXILIAR / MEDICO | REGULACION | ADMIN | GERENCIAL / COORDINACION / ANALISTA |
|---|---|---|---|---|---|
| items, listas | CRUD | lectura | lectura | CRUD | lectura |
| ubicaciones | CRUD | lectura de las suyas | lectura | CRUD | lectura |
| conteos | lectura de todos | INSERT solo de la ubicación asignada hoy; lectura de los suyos | lectura del estado (hecho o pendiente) | todo | lectura |
| movimientos | INSERT de reposición, trasvase y baja; lectura de todo | INSERT de CONSUMO solo en servicios donde son tripulación; lectura de su ubicación | sin acceso | todo | lectura |
| control_formatos | lectura de todo | INSERT en sus servicios; lectura de los suyos | sin acceso | lectura | sin acceso (son datos de salud) |
| discrepancias | lectura y atención | INSERT (vía el conteo); lectura de las suyas | sin acceso | todo | lectura |

Reglas transversales:
- Nada se borra ni se edita: UPDATE y DELETE quedan denegados en formatos y movimientos.
- Las correcciones se hacen con un registro nuevo.
- Todo pasa por `auditar()`.
- El acceso por ciudad o centro sigue `centroVisible`, igual que en servicios.

## 8. Caminos infelices

| Caso | Comportamiento |
|---|---|
| Sin red en el vehículo | **[DECIDIR]** ¿Conteo offline con cola local? Si no, el conteo exige conexión y se informa. El PR #471 no trae caché offline. |
| El auxiliar no fue asignado o cambia a mitad de turno | El conteo lo hace quien quede asignado. Si cambia el auxiliar, se pide un conteo de entrega/recepción, ligado a la entrega de turno (PR #449). |
| Vehículo sin auxiliar (MD, aéreo) | **[DECIDIR]** Cuenta el médico o el OVEM, o se cuenta el maletín. |
| Servicio urgente antes de terminar el conteo | El vehículo sale; se alerta a la regente y a el PO, y el conteo queda pendiente con hora. Regulación lo ve en el tablero. |
| Conteo mayor que el esperado (sobra) | Discrepancia positiva: consumo no registrado previamente devuelto, o reposición no marcada. Se atiende igual. |
| Medicamento de control usado sin fórmula a la mano | **[DECIDIR]** ¿Se permite guardar con «fórmula pendiente» y un plazo, o se bloquea? Bloquear frena la atención. Propongo un plazo de 24 h con alerta. |
| Ítem que no está en el catálogo | No se puede registrar. Se reporta a la regente como «ítem no catalogado» desde un campo libre. |
| Reposición marcada pero no entregada | Aparece como discrepancia en el conteo siguiente, con la foto de la entrega como evidencia. |
| Vehículo fuera de servicio | No exige conteo. Su stock queda congelado o se trasvasa. |
| Servicio cancelado después de registrar consumo | El consumo se conserva (sí se gastó). Se muestra en el tablero como consumo en servicio cancelado. |

## 9. Fases

| Fase | Alcance | Depende de |
|---|---|---|
| **F0. Catálogo** | Rol FARMACIA, maestro, listas TAB/TAM/MD y carga desde el Excel de la regente. | Listas de la regente |
| **F1. MVP de conteo** | Conteo ciego diario ligado a la asignación, saldo vivo, alerta de faltante VITAL, «salió sin conteo», tablero de la regente v1 y criterio en el tablero de aptitud. Reemplaza `/dotacion`. | F0, PR #471 (avisos) |
| **F2. Consumo y reposición** | Consumo por servicio, formato de control, reposición con evidencia, discrepancias y bloqueo o motivo en el cierre de turno. | F1, PR #449 (entrega de turno) |
| **F3. Operación completa** | Trasvase, pedido consolidado, consumo esperado de no contables, lotes y vencimientos, domiciliaria (maletín por médico) y servicios médicos de aeropuerto. | F2, lista de aeropuertos |
| **F4. Integraciones** | Goujana (historia clínica) si se confirma, y gestión documental versionada de procedimientos y manuales. | Decisión |

**Recomendación:** no empezar F1 hasta tener el Excel de la regente y la respuesta a las preguntas 1 a 6. El modelo de saldo depende de ellas.

## 10. Decisiones de el PO (2026-12-16) y preguntas abiertas

**Decidido:**
- **Mínimo:** es la cantidad de la lista actual. Mientras la regente no defina otro, es provisional.
- **Propiedades por insumo:** configurables. Las primeras son de control y de reposición inmediata.
- **Aeropuertos:** cada aeropuerto tiene un servicio médico (médico, OVEM y auxiliar). El auxiliar hace el inventario y el OVEM el preoperacional. SISMANTO no necesita saber quién está de turno: el que esté entra y hace el conteo.
  - **[SUPUESTO]** El usuario se liga a la ubicación del aeropuerto por su perfil (centro o aeropuerto). Hay que verificarlo contra el modelo de usuarios antes de la migración.
- **Alerta de faltante:** le llega a la regente.
- **Conteo:**
  - Se hace al inicio del turno o lo antes posible.
  - Cerrar el inventario exige un conteo completo: sin conteo no hay cierre de inventario (ver §6.8, 2026-12-21).
  - La regente recibe un reporte de quién omitió el conteo al inicio y en qué vehículo o ubicación.
  - Esto reemplaza las opciones de bloquear o pedir motivo del §6.6.
  - Cómo se cuenta (cuándo, qué, con qué precisión) lo define la regente: es la dueña del proceso.
- **Servicio aéreo:** cuenta el auxiliar de enfermería. Cada sede tiene un inventario inicial y el consumo se descuenta de ese inventario.
  - **[SUPUESTO]** Se modela como una ubicación de tipo KIT_AEREO por sede.
- **Consumo obligatorio para finalizar TAM o MD:** sí, en principio. el PO valida con la operación cómo lo reportan hoy, y con la regente qué precisión necesita. Mientras tanto no se construye.
- **Goujana** es la historia clínica, donde médicos y auxiliares registran. Si tiene API está por averiguar. Mientras tanto, el consumo se registra en SISMANTO.
- **Sin conexión:** no por ahora.
- **Avisos del PR #471:** se generalizan a cualquier módulo antes del merge.
- **Manuales versionados:** van después, en un módulo de Calidad y documentación. Salen de este alcance.

**Abiertas, para el PO:**
1. ~~¿Cuáles son los medicamentos de control?~~ Resuelto el 2026-12-16: catálogo de principios activos de control (migración 166); la regente valida.
2. ~~¿Se retira «Dotación»?~~ Resuelto el 2026-12-16: sí.
3. ~~¿Un turno por día o varios?~~ Resuelto: hay turnos de día y de noche, y N1 cruza medianoche. El turno es vehículo + turno, no un día (§6.8).

**Abiertas, para la regente** (está de vacaciones):
1. Por ítem: si es vital y si es de reposición inmediata.
2. Por ítem: si exige fórmula y si se puede contar. Para los que no, el rango de consumo esperado.
3. Revisar los mínimos provisionales (la cantidad de las listas) y ajustarlos si hace falta.
4. El formato de control actual: qué campos tiene y si se puede aplicar sin fórmula.
5. ¿Controla lote y vencimiento?
6. El maletín del médico: ¿se repone desde la farmacia del CRA? ¿Se cuenta a diario o por servicio?
7. ¿El trasvase lo hace solo ella o también el auxiliar con su aprobación?
8. ¿Cada cuánto quiere el resumen de consumo, y con qué precisión necesita el consumo?
9. La lista de los aeropuertos.

## 11. Fuera de alcance del MVP

- Compras.
- Recepción de proveedores en la bodega de farmacia.
- Facturación de insumos al cliente.
- Integración con Goujana.
- Gestión documental.
- Sanciones o descargos: el sistema da la evidencia; el proceso es de talento humano.
