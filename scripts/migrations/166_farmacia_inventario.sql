-- ============================================================
-- Migración 166: inventario de farmacia (insumos y medicamentos) por ubicación, con conteo ciego
--
-- Problema (PRD docs/PRD_INVENTARIO_FARMACIA.md): el inventario diario de cada ambulancia se llena copiando el del día
-- anterior en una planilla mensual; la aplicación no cuadra con la reposición y no hay trazabilidad de los medicamentos de
-- control. Esta migración deja los datos y los permisos; las pantallas van en el PR siguiente.
--
--   · Rol FARMACIA (regente de farmacia): dueña del catálogo, las listas, las ubicaciones y el tablero.
--   · Catálogo: farmacia_items (maestro), farmacia_propiedades + farmacia_item_propiedades (CONTROL, REPOSICION_INMEDIATA,
--     REQUIERE_FORMULA, NO_CONTABLE, VITAL, DOTACION_FIJA; FARMACIA agrega más sin tocar código) y
--     farmacia_principios_control (principios activos de control en Colombia, uso humano: monopolio del FNE y control
--     especial). Un ítem cuyo nombre contiene uno de esos principios queda con la propiedad CONTROL; la regente lo valida.
--   · Listas por tipo de ubicación (farmacia_listas, farmacia_lista_items): AMBULANCIA_TAB, AMBULANCIA_TAM, DOMICILIARIA,
--     AEROPUERTO, AEREO. Se cargan de las listas de chequeo vigentes (G-TECN-F 001 y la de medicina domiciliaria 2025).
--     El mínimo es la cantidad (STOCK) de esas listas: provisional hasta que la regente lo ajuste. Sin la sección de verificación de
--     equipos biomédicos (es del módulo de biomédica) ni la documentación asistencial. AEROPUERTO y AEREO quedan vacías hasta
--     tener su lista.
--   · Ubicaciones (farmacia_ubicaciones): VEHICULO (una por ambulancia TAB/TAM, se crean aquí), MALETIN_MEDICO
--     (domiciliaria, del médico), SERVICIO_AEROPUERTO, KIT_AEREO (por sede) y BODEGA. Quién cuenta: en un vehículo, quien
--     Regulación asignó hoy como auxiliar o médico; en un maletín, su médico; en las demás, los responsables que asigna
--     FARMACIA o ADMIN (farmacia_ubicacion_responsables): así el que esté de turno entra y cuenta.
--   · Conteo ciego (farmacia_conteos + farmacia_conteo_items): SOLO por la función farmacia_registrar_conteo, que exige
--     contar TODOS los ítems de la lista y guarda junto a cada cantidad el saldo esperado calculado en ese momento (la
--     pantalla nunca lo muestra antes de contar). `al_cierre` marca el conteo que se hizo al cerrar el turno porque no se hizo
--     antes: es el reporte a la regente de quién omitió el inventario. Inmutables: no hay UPDATE ni DELETE; una corrección es otro
--     conteo.
--   · Movimientos (farmacia_movimientos): libro mayor de consumo, reposición, trasvase y baja, solo INSERT. El saldo vivo
--     (vista farmacia_saldos) es el último conteo más los movimientos posteriores. En esta fase solo escribe FARMACIA/ADMIN;
--     consumo por servicio y reposición llegan cuando la regente defina el formato.
--   · Retiro de «Dotación» (060–062): sus ítems quedan inactivos. Las tablas supply_checks* se conservan con su historial.
--   · Cierre de turno en dos partes (decisión del PO, 2026-12-21; PRD §6.8): el OVEM cierra el vehículo y la auxiliar cierra
--     el inventario (su conteo del turno); ninguno bloquea al otro y el turno queda completo con ambos. SUPUESTO mientras no
--     exista el módulo de turnos: un turno es «vehículo + desde su preoperacional hasta el preoperacional siguiente», no un día
--     de calendario, porque hay turnos que cruzan medianoche (N1 18–06) y vehículos con dos turnos al día. El estado
--     «turno completo / no cerrado» se calcula en la aplicación y no se guarda, para no amarrar el modelo antes de tener turnos.
--     `farmacia_conteos.fecha` es el día de calendario del conteo (para filtrar), NO la clave del turno.
--   · Reportes sobre una misma novedad (incident_reportes): al cerrar, el OVEM ve las novedades abiertas del vehículo y, si
--     la suya sigue activa, reporta sobre esa en vez de abrir otra. Corrige que hoy esa nota quede suelta en el cierre.
--
-- Matriz de permisos en docs/RBAC.md. Idempotente. Prueba por rol con ROLLBACK: scripts/probar-migracion-166.mjs.
--
-- Rollback: DROP VIEW IF EXISTS farmacia_saldos; DROP FUNCTION IF EXISTS farmacia_registrar_conteo(BIGINT, JSONB, TEXT, BOOLEAN);
-- DROP FUNCTION IF EXISTS farmacia_puede_contar(BIGINT); DROP TABLE IF EXISTS farmacia_movimientos, farmacia_conteo_items,
-- farmacia_conteos, farmacia_ubicacion_responsables, farmacia_ubicaciones, farmacia_lista_items, farmacia_listas,
-- farmacia_item_propiedades, farmacia_items, farmacia_propiedades, farmacia_principios_control;
-- DROP TABLE IF EXISTS incident_reportes; DELETE FROM roles WHERE codigo = 'FARMACIA'; UPDATE checklist_items SET activo = true WHERE lista = 'DOTACION';
-- ============================================================

INSERT INTO roles (codigo, nombre, descripcion) VALUES
  ('FARMACIA', 'Farmacia (regente)', 'Inventario de insumos y medicamentos: catálogo, mínimos, conteos, reposición y alertas')
ON CONFLICT (codigo) DO NOTHING;

-- ── Catálogo ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS farmacia_principios_control (
  id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clave   TEXT NOT NULL UNIQUE CHECK (clave ~ '^[a-z ]+$'),  -- minúsculas sin tildes: se compara con farmacia_items.clave
  nombre  TEXT NOT NULL,
  alias   TEXT[] NOT NULL DEFAULT '{}',                       -- nombres comerciales o sinónimos, mismo formato que clave
  grupo   TEXT NOT NULL,
  nota    TEXT
);

CREATE TABLE IF NOT EXISTS farmacia_propiedades (
  codigo       TEXT PRIMARY KEY CHECK (codigo ~ '^[A-Z_]{3,40}$'),
  nombre       TEXT NOT NULL,
  descripcion  TEXT,
  activo       BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS farmacia_items (
  id                    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clave                 TEXT NOT NULL UNIQUE,  -- nombre normalizado (minúsculas, sin tildes, un espacio): evita duplicados
  nombre                TEXT NOT NULL CHECK (char_length(nombre) BETWEEN 2 AND 160),
  categoria             TEXT,
  principio_control_id  BIGINT REFERENCES farmacia_principios_control(id) ON DELETE SET NULL,
  activo                BOOLEAN NOT NULL DEFAULT true,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS farmacia_item_propiedades (
  item_id    BIGINT NOT NULL REFERENCES farmacia_items(id) ON DELETE CASCADE,
  propiedad  TEXT NOT NULL REFERENCES farmacia_propiedades(codigo) ON UPDATE CASCADE,
  PRIMARY KEY (item_id, propiedad)
);

CREATE TABLE IF NOT EXISTS farmacia_listas (
  codigo  TEXT PRIMARY KEY CHECK (codigo ~ '^[A-Z_]{3,40}$'),
  nombre  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS farmacia_lista_items (
  lista    TEXT NOT NULL REFERENCES farmacia_listas(codigo) ON UPDATE CASCADE,
  item_id  BIGINT NOT NULL REFERENCES farmacia_items(id) ON DELETE CASCADE,
  minimo   INTEGER CHECK (minimo >= 0),  -- NULL = sin definir (no genera alerta de faltante)
  orden    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (lista, item_id)
);

-- ── Ubicaciones ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS farmacia_ubicaciones (
  id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo                   TEXT NOT NULL CHECK (tipo IN ('VEHICULO', 'MALETIN_MEDICO', 'SERVICIO_AEROPUERTO', 'KIT_AEREO', 'BODEGA')),
  nombre                 TEXT NOT NULL CHECK (char_length(nombre) BETWEEN 2 AND 120),
  lista                  TEXT REFERENCES farmacia_listas(codigo) ON UPDATE CASCADE,
  vehicle_id             UUID UNIQUE REFERENCES vehicles(id) ON DELETE CASCADE,
  user_id                UUID REFERENCES auth.users(id) ON DELETE SET NULL,  -- médico dueño del maletín
  operational_center_id  INTEGER REFERENCES operational_centers(id),
  activo                 BOOLEAN NOT NULL DEFAULT true,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT farmacia_ubicaciones_vehiculo_chk CHECK ((tipo = 'VEHICULO') = (vehicle_id IS NOT NULL)),
  CONSTRAINT farmacia_ubicaciones_maletin_chk CHECK (tipo = 'MALETIN_MEDICO' OR user_id IS NULL)
);

CREATE TABLE IF NOT EXISTS farmacia_ubicacion_responsables (
  ubicacion_id  BIGINT NOT NULL REFERENCES farmacia_ubicaciones(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (ubicacion_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_farmacia_responsables_user ON farmacia_ubicacion_responsables (user_id);

-- ── Conteos y movimientos ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS farmacia_conteos (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ubicacion_id  BIGINT NOT NULL REFERENCES farmacia_ubicaciones(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES auth.users(id),
  fecha         DATE NOT NULL DEFAULT hoy_bogota(),  -- día de calendario, no la clave del turno (ver encabezado)
  al_cierre     BOOLEAN NOT NULL DEFAULT false,  -- se contó al cerrar el turno porque no se hizo antes
  observacion   TEXT CHECK (observacion IS NULL OR char_length(observacion) <= 500),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_farmacia_conteos_ubicacion ON farmacia_conteos (ubicacion_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_farmacia_conteos_fecha ON farmacia_conteos (fecha, ubicacion_id);

CREATE TABLE IF NOT EXISTS farmacia_conteo_items (
  conteo_id   BIGINT NOT NULL REFERENCES farmacia_conteos(id) ON DELETE CASCADE,
  item_id     BIGINT NOT NULL REFERENCES farmacia_items(id),
  cantidad    INTEGER NOT NULL CHECK (cantidad >= 0),
  esperado    INTEGER,   -- saldo que el sistema esperaba al contar; NULL si no había conteo anterior
  minimo      INTEGER,   -- mínimo vigente al contar (para el historial)
  PRIMARY KEY (conteo_id, item_id)
);

CREATE TABLE IF NOT EXISTS farmacia_movimientos (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ubicacion_id  BIGINT NOT NULL REFERENCES farmacia_ubicaciones(id) ON DELETE CASCADE,
  item_id       BIGINT NOT NULL REFERENCES farmacia_items(id),
  tipo          TEXT NOT NULL CHECK (tipo IN ('CONSUMO', 'REPOSICION', 'TRASVASE_SALIDA', 'TRASVASE_ENTRADA', 'BAJA')),
  cantidad      INTEGER NOT NULL,  -- con signo: negativo sale, positivo entra
  servicio_id   INTEGER REFERENCES medical_services(id) ON DELETE SET NULL,
  user_id       UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  nota          TEXT CHECK (nota IS NULL OR char_length(nota) <= 500),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT farmacia_movimientos_signo_chk CHECK (
    (tipo IN ('CONSUMO', 'TRASVASE_SALIDA', 'BAJA') AND cantidad < 0)
    OR (tipo IN ('REPOSICION', 'TRASVASE_ENTRADA') AND cantidad > 0))
);
CREATE INDEX IF NOT EXISTS idx_farmacia_movimientos_ubicacion ON farmacia_movimientos (ubicacion_id, item_id, created_at);

-- ── Datos iniciales ─────────────────────────────────────────────────────────

INSERT INTO farmacia_propiedades (codigo, nombre, descripcion) VALUES
  ('CONTROL',              'Medicamento de control',  'Exige el formato de control (paciente, historia clínica, fórmula y reposición)'),
  ('REPOSICION_INMEDIATA', 'Reposición inmediata',    'Bajo el mínimo avisa a farmacia en el momento, no en el pedido consolidado'),
  ('REQUIERE_FORMULA',     'Requiere fórmula',        'El consumo debe tener fórmula médica'),
  ('NO_CONTABLE',          'No contable',             'Difícil de contar (p. ej. algodón): se controla por rango de consumo'),
  ('VITAL',                'Vital',                   'Su falta saca de operación la ubicación: alerta roja a farmacia'),
  ('DOTACION_FIJA',        'Dotación fija',           'Equipo o elemento que no se consume (inmovilización, metálicos, equipos menores)')
ON CONFLICT (codigo) DO NOTHING;

INSERT INTO farmacia_listas (codigo, nombre) VALUES
  ('AMBULANCIA_TAB', 'Ambulancia básica (TAB)'),
  ('AMBULANCIA_TAM', 'Ambulancia medicalizada (TAM)'),
  ('DOMICILIARIA',   'Maletín de medicina domiciliaria'),
  ('AEROPUERTO',     'Servicio médico de aeropuerto'),
  ('AEREO',          'Kit de traslado aéreo')
ON CONFLICT (codigo) DO NOTHING;

-- Principios activos de control en Colombia, uso humano (lista del PO, 2026-12-16; la regente la valida).
INSERT INTO farmacia_principios_control (clave, nombre, alias, grupo, nota) VALUES
  ('fenobarbital',      'Fenobarbital',       '{}',                  'FNE (monopolio del Estado)', NULL),
  ('hidrato de cloral', 'Hidrato de cloral',  '{}',                  'FNE (monopolio del Estado)', NULL),
  ('hidromorfona',      'Hidromorfona',       '{}',                  'FNE (monopolio del Estado)', NULL),
  ('meperidina',        'Meperidina',         '{petidina,demerol}',  'FNE (monopolio del Estado)', NULL),
  ('metadona',          'Metadona',           '{}',                  'FNE (monopolio del Estado)', NULL),
  ('metilfenidato',     'Metilfenidato',      '{}',                  'FNE (monopolio del Estado)', NULL),
  ('morfina',           'Morfina',            '{}',                  'FNE (monopolio del Estado)', NULL),
  ('primidona',         'Primidona',          '{}',                  'FNE (monopolio del Estado)', NULL),
  ('alfentanilo',       'Alfentanilo',        '{}',                  'Opioide de control especial', NULL),
  ('buprenorfina',      'Buprenorfina',       '{}',                  'Opioide de control especial', 'Incluye buprenorfina + naloxona'),
  ('butorfanol',        'Butorfanol',         '{}',                  'Opioide de control especial', NULL),
  ('codeina',           'Codeína',            '{}',                  'Opioide de control especial', 'En combinaciones'),
  ('dihidrocodeina',    'Dihidrocodeína',     '{}',                  'Opioide de control especial', NULL),
  ('fentanilo',         'Fentanilo',          '{fentanil}',          'Opioide de control especial', NULL),
  ('hidrocodona',       'Hidrocodona',        '{}',                  'Opioide de control especial', NULL),
  ('nalbufina',         'Nalbufina',          '{}',                  'Opioide de control especial', NULL),
  ('oxicodona',         'Oxicodona',          '{}',                  'Opioide de control especial', NULL),
  ('remifentanilo',     'Remifentanilo',      '{}',                  'Opioide de control especial', NULL),
  ('sufentanilo',       'Sufentanilo',        '{}',                  'Opioide de control especial', NULL),
  ('tapentadol',        'Tapentadol',         '{}',                  'Opioide de control especial', NULL),
  ('tramadol',          'Tramadol',           '{tramal}',            'Opioide de control especial', NULL),
  ('alprazolam',        'Alprazolam',         '{}',                  'Benzodiacepina', NULL),
  ('bromazepam',        'Bromazepam',         '{}',                  'Benzodiacepina', NULL),
  ('clobazam',          'Clobazam',           '{}',                  'Benzodiacepina', NULL),
  ('clonazepam',        'Clonazepam',         '{rivotril}',          'Benzodiacepina', NULL),
  ('clorazepato',       'Clorazepato dipotásico', '{}',              'Benzodiacepina', NULL),
  ('clordiazepoxido',   'Clordiazepóxido',    '{}',                  'Benzodiacepina', NULL),
  ('diazepam',          'Diazepam',           '{}',                  'Benzodiacepina', NULL),
  ('lorazepam',         'Lorazepam',          '{}',                  'Benzodiacepina', NULL),
  ('midazolam',         'Midazolam',          '{}',                  'Benzodiacepina', NULL),
  ('triazolam',         'Triazolam',          '{}',                  'Benzodiacepina', NULL),
  ('eszopiclona',       'Eszopiclona',        '{}',                  'Hipnótico Z', NULL),
  ('zolpidem',          'Zolpidem',           '{}',                  'Hipnótico Z', NULL),
  ('zopiclona',         'Zopiclona',          '{}',                  'Hipnótico Z', NULL),
  ('ketamina',          'Ketamina',           '{}',                  'Anestésico', NULL),
  ('propofol',          'Propofol',           '{}',                  'Anestésico', NULL),
  ('tiopental',         'Tiopental sódico',   '{}',                  'Anestésico', NULL),
  ('anfepramona',       'Anfepramona',        '{}',                  'Estimulante o anorexígeno', NULL),
  ('fentermina',        'Fentermina',         '{}',                  'Estimulante o anorexígeno', NULL),
  ('lisdexanfetamina',  'Lisdexanfetamina',   '{}',                  'Estimulante o anorexígeno', NULL),
  ('mazindol',          'Mazindol',           '{}',                  'Estimulante o anorexígeno', NULL),
  ('modafinilo',        'Modafinilo',         '{}',                  'Estimulante o anorexígeno', NULL),
  ('armodafinilo',      'Armodafinilo',       '{}',                  'Estimulante o anorexígeno', NULL),
  ('cannabis',          'Cannabis medicinal', '{thc}',               'Cannabis medicinal', 'Solo con THC de 2 mg o más por dosis'),
  ('ergometrina',       'Ergometrina',        '{}',                  'Uterotónico', NULL),
  ('metilergometrina',  'Metilergometrina',   '{}',                  'Uterotónico', NULL),
  ('oxitocina',         'Oxitocina',          '{}',                  'Uterotónico', 'Solo en concentraciones específicas: la regente confirma')
ON CONFLICT (clave) DO NOTHING;

-- Catálogo y listas, generados de las listas de chequeo vigentes (mínimo = STOCK de la lista).
INSERT INTO farmacia_items (clave, nombre, categoria) VALUES
  ('agua destilada x 500 ml', 'Agua Destilada x 500 ml', 'CIRCULATORIO'),
  ('cateter # 16', 'Cateter # 16', 'CIRCULATORIO'),
  ('cateter # 18', 'Cateter # 18', 'CIRCULATORIO'),
  ('cateter # 20', 'Cateter # 20', 'CIRCULATORIO'),
  ('cateter # 22', 'Cateter # 22', 'CIRCULATORIO'),
  ('cateter # 24', 'Cateter # 24', 'CIRCULATORIO'),
  ('cloruro de sodio (ssn) 0.9% x 100 ml', 'Cloruro de Sodio (SSN) 0.9% x 100 ml', 'CIRCULATORIO'),
  ('cloruro de sodio (ssn) 0.9% x 500 ml', 'Cloruro de Sodio (SSN) 0.9% x 500 ml', 'CIRCULATORIO'),
  ('dextrosa al 10 % x 500 ml', 'Dextrosa al 10 % x 500 ml', 'CIRCULATORIO'),
  ('dextrosa al 5 % x 500 ml', 'Dextrosa al 5 % x 500 ml', 'CIRCULATORIO'),
  ('equipos de macrogoteo', 'Equipos de macrogoteo', 'CIRCULATORIO'),
  ('equipos de microgoteo', 'Equipos de microgoteo', 'CIRCULATORIO'),
  ('jeringas de 1 ml', 'Jeringas de 1 ml', 'CIRCULATORIO'),
  ('jeringas de 2 ml', 'Jeringas de 2 ml', 'CIRCULATORIO'),
  ('jeringas de 3 ml', 'Jeringas de 3 ml', 'CIRCULATORIO'),
  ('jeringas de 5 ml', 'Jeringas de 5 ml', 'CIRCULATORIO'),
  ('jeringas de 10 ml', 'Jeringas de 10 ml', 'CIRCULATORIO'),
  ('jeringas de 20 ml', 'Jeringas de 20 ml', 'CIRCULATORIO'),
  ('jeringas de 50 ml', 'Jeringas de 50 ml', 'CIRCULATORIO'),
  ('pericraneal # 19', 'Pericraneal # 19', 'CIRCULATORIO'),
  ('pericraneal # 21', 'Pericraneal # 21', 'CIRCULATORIO'),
  ('pericraneal # 23', 'Pericraneal # 23', 'CIRCULATORIO'),
  ('pericraneal # 25', 'Pericraneal # 25', 'CIRCULATORIO'),
  ('torniquete para acceso iv adulto', 'Torniquete para acceso IV Adulto', 'CIRCULATORIO'),
  ('torniquete para acceso iv pediatrico', 'Torniquete para acceso IV Pediatrico', 'CIRCULATORIO'),
  ('(hartman) lactato de ringer 500 ml', '(Hartman) Lactato de ringer 500 ml', 'CIRCULATORIO'),
  ('ambu adulto vbm', 'Ambu adulto VBM', 'RESPIRATORIO'),
  ('canula nasal adulto', 'Canula Nasal adulto', 'RESPIRATORIO'),
  ('kit ventury adulto', 'Kit ventury adulto', 'RESPIRATORIO'),
  ('extension o manguera de oxigeno', 'Extension o manguera de oxigeno', 'RESPIRATORIO'),
  ('humidificador ventury frasco', 'Humidificador ventury frasco', 'RESPIRATORIO'),
  ('humidificador simple frasco', 'Humidificador simple frasco', 'RESPIRATORIO'),
  ('mascara oxigeno simple adulto', 'Mascara oxígeno simple adulto', 'RESPIRATORIO'),
  ('mascara no reinhalacion adulto', 'Mascara no reinhalación adulto', 'RESPIRATORIO'),
  ('mascara (kit) de nebulizacion adulto', 'Mascara (KIT) de Nebulización adulto', 'RESPIRATORIO'),
  ('canula de guedel # 3 (naranja)', 'Canula de Guedel # 3 (Naranja)', 'RESPIRATORIO'),
  ('canula de guedel # 4 (rojo)', 'Canula de Guedel # 4 (Rojo)', 'RESPIRATORIO'),
  ('canula de guedel # 5 (morado)', 'Canula de Guedel # 5 (Morado)', 'RESPIRATORIO'),
  ('ambu pediatrico vbm', 'Ambu pediatrico VBM', 'PEDIÁTRICO'),
  ('canula nasal pediatrica', 'Canula Nasal Pediátrica', 'PEDIÁTRICO'),
  ('kit ventury pediatrico', 'Kit ventury pediátrico', 'PEDIÁTRICO'),
  ('mascara oxigeno simple pediatrico', 'Mascara oxígeno simple pediátrico', 'PEDIÁTRICO'),
  ('mascara no reinhalacion pediatrico', 'Mascara no reinhalación pediátrico', 'PEDIÁTRICO'),
  ('mascara (kit) de nebulizacion pediatrica', 'Mascara (KIT) de Nebulización Pediatrica', 'PEDIÁTRICO'),
  ('canula de guedel # 0 (gris)', 'Canula de Guedel # 0 (Gris)', 'PEDIÁTRICO'),
  ('canula de guedel # 1 (blanco)', 'Canula de Guedel # 1 (Blanco)', 'PEDIÁTRICO'),
  ('canula de guedel # 2 (verde)', 'Canula de Guedel # 2 (Verde)', 'PEDIÁTRICO'),
  ('apositos de gasa y algodon', 'Apositos de gasa y algodón', 'QUIRÚRGICO Y ACCESORIOS'),
  ('algodon torundas paquete x 35 gr', 'Algodón torundas paquete x 35 Gr', 'QUIRÚRGICO Y ACCESORIOS'),
  ('bajalenguas unidades', 'Bajalenguas unidades', 'QUIRÚRGICO Y ACCESORIOS'),
  ('clamp umbilical', 'Clamp umbilical', 'QUIRÚRGICO Y ACCESORIOS'),
  ('compresas (45 x 45) unidad', 'Compresas (45 x 45) unidad', 'QUIRÚRGICO Y ACCESORIOS'),
  ('manta termica', 'Manta térmica', 'QUIRÚRGICO Y ACCESORIOS'),
  ('micropore 1" rollo blanco', 'Micropore 1" rollo blanco', 'QUIRÚRGICO Y ACCESORIOS'),
  ('esparadrapo 1 "', 'Esparadrapo 1 "', 'QUIRÚRGICO Y ACCESORIOS'),
  ('pera lavado oido', 'Pera lavado oido', 'QUIRÚRGICO Y ACCESORIOS'),
  ('hoja de bisturi # 15', 'Hoja de bisturí # 15', 'QUIRÚRGICO Y ACCESORIOS'),
  ('vendaje algodon 4*5', 'Vendaje algodón 4*5', 'VENDAJES'),
  ('vendaje algodon 5*5', 'Vendaje algodón 5*5', 'VENDAJES'),
  ('vendaje elastico 4*5', 'Vendaje elástico 4*5', 'VENDAJES'),
  ('vendaje elastico 5*5', 'Vendaje elástico 5*5', 'VENDAJES'),
  ('vendaje elastico 6*5', 'Vendaje elástico 6*5', 'VENDAJES'),
  ('vendaje gasa 4*5', 'Vendaje gasa 4*5', 'VENDAJES'),
  ('vendaje gasa 5*5', 'Vendaje gasa 5*5', 'VENDAJES'),
  ('vendaje gasa 6*5', 'Vendaje gasa 6*5', 'VENDAJES'),
  ('vendaje triangular', 'Vendaje triangular', 'VENDAJES'),
  ('alcohol antiseptico frasco por 300ml', 'Alcohol antiseptico frasco por 300ml', 'ANTISÉPTICOS'),
  ('clorhexidina jabon quirurgico', 'Clorhexidina Jabón Quirúrgico', 'ANTISÉPTICOS'),
  ('clorhexidina solucion antiseptica', 'Clorhexidina solución antiséptica', 'ANTISÉPTICOS'),
  ('gel anti-bacterial x 250 ml', 'Gel anti-bacterial x 250 mL', 'ANTISÉPTICOS'),
  ('sonda nelaton # 16', 'Sonda nelaton # 16', 'SONDAS'),
  ('sonda nelaton # 18', 'Sonda nelaton # 18', 'SONDAS'),
  ('sonda nasogastrica # 6', 'Sonda nasogastrica # 6', 'SONDAS'),
  ('sonda nasogastrica # 8', 'sonda nasogastrica # 8', 'SONDAS'),
  ('sonda nasogastrica # 10', 'Sonda Nasogastrica # 10', 'SONDAS'),
  ('sonda nasogastrica # 12', 'Sonda Nasogastrica # 12', 'SONDAS'),
  ('sonda nasogastrica # 14', 'Sonda Nasogastrica # 14', 'SONDAS'),
  ('sonda nasogastrica # 16', 'Sonda Nasogastrica # 16', 'SONDAS'),
  ('sonda succion # 8', 'Sonda succion # 8', 'SONDAS'),
  ('sonda succion # 16', 'Sonda succion # 16', 'SONDAS'),
  ('guante de examen talla s', 'Guante de examen talla S', 'INSUMOS DE PROTECCIÓN PERSONAL'),
  ('guantes de examen talla m', 'Guantes de examen Talla M', 'INSUMOS DE PROTECCIÓN PERSONAL'),
  ('guantes de examen talla l', 'Guantes de examen Talla L', 'INSUMOS DE PROTECCIÓN PERSONAL'),
  ('mascara nasobucal (tapabocas) por 50 unidades', 'Mascara Nasobucal (Tapabocas) por 50 unidades', 'INSUMOS DE PROTECCIÓN PERSONAL'),
  ('sabana desechable resortada', 'Sabana desechable resortada', 'INSUMOS DE PROTECCIÓN PERSONAL'),
  ('batas desechables para pacientes', 'Batas desechables para pacientes', 'INSUMOS DE PROTECCIÓN PERSONAL'),
  ('electrodos para monitor de signos vitales', 'Electrodos para monitor de signos vitales', 'INSUMOS BIOMÉDICOS'),
  ('lancetas para glucometros', 'Lancetas para glucómetros', 'INSUMOS BIOMÉDICOS'),
  ('tirillas para glucometros', 'Tirillas para glucómetros', 'INSUMOS BIOMÉDICOS'),
  ('parche para dea pediatrico (par)', 'Parche para DEA pediátrico (par)', 'INSUMOS BIOMÉDICOS'),
  ('parche para dea adulto (par)', 'Parche para DEA adulto (par)', 'INSUMOS BIOMÉDICOS'),
  ('conjunto para inmovilizacion adulto', 'Conjunto para inmovilización adulto', 'EQUIPOS PARA INMOVILIZACIÓN'),
  ('conjunto para inmovilizacion pediatrico', 'Conjunto para inmovilización pediátrico', 'EQUIPOS PARA INMOVILIZACIÓN'),
  ('camilla secundaria para inmovilizacion espinal con correas', 'Camilla secundaria para inmovilización espinal con correas', 'EQUIPOS PARA INMOVILIZACIÓN'),
  ('tabla espinal corta', 'Tabla espinal corta', 'EQUIPOS PARA INMOVILIZACIÓN'),
  ('equipo de parto', 'Equipo de parto', 'EQUIPOS MÉTALICOS'),
  ('atril portasueros de dos ganchos', 'Atril portasueros de dos ganchos', 'EQUIPOS MÉTALICOS'),
  ('pato hombres', 'Pato hombres', 'EQUIPOS MÉTALICOS'),
  ('pato mujeres', 'Pato mujeres', 'EQUIPOS MÉTALICOS'),
  ('pinza magill', 'Pinza Magill', 'EQUIPOS MÉTALICOS'),
  ('rinonera', 'Riñonera', 'EQUIPOS MÉTALICOS'),
  ('corta anillos', 'Corta anillos', 'EQUIPOS MÉTALICOS'),
  ('tijera corta todo', 'Tijera corta todo', 'EQUIPOS MÉTALICOS'),
  ('guardian 0.5 lt', 'Guardían 0.5 Lt', 'RECOLECCIÓN DE RESIDUOS'),
  ('buretrol', 'Buretrol', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('nariz de camello', 'Nariz de camello', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('mascara laringea adulto', 'Mascara Laríngea adulto', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('mascara laringea pediatrica', 'Mascara Laríngea pediátrica', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('cateter intraoseo adulto', 'Cateter Intraoseo Adulto', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('cateter intraoseo pediatrico', 'Cateter Intraoseo Pediátrico', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('guia endotraqueal adulto', 'Guia endotraqueal adulto', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('guia endotraqueal pediatrico', 'Guia endotraqueal pediátrico', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotraqueal # 3.0', 'Tubo Endotraqueal # 3.0', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotraqueal # 3.5', 'Tubo Endotraqueal # 3.5', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotraqueal # 4.0', 'Tubo Endotraqueal # 4.0', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotraqueal # 4.5', 'Tubo Endotraqueal # 4.5', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotraqueal # 5.0', 'Tubo Endotraqueal # 5.0', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotraqueal # 5.5', 'Tubo Endotraqueal # 5.5', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotraqueal # 6.0', 'Tubo Endotraqueal # 6.0', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotraqueal # 6.5', 'Tubo Endotraqueal # 6.5', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotraqueal # 7.0', 'Tubo Endotraqueal # 7.0', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotroqueal # 7.5', 'Tubo Endotroqueal # 7.5', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('tubo endotraqueal # 8.0', 'Tubo Endotraqueal # 8.0', 'MEDICAMENTOS/INSUMOS MEDICALIZADA'),
  ('adrenalina 1 mg /1 ml ampolla por 1ml', 'Adrenalina 1 mg /1 mL Ampolla por 1mL', 'CARDIOVASCULARES ANTIARRITMICOS'),
  ('amiodarona 150 mg / 3ml ampolla ampolla por 3ml', 'Amiodarona 150 mg / 3mL Ampolla ampolla por 3mL', 'CARDIOVASCULARES ANTIARRITMICOS'),
  ('metoprolol 1 mg ampolla', 'Metoprolol 1 mg ampolla', 'CARDIOVASCULARES ANTIARRITMICOS'),
  ('furosemida 20 mg / 3ml ampolla', 'Furosemida 20 mg / 3mL Ampolla', 'DIURÉTICOS'),
  ('dinitrato de isosorbida (isordil) 5 mg tableta sl', 'Dinitrato de Isosorbida (Isordil) 5 mg Tableta SL', 'NITRATOS'),
  ('captopril 25 mg tabletas frasco por 30 tabletas', 'Captopril 25 mg Tabletas frasco por 30 tabletas', 'ANTIHIPERTENSIVOS INHIBIDORES DE ECA'),
  ('captopril 50 mgtabletas frasco por 30 tabletas', 'Captopril 50 mgTabletas frasco por 30 tabletas', 'ANTIHIPERTENSIVOS INHIBIDORES DE ECA'),
  ('nifedipino 10 mg tabletas', 'Nifedipino 10 mg Tabletas', 'ANTIHIPERTENSIVOS INHIBIDORES DE ECA'),
  ('sulfadiazina de plata al 2 % crema 30 gr', 'Sulfadiazina de plata al 2 % Crema 30 Gr', 'TOPICOS'),
  ('acetaminofen 500 mg tabletas blister por 10 tabletas', 'Acetaminofén 500 mg Tabletas Blister por 10 tabletas', 'ANALGESICOS Y AINES'),
  ('ibuprofeno 400 mg tabletas', 'Ibuprofeno 400 mg Tabletas', 'ANALGESICOS Y AINES'),
  ('diclofenaco 75 mg / 3ml ampolla por 3 ml', 'Diclofenaco 75 mg / 3mL Ampolla por 3 mL', 'ANALGESICOS Y AINES'),
  ('tramal 50 mg /ml ampolla por 1ml', 'Tramal 50 mg /mL Ampolla por 1mL', 'ANALGESICOS NARCOTICOS'),
  ('dipirona ampolla 1,0 mg', 'Dipirona ampolla 1,0 mg', 'ANALGESICOS NO NARCOTICOS'),
  ('hidrxido de aluminio y /o magnesio', 'Hidrxido de aluminio y /o magnesio', 'ANTIÁCIDOS'),
  ('lidocaina sin epinefrina al 2 % solucion inyectable', 'Lidocaina sin Epinefrina al 2 % Solución Inyectable', 'ANESTESICOS LOCALES'),
  ('lidocaina 1% solucion inyectable con epinefrina', 'Lidocaina 1% solución inyectable con epinefrina', 'ANESTESICOS LOCALES'),
  ('lidocaina al 2 % jalea', 'Lidocaina al 2 % Jalea', 'ANESTESICOS LOCALES'),
  ('betametasona 4 mg/ 1ml ampolla por 1 ml', 'Betametasona 4 mg/ 1mL Ampolla por 1 mL', 'CORTICOIDES SISTEMICOS'),
  ('dexametasona 4 mg / 1 ml ampolla por 1 ml', 'Dexametasona 4 mg / 1 mL Ampolla por 1 mL', 'CORTICOIDES SISTEMICOS'),
  ('hidrocortisona 100 mg vial ampolla', 'Hidrocortisona 100 mg Vial Ampolla', 'CORTICOIDES SISTEMICOS'),
  ('fenitoina sodica (epamin) 250 mg ampolla', 'Fenitoina Sódica (Epamin) 250 mg Ampolla', 'ANTICONVULSIVANTES'),
  ('haloperidol 5 mg ampolla', 'Haloperidol 5 mg Ampolla', 'ANTIPSICOTICOS CONVENCIONALES'),
  ('diazepam ampolla 10 mg', 'Diazepam ampolla 10 mg', 'HIPNOTICOS SEDANTES'),
  ('midazolam ampolla 15 mg/3ml', 'Midazolam ampolla 15 mg/3ml', 'HIPNOTICOS SEDANTES'),
  ('midazolam ampolla 5 mg', 'Midazolam ampolla 5 mg', 'HIPNOTICOS SEDANTES'),
  ('clonazepam oral 2.5mg/ml', 'Clonazepam oral 2.5mg/ml', 'TRANQUILIZANTES'),
  ('tavegil (clemastina) 2 mg ampolla por 2 ml', 'Tavegil (Clemastina) 2 mg Ampolla por 2 Ml', 'ANTIHISTAMINICOS'),
  ('loratadina 10 mg tabletas', 'Loratadina 10 mg Tabletas', 'ANTIHISTAMINICOS'),
  ('salbutamol inhalador', 'Salbutamol inhalador', 'BRONCODILATADORES'),
  ('berodual inhalador (solucion) frasco por 20 ml', 'Berodual inhalador (solucion) frasco por 20 mL', 'BRONCODILATADORES'),
  ('terbutalina gotas para nebulizar', 'Terbutalina Gotas para Nebulizar', 'BRONCODILATADORES'),
  ('teofilina 125 mg blister por 10 tabletas', 'Teofilina 125 mg blister por 10 tabletas', 'BRONCODILATADORES'),
  ('oximetazolina (afrin) 0.05 % gotas nasales adulto', 'Oximetazolina (AFRIN) 0.05 % Gotas Nasales Adulto', 'DESCONGESTIONANTES NASALES'),
  ('oximetazolina (afrin) 0.025 % gotas nasales pediatricas', 'Oximetazolina (AFRIN) 0.025 % Gotas Nasales Pediatricas', 'DESCONGESTIONANTES NASALES'),
  ('metocarbamol tabletas', 'Metocarbamol tabletas', 'RELAJANTES MUSCULARES'),
  ('vecuronio vial 4 mg', 'Vecuronio vial 4 mg', 'RELAJANTES MUSCULARES'),
  ('metoclopramida 10 mg ampolla', 'Metoclopramida 10 mg Ampolla', 'ANTIEMETICOS-DIGESTIVOS'),
  ('metoclopramida 4% gotas', 'Metoclopramida 4% gotas', 'ANTIEMETICOS-DIGESTIVOS'),
  ('hioscina n butil bromuro (buscapina ®) 20 mg / 1ml ampolla', 'Hioscina N Butil Bromuro (Buscapina ®) 20 mg / 1mL ampolla', 'ANTIESPASMODISCOS'),
  ('hioscina n butil bromuro (buscapina ®)+ dipirona ampolla', 'Hioscina N Butil Bromuro (Buscapina ®)+ Dipirona Ampolla', 'ANTIESPASMODISCOS'),
  ('hioscina n butil bromuro (buscapina ®) 10 mg tableta', 'Hioscina N Butil Bromuro (Buscapina ®) 10 mg Tableta', 'ANTIESPASMODISCOS'),
  ('atropina 1 mg/1 ml ampolla por 1 ml', 'Atropina 1 mg/1 mL Ampolla por 1 mL', 'OTROS'),
  ('cloruro de sodio (natrol) 2 meq / ml ampolla por 10 ml', 'Cloruro de Sodio (Natrol) 2 mEq / mL ampolla por 10 mL', 'OTROS'),
  ('cloruro de potasio (katrol ) 2 meq / ml ampolla por 10 ml', 'Cloruro de Potasio (KATROL ) 2 mEq / mL ampolla por 10 mL', 'OTROS'),
  ('acido acetil salicilico (asa)100 mg tabletas blister por 10 tabletas', 'Ácido Acetil Salicilico (ASA)100 mg Tabletas blister por 10 tabletas', 'OTROS'),
  ('cabestrillo adulto', 'Cabestrillo adulto', 'EQUIPOS PARA INMOVILIZACIÓN'),
  ('cabestrillo pediatrico', 'Cabestrillo pediátrico', 'EQUIPOS PARA INMOVILIZACIÓN'),
  ('dipirona 1mg / 2ml ampolla por 1 ml', 'Dipirona 1mg / 2mL Ampolla por 1 mL', 'MEDICAMENTOS'),
  ('metoclopramida 10mg ampolla', 'Metoclopramida 10mg Ampolla', 'MEDICAMENTOS'),
  ('algodon torundas bolsa por 500 gr', 'Algodón Torundas Bolsa por 500 Gr', 'QUIRURGICO Y ACCESORIOS'),
  ('jeringas de 3ml', 'Jeringas de 3ml', 'CIRCULARORIO'),
  ('jeringa de 20 ml', 'Jeringa de 20 ml', 'CIRCULARORIO'),
  ('cloruro de sodio (ssn) 0.9% x 250 ml', 'Cloruro de Sodio (SSN) 0.9% x 250 mL', 'CIRCULARORIO'),
  ('alcohol antiseptico frasco por 700 ml', 'Alcohol Antiseptico Frasco por 700 mL', 'ANTISEPTICOS'),
  ('olivas del fonendoscopio x34', 'OLIVAS DEL FONENDOSCOPIO x34', 'INSUMOS'),
  ('bajalenguas paquete x 50 unidades', 'Bajalenguas paquete x 50 unidades', 'INSUMOS'),
  ('gasa esteril 10x10 paqueta x 5 und', 'gasa esteril 10x10 paqueta x 5 und', 'INSUMOS'),
  ('pulsoximetro', 'Pulsoximetro', 'INSUMOS'),
  ('fonendoscopio', 'Fonendoscopio', 'INSUMOS'),
  ('equipo de organos', 'Equipo de organos', 'INSUMOS'),
  ('tensiometro', 'Tensiometro', 'INSUMOS'),
  ('termometro', 'Termometro', 'INSUMOS'),
  ('glucometro', 'Glucometro', 'INSUMOS')
ON CONFLICT (clave) DO NOTHING;

INSERT INTO farmacia_item_propiedades (item_id, propiedad)
SELECT id, 'DOTACION_FIJA' FROM farmacia_items WHERE clave IN (
  'conjunto para inmovilizacion adulto',
  'conjunto para inmovilizacion pediatrico',
  'camilla secundaria para inmovilizacion espinal con correas',
  'tabla espinal corta',
  'equipo de parto',
  'atril portasueros de dos ganchos',
  'pato hombres',
  'pato mujeres',
  'pinza magill',
  'rinonera',
  'corta anillos',
  'tijera corta todo',
  'cabestrillo adulto',
  'cabestrillo pediatrico',
  'pulsoximetro',
  'fonendoscopio',
  'equipo de organos',
  'tensiometro',
  'termometro',
  'glucometro'
) ON CONFLICT DO NOTHING;

INSERT INTO farmacia_lista_items (lista, item_id, minimo, orden)
SELECT 'AMBULANCIA_TAB', i.id, v.minimo, v.orden FROM (VALUES
  ('agua destilada x 500 ml', 1, 10),
  ('cateter # 16', 2, 20),
  ('cateter # 18', 2, 30),
  ('cateter # 20', 2, 40),
  ('cateter # 22', 2, 50),
  ('cateter # 24', 2, 60),
  ('cloruro de sodio (ssn) 0.9% x 100 ml', 2, 70),
  ('cloruro de sodio (ssn) 0.9% x 500 ml', 6, 80),
  ('dextrosa al 10 % x 500 ml', 1, 90),
  ('dextrosa al 5 % x 500 ml', 2, 100),
  ('equipos de macrogoteo', 6, 110),
  ('equipos de microgoteo', 3, 120),
  ('jeringas de 1 ml', 3, 130),
  ('jeringas de 2 ml', 3, 140),
  ('jeringas de 3 ml', 5, 150),
  ('jeringas de 5 ml', 5, 160),
  ('jeringas de 10 ml', 5, 170),
  ('jeringas de 20 ml', 2, 180),
  ('jeringas de 50 ml', 1, 190),
  ('pericraneal # 19', 1, 200),
  ('pericraneal # 21', 1, 210),
  ('pericraneal # 23', 1, 220),
  ('pericraneal # 25', 1, 230),
  ('torniquete para acceso iv adulto', 1, 240),
  ('torniquete para acceso iv pediatrico', 1, 250),
  ('(hartman) lactato de ringer 500 ml', 4, 260),
  ('ambu adulto vbm', 1, 270),
  ('canula nasal adulto', 2, 280),
  ('kit ventury adulto', 2, 290),
  ('extension o manguera de oxigeno', 2, 300),
  ('humidificador ventury frasco', 2, 310),
  ('humidificador simple frasco', 2, 320),
  ('mascara oxigeno simple adulto', 2, 330),
  ('mascara no reinhalacion adulto', 2, 340),
  ('mascara (kit) de nebulizacion adulto', 2, 350),
  ('canula de guedel # 3 (naranja)', 1, 360),
  ('canula de guedel # 4 (rojo)', 1, 370),
  ('canula de guedel # 5 (morado)', 1, 380),
  ('ambu pediatrico vbm', 1, 390),
  ('canula nasal pediatrica', 2, 400),
  ('kit ventury pediatrico', 2, 410),
  ('mascara oxigeno simple pediatrico', 2, 420),
  ('mascara no reinhalacion pediatrico', 2, 430),
  ('mascara (kit) de nebulizacion pediatrica', 2, 440),
  ('canula de guedel # 0 (gris)', 1, 450),
  ('canula de guedel # 1 (blanco)', 1, 460),
  ('canula de guedel # 2 (verde)', 1, 470),
  ('apositos de gasa y algodon', 5, 480),
  ('algodon torundas paquete x 35 gr', 1, 490),
  ('bajalenguas unidades', 50, 500),
  ('clamp umbilical', 2, 510),
  ('compresas (45 x 45) unidad', 2, 520),
  ('manta termica', 1, 530),
  ('micropore 1" rollo blanco', 2, 540),
  ('esparadrapo 1 "', 2, 550),
  ('pera lavado oido', 1, 560),
  ('hoja de bisturi # 15', 1, 570),
  ('vendaje algodon 4*5', 1, 580),
  ('vendaje algodon 5*5', 1, 590),
  ('vendaje elastico 4*5', 2, 600),
  ('vendaje elastico 5*5', 2, 610),
  ('vendaje elastico 6*5', 2, 620),
  ('vendaje gasa 4*5', 2, 630),
  ('vendaje gasa 5*5', 2, 640),
  ('vendaje gasa 6*5', 2, 650),
  ('vendaje triangular', 2, 660),
  ('alcohol antiseptico frasco por 300ml', 1, 670),
  ('clorhexidina jabon quirurgico', 1, 680),
  ('clorhexidina solucion antiseptica', 1, 690),
  ('gel anti-bacterial x 250 ml', 1, 700),
  ('sonda nelaton # 16', 1, 710),
  ('sonda nelaton # 18', 1, 720),
  ('sonda nasogastrica # 6', 1, 730),
  ('sonda nasogastrica # 8', 1, 740),
  ('sonda nasogastrica # 10', 1, 750),
  ('sonda nasogastrica # 12', 1, 760),
  ('sonda nasogastrica # 14', 1, 770),
  ('sonda nasogastrica # 16', 1, 780),
  ('sonda succion # 8', 1, 790),
  ('sonda succion # 16', 1, 800),
  ('guante de examen talla s', 1, 810),
  ('guantes de examen talla m', 1, 820),
  ('guantes de examen talla l', 1, 830),
  ('mascara nasobucal (tapabocas) por 50 unidades', 12, 840),
  ('sabana desechable resortada', 6, 850),
  ('batas desechables para pacientes', 6, 860),
  ('electrodos para monitor de signos vitales', 10, 870),
  ('lancetas para glucometros', 25, 880),
  ('tirillas para glucometros', 25, 890),
  ('parche para dea pediatrico (par)', 1, 900),
  ('parche para dea adulto (par)', 1, 910),
  ('conjunto para inmovilizacion adulto', 1, 920),
  ('conjunto para inmovilizacion pediatrico', 1, 930),
  ('camilla secundaria para inmovilizacion espinal con correas', 1, 940),
  ('tabla espinal corta', 1, 950),
  ('equipo de parto', 1, 960),
  ('atril portasueros de dos ganchos', 1, 970),
  ('pato hombres', 1, 980),
  ('pato mujeres', 1, 990),
  ('pinza magill', 1, 1000),
  ('rinonera', 1, 1010),
  ('corta anillos', 1, 1020),
  ('tijera corta todo', 1, 1030),
  ('guardian 0.5 lt', 2, 1040)
) AS v(clave, minimo, orden) JOIN farmacia_items i ON i.clave = v.clave
ON CONFLICT (lista, item_id) DO NOTHING;

INSERT INTO farmacia_lista_items (lista, item_id, minimo, orden)
SELECT 'AMBULANCIA_TAM', i.id, v.minimo, v.orden FROM (VALUES
  ('agua destilada x 500 ml', 1, 10),
  ('cateter # 16', 2, 20),
  ('cateter # 18', 2, 30),
  ('cateter # 20', 2, 40),
  ('cateter # 22', 2, 50),
  ('cateter # 24', 2, 60),
  ('cloruro de sodio (ssn) 0.9% x 100 ml', 2, 70),
  ('cloruro de sodio (ssn) 0.9% x 500 ml', 6, 80),
  ('dextrosa al 10 % x 500 ml', 1, 90),
  ('dextrosa al 5 % x 500 ml', 2, 100),
  ('equipos de macrogoteo', 6, 110),
  ('equipos de microgoteo', 3, 120),
  ('jeringas de 1 ml', 3, 130),
  ('jeringas de 2 ml', 3, 140),
  ('jeringas de 3 ml', 5, 150),
  ('jeringas de 5 ml', 5, 160),
  ('jeringas de 10 ml', 5, 170),
  ('jeringas de 20 ml', 2, 180),
  ('jeringas de 50 ml', 1, 190),
  ('pericraneal # 19', 1, 200),
  ('pericraneal # 21', 1, 210),
  ('pericraneal # 23', 1, 220),
  ('pericraneal # 25', 1, 230),
  ('torniquete para acceso iv adulto', 1, 240),
  ('torniquete para acceso iv pediatrico', 1, 250),
  ('(hartman) lactato de ringer 500 ml', 4, 260),
  ('ambu adulto vbm', 1, 270),
  ('canula nasal adulto', 2, 280),
  ('kit ventury adulto', 2, 290),
  ('extension o manguera de oxigeno', 2, 300),
  ('humidificador ventury frasco', 2, 310),
  ('humidificador simple frasco', 2, 320),
  ('mascara oxigeno simple adulto', 2, 330),
  ('mascara no reinhalacion adulto', 2, 340),
  ('mascara (kit) de nebulizacion adulto', 2, 350),
  ('canula de guedel # 3 (naranja)', 1, 360),
  ('canula de guedel # 4 (rojo)', 1, 370),
  ('canula de guedel # 5 (morado)', 1, 380),
  ('ambu pediatrico vbm', 1, 390),
  ('canula nasal pediatrica', 2, 400),
  ('kit ventury pediatrico', 2, 410),
  ('mascara oxigeno simple pediatrico', 2, 420),
  ('mascara no reinhalacion pediatrico', 2, 430),
  ('mascara (kit) de nebulizacion pediatrica', 2, 440),
  ('canula de guedel # 0 (gris)', 1, 450),
  ('canula de guedel # 1 (blanco)', 1, 460),
  ('canula de guedel # 2 (verde)', 1, 470),
  ('apositos de gasa y algodon', 5, 480),
  ('algodon torundas paquete x 35 gr', 1, 490),
  ('bajalenguas unidades', 50, 500),
  ('clamp umbilical', 2, 510),
  ('compresas (45 x 45) unidad', 2, 520),
  ('manta termica', 1, 530),
  ('micropore 1" rollo blanco', 2, 540),
  ('esparadrapo 1 "', 2, 550),
  ('pera lavado oido', 1, 560),
  ('hoja de bisturi # 15', 1, 570),
  ('vendaje algodon 4*5', 1, 580),
  ('vendaje algodon 5*5', 1, 590),
  ('vendaje elastico 4*5', 2, 600),
  ('vendaje elastico 5*5', 2, 610),
  ('vendaje elastico 6*5', 2, 620),
  ('vendaje gasa 4*5', 2, 630),
  ('vendaje gasa 5*5', 2, 640),
  ('vendaje gasa 6*5', 2, 650),
  ('vendaje triangular', 2, 660),
  ('alcohol antiseptico frasco por 300ml', 1, 670),
  ('clorhexidina jabon quirurgico', 1, 680),
  ('clorhexidina solucion antiseptica', 1, 690),
  ('gel anti-bacterial x 250 ml', 1, 700),
  ('sonda nelaton # 16', 1, 710),
  ('sonda nelaton # 18', 1, 720),
  ('sonda nasogastrica # 6', 1, 730),
  ('sonda nasogastrica # 8', 1, 740),
  ('sonda nasogastrica # 10', 1, 750),
  ('sonda nasogastrica # 12', 1, 760),
  ('sonda nasogastrica # 14', 1, 770),
  ('sonda nasogastrica # 16', 1, 780),
  ('sonda succion # 8', 1, 790),
  ('sonda succion # 16', 1, 800),
  ('guante de examen talla s', 1, 810),
  ('guantes de examen talla m', 1, 820),
  ('guantes de examen talla l', 1, 830),
  ('mascara nasobucal (tapabocas) por 50 unidades', 12, 840),
  ('sabana desechable resortada', 6, 850),
  ('batas desechables para pacientes', 6, 860),
  ('buretrol', 2, 870),
  ('nariz de camello', 2, 880),
  ('mascara laringea adulto', 1, 890),
  ('mascara laringea pediatrica', 1, 900),
  ('cateter intraoseo adulto', 1, 910),
  ('cateter intraoseo pediatrico', 1, 920),
  ('guia endotraqueal adulto', 1, 930),
  ('guia endotraqueal pediatrico', 1, 940),
  ('tubo endotraqueal # 3.0', 2, 950),
  ('tubo endotraqueal # 3.5', 2, 960),
  ('tubo endotraqueal # 4.0', 2, 970),
  ('tubo endotraqueal # 4.5', 2, 980),
  ('tubo endotraqueal # 5.0', 2, 990),
  ('tubo endotraqueal # 5.5', 2, 1000),
  ('tubo endotraqueal # 6.0', 2, 1010),
  ('tubo endotraqueal # 6.5', 2, 1020),
  ('tubo endotraqueal # 7.0', 2, 1030),
  ('tubo endotroqueal # 7.5', 2, 1040),
  ('tubo endotraqueal # 8.0', 2, 1050),
  ('adrenalina 1 mg /1 ml ampolla por 1ml', 10, 1060),
  ('amiodarona 150 mg / 3ml ampolla ampolla por 3ml', 5, 1070),
  ('metoprolol 1 mg ampolla', 2, 1080),
  ('furosemida 20 mg / 3ml ampolla', 5, 1090),
  ('dinitrato de isosorbida (isordil) 5 mg tableta sl', 20, 1100),
  ('captopril 25 mg tabletas frasco por 30 tabletas', 10, 1110),
  ('captopril 50 mgtabletas frasco por 30 tabletas', 10, 1120),
  ('nifedipino 10 mg tabletas', 10, 1130),
  ('sulfadiazina de plata al 2 % crema 30 gr', 1, 1140),
  ('acetaminofen 500 mg tabletas blister por 10 tabletas', 10, 1150),
  ('ibuprofeno 400 mg tabletas', 10, 1160),
  ('diclofenaco 75 mg / 3ml ampolla por 3 ml', 10, 1170),
  ('tramal 50 mg /ml ampolla por 1ml', 5, 1180),
  ('dipirona ampolla 1,0 mg', 5, 1190),
  ('hidrxido de aluminio y /o magnesio', 1, 1200),
  ('lidocaina sin epinefrina al 2 % solucion inyectable', 1, 1210),
  ('lidocaina 1% solucion inyectable con epinefrina', 1, 1220),
  ('lidocaina al 2 % jalea', 1, 1230),
  ('betametasona 4 mg/ 1ml ampolla por 1 ml', 5, 1240),
  ('dexametasona 4 mg / 1 ml ampolla por 1 ml', 5, 1250),
  ('hidrocortisona 100 mg vial ampolla', 5, 1260),
  ('fenitoina sodica (epamin) 250 mg ampolla', 2, 1270),
  ('haloperidol 5 mg ampolla', 5, 1280),
  ('diazepam ampolla 10 mg', 2, 1290),
  ('midazolam ampolla 15 mg/3ml', 2, 1300),
  ('midazolam ampolla 5 mg', 5, 1310),
  ('clonazepam oral 2.5mg/ml', 2, 1320),
  ('tavegil (clemastina) 2 mg ampolla por 2 ml', 1, 1330),
  ('loratadina 10 mg tabletas', 10, 1340),
  ('salbutamol inhalador', 1, 1350),
  ('berodual inhalador (solucion) frasco por 20 ml', 1, 1360),
  ('terbutalina gotas para nebulizar', 1, 1370),
  ('teofilina 125 mg blister por 10 tabletas', 10, 1380),
  ('oximetazolina (afrin) 0.05 % gotas nasales adulto', 1, 1390),
  ('oximetazolina (afrin) 0.025 % gotas nasales pediatricas', 1, 1400),
  ('metocarbamol tabletas', 10, 1410),
  ('vecuronio vial 4 mg', 1, 1420),
  ('metoclopramida 10 mg ampolla', 5, 1430),
  ('metoclopramida 4% gotas', 1, 1440),
  ('hioscina n butil bromuro (buscapina ®) 20 mg / 1ml ampolla', 5, 1450),
  ('hioscina n butil bromuro (buscapina ®)+ dipirona ampolla', 2, 1460),
  ('hioscina n butil bromuro (buscapina ®) 10 mg tableta', 10, 1470),
  ('atropina 1 mg/1 ml ampolla por 1 ml', 5, 1480),
  ('cloruro de sodio (natrol) 2 meq / ml ampolla por 10 ml', 5, 1490),
  ('cloruro de potasio (katrol ) 2 meq / ml ampolla por 10 ml', 5, 1500),
  ('acido acetil salicilico (asa)100 mg tabletas blister por 10 tabletas', 10, 1510),
  ('electrodos para monitor de signos vitales', 10, 1520),
  ('lancetas para glucometros', 25, 1530),
  ('tirillas para glucometros', 25, 1540),
  ('parche para dea pediatrico (par)', 1, 1550),
  ('parche para dea adulto (par)', 1, 1560),
  ('conjunto para inmovilizacion adulto', 1, 1570),
  ('conjunto para inmovilizacion pediatrico', 1, 1580),
  ('cabestrillo adulto', 1, 1590),
  ('cabestrillo pediatrico', 1, 1600),
  ('camilla secundaria para inmovilizacion espinal con correas', 1, 1610),
  ('tabla espinal corta', 1, 1620),
  ('equipo de parto', 1, 1630),
  ('atril portasueros de dos ganchos', 1, 1640),
  ('pato hombres', 1, 1650),
  ('pato mujeres', 1, 1660),
  ('pinza magill', 1, 1670),
  ('rinonera', 1, 1680),
  ('corta anillos', 1, 1690),
  ('tijera corta todo', 1, 1700),
  ('guardian 0.5 lt', 2, 1710)
) AS v(clave, minimo, orden) JOIN farmacia_items i ON i.clave = v.clave
ON CONFLICT (lista, item_id) DO NOTHING;

INSERT INTO farmacia_lista_items (lista, item_id, minimo, orden)
SELECT 'DOMICILIARIA', i.id, v.minimo, v.orden FROM (VALUES
  ('dexametasona 4 mg / 1 ml ampolla por 1 ml', 8, 10),
  ('diclofenaco 75 mg / 3ml ampolla por 3 ml', 8, 20),
  ('dipirona 1mg / 2ml ampolla por 1 ml', 8, 30),
  ('hioscina n butil bromuro (buscapina ®) 20 mg / 1ml ampolla', 5, 40),
  ('metoclopramida 10mg ampolla', 5, 50),
  ('tramal 50 mg /ml ampolla por 1ml', 3, 60),
  ('algodon torundas bolsa por 500 gr', 1, 70),
  ('micropore 1" rollo blanco', 1, 80),
  ('jeringas de 3ml', 10, 90),
  ('jeringas de 5 ml', 10, 100),
  ('jeringa de 20 ml', 2, 110),
  ('cateter # 18', 2, 120),
  ('cateter # 20', 2, 130),
  ('cateter # 22', 2, 140),
  ('cateter # 24', 2, 150),
  ('equipos de macrogoteo', 2, 160),
  ('equipos de microgoteo', 2, 170),
  ('cloruro de sodio (ssn) 0.9% x 100 ml', 2, 180),
  ('cloruro de sodio (ssn) 0.9% x 250 ml', 2, 190),
  ('cloruro de sodio (ssn) 0.9% x 500 ml', 2, 200),
  ('alcohol antiseptico frasco por 700 ml', 1, 210),
  ('guardian 0.5 lt', 2, 220),
  ('olivas del fonendoscopio x34', 10, 230),
  ('guantes de examen talla m', 1, 240),
  ('guantes de examen talla l', 2, 250),
  ('guante de examen talla s', 5, 260),
  ('bajalenguas paquete x 50 unidades', 10, 270),
  ('gasa esteril 10x10 paqueta x 5 und', 2, 280),
  ('mascara nasobucal (tapabocas) por 50 unidades', 5, 290),
  ('pulsoximetro', 1, 300),
  ('fonendoscopio', 1, 310),
  ('equipo de organos', 1, 320),
  ('tensiometro', 1, 330),
  ('termometro', 1, 340),
  ('glucometro', 1, 350)
) AS v(clave, minimo, orden) JOIN farmacia_items i ON i.clave = v.clave
ON CONFLICT (lista, item_id) DO NOTHING;

-- Marca de control: ítem cuyo nombre contiene el principio activo o un alias, como palabra completa.
UPDATE farmacia_items i SET principio_control_id = p.id
FROM farmacia_principios_control p
WHERE i.principio_control_id IS NULL
  AND EXISTS (SELECT 1 FROM unnest(p.clave || p.alias) AS n WHERE i.clave ~ ('\m' || n || '\M'));

INSERT INTO farmacia_item_propiedades (item_id, propiedad)
SELECT id, 'CONTROL' FROM farmacia_items WHERE principio_control_id IS NOT NULL
ON CONFLICT DO NOTHING;

-- Una ubicación por ambulancia, con la lista de su tipo.
INSERT INTO farmacia_ubicaciones (tipo, nombre, lista, vehicle_id, operational_center_id)
SELECT 'VEHICULO', v.placa, v.tipo_vehiculo, v.id, v.centro_operativo_id
FROM vehicles v
WHERE v.tipo_vehiculo IN ('AMBULANCIA_TAB', 'AMBULANCIA_TAM')
ON CONFLICT (vehicle_id) DO NOTHING;

-- Retiro de «Dotación» (060–062): el conteo de farmacia la reemplaza. Se conserva el historial.
UPDATE checklist_items SET activo = false WHERE lista = 'DOTACION' AND activo;

-- ── Quién cuenta y conteo ciego ─────────────────────────────────────────────

CREATE OR REPLACE FUNCTION farmacia_puede_contar(p_ubicacion_id BIGINT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT get_user_role() IN ('ADMIN', 'FARMACIA') OR EXISTS (
    SELECT 1 FROM farmacia_ubicaciones u
    WHERE u.id = p_ubicacion_id AND u.activo AND (
      (u.tipo = 'VEHICULO' AND EXISTS (
        SELECT 1 FROM vehicle_assignments va
        WHERE va.vehicle_id = u.vehicle_id AND va.user_id = auth.uid() AND va.activo
          AND va.rol_en_turno IN ('AUXILIAR_ENFERMERIA', 'MEDICO')
          AND va.fecha_inicio <= hoy_bogota() AND (va.fecha_fin IS NULL OR va.fecha_fin >= hoy_bogota())))
      OR (u.tipo = 'MALETIN_MEDICO' AND u.user_id = auth.uid())
      OR (u.tipo NOT IN ('VEHICULO', 'MALETIN_MEDICO') AND EXISTS (
        SELECT 1 FROM farmacia_ubicacion_responsables r WHERE r.ubicacion_id = u.id AND r.user_id = auth.uid()))
    ));
$$;
REVOKE ALL ON FUNCTION farmacia_puede_contar(BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmacia_puede_contar(BIGINT) TO authenticated;

-- Saldo vivo: último conteo de cada ítem más los movimientos posteriores. Respeta la RLS de quien consulta.
CREATE OR REPLACE VIEW farmacia_saldos WITH (security_invoker = true) AS
SELECT u.id AS ubicacion_id, li.item_id, li.minimo,
       uc.cantidad AS ultimo_conteo, uc.created_at AS ultimo_conteo_at,
       CASE WHEN uc.cantidad IS NULL AND m.delta IS NULL THEN NULL
            ELSE COALESCE(uc.cantidad, 0) + COALESCE(m.delta, 0) END AS saldo
FROM farmacia_ubicaciones u
JOIN farmacia_lista_items li ON li.lista = u.lista
LEFT JOIN LATERAL (
  SELECT ci.cantidad, c.created_at FROM farmacia_conteo_items ci JOIN farmacia_conteos c ON c.id = ci.conteo_id
  WHERE c.ubicacion_id = u.id AND ci.item_id = li.item_id ORDER BY c.created_at DESC LIMIT 1
) uc ON true
LEFT JOIN LATERAL (
  SELECT SUM(mv.cantidad)::INTEGER AS delta FROM farmacia_movimientos mv
  WHERE mv.ubicacion_id = u.id AND mv.item_id = li.item_id AND (uc.created_at IS NULL OR mv.created_at > uc.created_at)
) m ON true
WHERE u.activo;

-- Registra un conteo completo (todos los ítems de la lista de la ubicación) y guarda el esperado de cada uno.
-- p_items: [{"item_id": 1, "cantidad": 3}, ...]. Devuelve el id del conteo.
CREATE OR REPLACE FUNCTION farmacia_registrar_conteo(p_ubicacion_id BIGINT, p_items JSONB, p_observacion TEXT DEFAULT NULL,
                                                     p_al_cierre BOOLEAN DEFAULT false)
RETURNS BIGINT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_lista   TEXT;
  v_id      BIGINT;
  v_faltan  INTEGER;
  v_sobran  INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sin sesión' USING ERRCODE = '42501'; END IF;
  IF NOT farmacia_puede_contar(p_ubicacion_id) THEN
    RAISE EXCEPTION 'No tienes asignada esta ubicación hoy' USING ERRCODE = '42501';
  END IF;
  SELECT lista INTO v_lista FROM farmacia_ubicaciones WHERE id = p_ubicacion_id AND activo;
  IF v_lista IS NULL THEN RAISE EXCEPTION 'La ubicación no tiene lista de inventario' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM farmacia_lista_items WHERE lista = v_lista) THEN
    RAISE EXCEPTION 'La lista de esta ubicación todavía no tiene ítems' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' THEN RAISE EXCEPTION 'Conteo inválido' USING ERRCODE = '22023'; END IF;

  CREATE TEMP TABLE IF NOT EXISTS _conteo (item_id BIGINT PRIMARY KEY, cantidad INTEGER NOT NULL CHECK (cantidad >= 0))
    ON COMMIT DROP;
  TRUNCATE _conteo;
  INSERT INTO _conteo SELECT (e->>'item_id')::BIGINT, (e->>'cantidad')::INTEGER FROM jsonb_array_elements(p_items) e;

  SELECT count(*) INTO v_faltan FROM farmacia_lista_items li JOIN farmacia_items i ON i.id = li.item_id AND i.activo
  WHERE li.lista = v_lista AND NOT EXISTS (SELECT 1 FROM _conteo c WHERE c.item_id = li.item_id);
  SELECT count(*) INTO v_sobran FROM _conteo c
  WHERE NOT EXISTS (SELECT 1 FROM farmacia_lista_items li WHERE li.lista = v_lista AND li.item_id = c.item_id);
  IF v_faltan > 0 THEN RAISE EXCEPTION 'Faltan % ítems por contar', v_faltan USING ERRCODE = '22023'; END IF;
  IF v_sobran > 0 THEN RAISE EXCEPTION 'Hay % ítems que no son de esta lista', v_sobran USING ERRCODE = '22023'; END IF;

  INSERT INTO farmacia_conteos (ubicacion_id, user_id, al_cierre, observacion)
  VALUES (p_ubicacion_id, auth.uid(), COALESCE(p_al_cierre, false), NULLIF(btrim(p_observacion), ''))
  RETURNING id INTO v_id;

  INSERT INTO farmacia_conteo_items (conteo_id, item_id, cantidad, esperado, minimo)
  SELECT v_id, c.item_id, c.cantidad, s.saldo, li.minimo
  FROM _conteo c
  JOIN farmacia_lista_items li ON li.lista = v_lista AND li.item_id = c.item_id
  LEFT JOIN farmacia_saldos s ON s.ubicacion_id = p_ubicacion_id AND s.item_id = c.item_id;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION farmacia_registrar_conteo(BIGINT, JSONB, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION farmacia_registrar_conteo(BIGINT, JSONB, TEXT, BOOLEAN) TO authenticated;

-- ── RLS ─────────────────────────────────────────────────────────────────────

ALTER TABLE farmacia_principios_control     ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmacia_propiedades            ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmacia_items                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmacia_item_propiedades       ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmacia_listas                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmacia_lista_items            ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmacia_ubicaciones            ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmacia_ubicacion_responsables ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmacia_conteos                ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmacia_conteo_items           ENABLE ROW LEVEL SECURITY;
ALTER TABLE farmacia_movimientos            ENABLE ROW LEVEL SECURITY;

-- Catálogo, listas y ubicaciones: los lee cualquier usuario con sesión; los edita FARMACIA o ADMIN.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['farmacia_principios_control', 'farmacia_propiedades', 'farmacia_items',
                           'farmacia_item_propiedades', 'farmacia_listas', 'farmacia_lista_items', 'farmacia_ubicaciones']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT TO authenticated USING (true)', t || '_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_write', t);
    EXECUTE format($p$CREATE POLICY %I ON %I FOR ALL TO authenticated
      USING (get_user_role() IN ('ADMIN', 'FARMACIA')) WITH CHECK (get_user_role() IN ('ADMIN', 'FARMACIA'))$p$, t || '_write', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS farmacia_ubicacion_responsables_select ON farmacia_ubicacion_responsables;
CREATE POLICY farmacia_ubicacion_responsables_select ON farmacia_ubicacion_responsables FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR get_user_role() IN ('ADMIN', 'FARMACIA'));
DROP POLICY IF EXISTS farmacia_ubicacion_responsables_write ON farmacia_ubicacion_responsables;
CREATE POLICY farmacia_ubicacion_responsables_write ON farmacia_ubicacion_responsables FOR ALL TO authenticated
  USING (get_user_role() IN ('ADMIN', 'FARMACIA')) WITH CHECK (get_user_role() IN ('ADMIN', 'FARMACIA'));

-- Conteos: cada quien ve los suyos; FARMACIA, ADMIN, REGULACION (¿ya contaron?), GERENCIAL y ANALISTA ven todos.
-- Nadie los escribe directo: solo farmacia_registrar_conteo. Sin UPDATE ni DELETE: son formatos inmutables.
REVOKE INSERT, UPDATE, DELETE ON farmacia_conteos, farmacia_conteo_items FROM anon, authenticated;
DROP POLICY IF EXISTS farmacia_conteos_select ON farmacia_conteos;
CREATE POLICY farmacia_conteos_select ON farmacia_conteos FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid())
         OR get_user_role() IN ('ADMIN', 'FARMACIA', 'REGULACION', 'GERENCIAL', 'ANALISTA'));
DROP POLICY IF EXISTS farmacia_conteo_items_select ON farmacia_conteo_items;
CREATE POLICY farmacia_conteo_items_select ON farmacia_conteo_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM farmacia_conteos c WHERE c.id = conteo_id));

-- Movimientos: solo INSERT. Por ahora los registra FARMACIA o ADMIN (reposición, trasvase, baja); los ven ellos,
-- GERENCIAL, ANALISTA y quien puede contar esa ubicación.
REVOKE UPDATE, DELETE ON farmacia_movimientos FROM anon, authenticated;
DROP POLICY IF EXISTS farmacia_movimientos_select ON farmacia_movimientos;
CREATE POLICY farmacia_movimientos_select ON farmacia_movimientos FOR SELECT TO authenticated
  USING (get_user_role() IN ('ADMIN', 'FARMACIA', 'GERENCIAL', 'ANALISTA') OR farmacia_puede_contar(ubicacion_id));
DROP POLICY IF EXISTS farmacia_movimientos_insert ON farmacia_movimientos;
CREATE POLICY farmacia_movimientos_insert ON farmacia_movimientos FOR INSERT TO authenticated
  WITH CHECK (get_user_role() IN ('ADMIN', 'FARMACIA') AND user_id = (SELECT auth.uid()));

-- ── Reportes sobre una novedad ya abierta ──────────────────────────────────

CREATE TABLE IF NOT EXISTS incident_reportes (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  incident_id   INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id),
  cierre_id     BIGINT REFERENCES ovem_cierres_turno(id) ON DELETE SET NULL,
  nota          TEXT NOT NULL CHECK (char_length(btrim(nota)) BETWEEN 3 AND 1000),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_incident_reportes_incident ON incident_reportes (incident_id, created_at);

ALTER TABLE incident_reportes ENABLE ROW LEVEL SECURITY;
-- Lo ve quien ve la novedad (hereda la RLS de incidents). Lo escribe quien la ve, con su usuario, mientras siga abierta o en proceso.
-- Sin UPDATE ni DELETE: es historial.
REVOKE UPDATE, DELETE ON incident_reportes FROM anon, authenticated;
DROP POLICY IF EXISTS incident_reportes_select ON incident_reportes;
CREATE POLICY incident_reportes_select ON incident_reportes FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM incidents i WHERE i.id = incident_id));
DROP POLICY IF EXISTS incident_reportes_insert ON incident_reportes;
CREATE POLICY incident_reportes_insert ON incident_reportes FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND get_user_role() IN ('OVEM', 'ADMIN', 'MANTENIMIENTO', 'REGULACION')
    AND EXISTS (SELECT 1 FROM incidents i WHERE i.id = incident_id AND i.estado IN ('ABIERTO', 'EN_PROCESO'))
  );
