-- Integraciones externas por clínica. Las claves se guardan cifradas (AES-256-GCM) en secrets_enc;
-- config solo contiene datos no secretos. La clave de cifrado vive fuera de la BD (INTEGRATIONS_KEY).
CREATE TABLE integrations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id     uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('whatsapp','smtp','google_calendar','llm')),
  enabled       boolean NOT NULL DEFAULT false,
  config        jsonb NOT NULL DEFAULT '{}'::jsonb,
  secrets_enc   text,
  last_test_at  timestamptz,
  last_test_ok  boolean,
  last_test_detail text,
  updated_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, kind)
);

-- Estados de OAuth en curso (anti-CSRF), de un solo uso y con vencimiento.
CREATE TABLE oauth_states (
  state       text PRIMARY KEY,
  clinic_id   uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        text NOT NULL,
  expires_at  timestamptz NOT NULL
);

ALTER TABLE appointments ADD COLUMN IF NOT EXISTS google_event_id text;

-- Registro de mensajes salientes reales (WhatsApp/correo) para trazabilidad e idempotencia.
CREATE TABLE outbound_messages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id     uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  channel       text NOT NULL CHECK (channel IN ('whatsapp','email')),
  purpose       text NOT NULL,
  idempotency_key text NOT NULL,
  recipient_masked text NOT NULL,
  patient_id    uuid REFERENCES patients(id) ON DELETE SET NULL,
  status        text NOT NULL CHECK (status IN ('enviado','fallido')),
  provider_id   text,
  error         text,
  test_mode     boolean NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, idempotency_key)
);
