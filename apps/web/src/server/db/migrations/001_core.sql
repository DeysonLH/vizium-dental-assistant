-- VIZIUM Assistant — esquema núcleo (multi-cliente). Compatible con PostgreSQL 15+ / Supabase / PGlite.
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE clinics (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug          text NOT NULL UNIQUE,
  name          text NOT NULL,
  vertical      text NOT NULL DEFAULT 'dental',
  timezone      text NOT NULL DEFAULT 'America/Lima',
  currency      text NOT NULL DEFAULT 'PEN',
  settings      jsonb NOT NULL DEFAULT '{}'::jsonb,
  branding      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id      uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  email          text NOT NULL,
  full_name      text NOT NULL,
  role           text NOT NULL CHECK (role IN ('owner','admin','recepcion','finanzas')),
  password_hash  text NOT NULL,
  active         boolean NOT NULL DEFAULT true,
  failed_logins  int NOT NULL DEFAULT 0,
  locked_until   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email)
);

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clinic_id   uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  user_agent  text
);

CREATE TABLE staff (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id   uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  full_name   text NOT NULL,
  specialty   text NOT NULL,
  active      boolean NOT NULL DEFAULT true
);

CREATE TABLE services (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id     uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  name          text NOT NULL,
  price         numeric(10,2) NOT NULL CHECK (price >= 0),
  duration_min  int NOT NULL CHECK (duration_min > 0),
  active        boolean NOT NULL DEFAULT true
);

CREATE TABLE patients (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id        uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  full_name        text NOT NULL,
  document_id      text,
  phone            text,
  email            text,
  consent_contact  boolean NOT NULL DEFAULT false,
  opted_out        boolean NOT NULL DEFAULT false,
  last_visit_at    timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE appointments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id   uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  patient_id  uuid NOT NULL REFERENCES patients(id),
  staff_id    uuid NOT NULL REFERENCES staff(id),
  service_id  uuid NOT NULL REFERENCES services(id),
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  status      text NOT NULL DEFAULT 'programada'
              CHECK (status IN ('programada','confirmada','cancelada','atendida','no_asistio')),
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  -- Evita reservas duplicadas/solapadas para el mismo profesional (excepto canceladas).
  EXCLUDE USING gist (staff_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status <> 'cancelada')
);
CREATE INDEX appointments_clinic_start ON appointments (clinic_id, starts_at);

CREATE TABLE charges (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id    uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  patient_id   uuid NOT NULL REFERENCES patients(id),
  concept      text NOT NULL,
  amount       numeric(10,2) NOT NULL CHECK (amount > 0),
  paid_amount  numeric(10,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  due_date     date NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (paid_amount <= amount)
);
CREATE INDEX charges_clinic_due ON charges (clinic_id, due_date);

CREATE TABLE payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id      uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  charge_id      uuid NOT NULL REFERENCES charges(id),
  amount         numeric(10,2) NOT NULL CHECK (amount > 0),
  method         text NOT NULL CHECK (method IN ('efectivo','tarjeta','yape','plin','transferencia')),
  paid_at        timestamptz NOT NULL DEFAULT now(),
  registered_by  uuid REFERENCES users(id)
);

CREATE TABLE inventory_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id   uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  name        text NOT NULL,
  category    text NOT NULL,
  unit        text NOT NULL,
  stock       numeric(10,2) NOT NULL CHECK (stock >= 0),
  min_stock   numeric(10,2) NOT NULL CHECK (min_stock >= 0),
  expires_on  date,
  supplier    text
);

CREATE TABLE conversations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id   uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id),
  title       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE messages (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id        uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  conversation_id  uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role             text NOT NULL CHECK (role IN ('user','assistant')),
  channel          text NOT NULL DEFAULT 'texto' CHECK (channel IN ('texto','voz')),
  content          text NOT NULL,
  meta             jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE task_runs (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id        uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  agent            text NOT NULL,
  tool             text NOT NULL,
  trigger          text NOT NULL CHECK (trigger IN ('texto','voz','programado','aprobacion','manual')),
  status           text NOT NULL CHECK (status IN ('en_curso','completada','fallida','pendiente_aprobacion','rechazada')),
  summary          text,
  input            jsonb NOT NULL DEFAULT '{}'::jsonb,
  output           jsonb,
  error            text,
  actor_user_id    uuid REFERENCES users(id),
  idempotency_key  text,
  external_ref     text,
  started_at       timestamptz NOT NULL DEFAULT now(),
  finished_at      timestamptz,
  duration_ms      int
);
CREATE UNIQUE INDEX task_runs_idem ON task_runs (clinic_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX task_runs_clinic_started ON task_runs (clinic_id, started_at DESC);

CREATE TABLE approvals (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id        uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  action           text NOT NULL,
  title            text NOT NULL,
  description      text NOT NULL,
  risk             text NOT NULL CHECK (risk IN ('medio','alto','critico')),
  payload          jsonb NOT NULL,
  required_role    text NOT NULL DEFAULT 'owner',
  status           text NOT NULL DEFAULT 'pendiente'
                   CHECK (status IN ('pendiente','aprobada','rechazada','ejecutada','fallida','expirada')),
  requested_by     text NOT NULL,
  requested_user   uuid REFERENCES users(id),
  decided_by       uuid REFERENCES users(id),
  decided_at       timestamptz,
  decision_note    text,
  task_run_id      uuid REFERENCES task_runs(id),
  result           jsonb,
  idempotency_key  text NOT NULL,
  expires_at       timestamptz NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, idempotency_key)
);

CREATE TABLE notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id   uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  level       text NOT NULL CHECK (level IN ('info','aviso','critico')),
  title       text NOT NULL,
  body        text NOT NULL,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reports (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id   uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  title       text NOT NULL,
  format      text NOT NULL CHECK (format IN ('pdf','xlsx')),
  file_name   text NOT NULL,
  content     bytea NOT NULL,
  sha256      text NOT NULL,
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Auditoría: solo inserción. Las actualizaciones y borrados se bloquean a nivel de base de datos.
CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  clinic_id   uuid REFERENCES clinics(id),
  actor_type  text NOT NULL CHECK (actor_type IN ('usuario','agente','sistema')),
  actor_id    text,
  action      text NOT NULL,
  entity      text,
  entity_id   text,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip          text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_clinic_created ON audit_log (clinic_id, created_at DESC);

CREATE FUNCTION audit_log_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log es de solo inserción';
END $$;
CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

CREATE TABLE schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
