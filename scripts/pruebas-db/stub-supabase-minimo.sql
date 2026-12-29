-- Stub mínimo de Supabase y de las tablas que toca la 159, para probarla en un Postgres desechable (nunca en la BD compartida).
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
DO $$ BEGIN CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE FUNCTION get_user_role(p_user_id uuid DEFAULT auth.uid()) RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.role', true), '') $$;
-- tiene_permiso (170/172) con la siembra de hoy de los dos permisos de la 159.
CREATE FUNCTION tiene_permiso(p_codigo text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE p_codigo
    WHEN 'vehiculos.gestionar.circulacion' THEN get_user_role() = 'ADMIN'
    WHEN 'vehiculos.ver.circulacion' THEN get_user_role() IN ('ADMIN', 'ANALISTA', 'GERENCIAL', 'MANTENIMIENTO', 'REGULACION', 'COORDINACION')
    ELSE false END
$$;
CREATE TYPE vehicle_status AS ENUM ('OPERATIVO','FUERA_DE_SERVICIO');
CREATE TABLE vehicles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), placa text NOT NULL, estado_actual vehicle_status NOT NULL DEFAULT 'OPERATIVO', km_actual int, updated_at timestamptz DEFAULT now());
CREATE TABLE daily_checks (id serial PRIMARY KEY, user_id uuid, vehicle_id uuid NOT NULL REFERENCES vehicles(id), fecha date NOT NULL);
CREATE TABLE vehicle_assignments (id serial PRIMARY KEY, user_id uuid, vehicle_id uuid NOT NULL REFERENCES vehicles(id), fecha_inicio date NOT NULL, fecha_fin date, activo boolean DEFAULT true);
CREATE TABLE vehicle_titulares (id bigserial PRIMARY KEY, vehicle_id uuid NOT NULL REFERENCES vehicles(id), user_id uuid NOT NULL, posicion smallint NOT NULL, desde date NOT NULL, hasta date, CHECK (hasta IS NULL OR hasta >= desde));
CREATE TABLE vehicle_operacion_diaria (id bigserial PRIMARY KEY, fecha date NOT NULL, vehicle_id uuid NOT NULL REFERENCES vehicles(id), user_id uuid NOT NULL, origen varchar(20) NOT NULL DEFAULT 'TITULAR', UNIQUE (fecha, vehicle_id, user_id));
CREATE TABLE vehicle_solicitudes_asignacion (id bigserial PRIMARY KEY, vehicle_id uuid NOT NULL REFERENCES vehicles(id), user_id uuid NOT NULL, fecha date NOT NULL, estado varchar(12) NOT NULL DEFAULT 'PENDIENTE', revisado_por uuid, revisado_at timestamptz, nota_revision text,
  CHECK (estado = 'PENDIENTE' OR (revisado_por IS NOT NULL AND revisado_at IS NOT NULL)), CHECK (estado <> 'RECHAZADA' OR length(btrim(coalesce(nota_revision, ''))) >= 5));
CREATE TABLE vehicle_no_apto_solicitudes (id bigserial PRIMARY KEY, vehicle_id uuid NOT NULL REFERENCES vehicles(id), estado varchar(10) NOT NULL DEFAULT 'PENDIENTE', revisado_por uuid, revisado_at timestamptz, nota_revision text,
  CHECK (estado = 'PENDIENTE' OR (revisado_por IS NOT NULL AND revisado_at IS NOT NULL)), CHECK (estado <> 'RECHAZADA' OR length(btrim(coalesce(nota_revision, ''))) >= 5));
CREATE TABLE medical_services (id serial PRIMARY KEY, vehicle_id uuid REFERENCES vehicles(id), etapa text, fecha_hora_programacion timestamptz);
CREATE TABLE maintenance_records (id_manto serial PRIMARY KEY, vehicle_id uuid NOT NULL REFERENCES vehicles(id), valor numeric);
CREATE TABLE fuel_logs (id serial PRIMARY KEY, vehicle_id uuid NOT NULL REFERENCES vehicles(id), fecha date);
CREATE TABLE vehicle_maintenance_log (id serial PRIMARY KEY, vehicle_id uuid NOT NULL REFERENCES vehicles(id), fecha_realizado date);
