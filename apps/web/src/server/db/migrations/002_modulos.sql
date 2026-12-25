-- Fase 2: inventario con movimientos, base de conocimiento (RAG con pgvector), notas de pacientes.
CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE patients ADD COLUMN IF NOT EXISTS birth_date date;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS notes text;          -- notas administrativas (no clínicas)
ALTER TABLE patients ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS patients_clinic_name ON patients (clinic_id, lower(full_name));
CREATE UNIQUE INDEX IF NOT EXISTS patients_clinic_doc ON patients (clinic_id, document_id) WHERE document_id IS NOT NULL;

ALTER TABLE appointments ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id);
ALTER TABLE charges ADD COLUMN IF NOT EXISTS appointment_id uuid REFERENCES appointments(id);

CREATE TABLE inventory_movements (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id   uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  item_id     uuid NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('entrada','salida','ajuste')),
  quantity    numeric(10,2) NOT NULL,
  reason      text,
  stock_after numeric(10,2) NOT NULL,
  user_id     uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_movements_item ON inventory_movements (clinic_id, item_id, created_at DESC);

CREATE TABLE kb_documents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id   uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  title       text NOT NULL,
  category    text NOT NULL DEFAULT 'general',
  source_name text,                       -- nombre del archivo original
  mime        text,
  content     text NOT NULL,              -- texto extraído (el archivo original no se guarda)
  sha256      text NOT NULL,
  chunks      int NOT NULL DEFAULT 0,
  embedded    boolean NOT NULL DEFAULT false,
  created_by  uuid REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (clinic_id, sha256)
);

CREATE TABLE kb_chunks (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clinic_id    uuid NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
  document_id  uuid NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE,
  ord          int NOT NULL,
  content      text NOT NULL,
  tsv          tsvector GENERATED ALWAYS AS (to_tsvector('spanish', content)) STORED,
  embedding    vector(384)
);
CREATE INDEX kb_chunks_tsv ON kb_chunks USING gin (tsv);
CREATE INDEX kb_chunks_doc ON kb_chunks (clinic_id, document_id, ord);

ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS color text;
