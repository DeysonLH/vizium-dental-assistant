import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Db } from "../db/client";
import { audit } from "../core/audit";
import { tempPassword } from "../auth/core";
import { DEFAULT_SETTINGS } from "../db/seed";

/**
 * Alta de una clínica nueva (operación del proveedor, no de la UI de una clínica).
 * Crea la clínica con ajustes por defecto, un catálogo base de servicios editable y el usuario propietario
 * con contraseña temporal que debe cambiar en el primer ingreso. No crea pacientes ni datos de ejemplo.
 */
export const onboardingInput = z.object({
  name: z.string().trim().min(3).max(120),
  slug: z.string().trim().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "slug: minúsculas, números y guiones").min(3).max(60),
  district: z.string().trim().max(120).default(""),
  timezone: z.string().default("America/Lima"),
  ownerEmail: z.string().trim().toLowerCase().email(),
  ownerName: z.string().trim().min(3).max(120),
  professional: z.string().trim().max(120).optional(),
  specialty: z.string().trim().max(120).default("Odontología general"),
  withServices: z.boolean().default(true),
});

export const SERVICE_TEMPLATE: [string, number, number][] = [
  ["Consulta y diagnóstico", 80, 30],
  ["Limpieza dental (profilaxis)", 150, 45],
  ["Resina simple", 180, 45],
  ["Extracción simple", 200, 45],
  ["Control de ortodoncia", 120, 30],
];

export async function createClinic(db: Db, raw: unknown) {
  const i = onboardingInput.parse(raw);
  if ((await db.query("SELECT 1 FROM clinics WHERE slug=$1", [i.slug])).rows.length) throw new Error(`Ya existe una clínica con el identificador «${i.slug}».`);
  if ((await db.query("SELECT 1 FROM users WHERE lower(email)=$1", [i.ownerEmail])).rows.length) throw new Error(`El correo ${i.ownerEmail} ya tiene una cuenta.`);
  const password = tempPassword();
  const hash = await bcrypt.hash(password, 10);
  const ids = await db.transaction(async (tx) => {
    const clinicId = (await tx.query<{ id: string }>(
      `INSERT INTO clinics (slug,name,timezone,currency,settings,branding) VALUES ($1,$2,$3,'PEN',$4,$5) RETURNING id`,
      [i.slug, i.name, i.timezone, JSON.stringify(DEFAULT_SETTINGS), JSON.stringify({ district: i.district, accent: "#7c8cff" })])).rows[0].id;
    const ownerId = (await tx.query<{ id: string }>(
      `INSERT INTO users (clinic_id,email,full_name,role,password_hash,must_change_password) VALUES ($1,$2,$3,'owner',$4,true) RETURNING id`,
      [clinicId, i.ownerEmail, i.ownerName, hash])).rows[0].id;
    await tx.query("INSERT INTO staff (clinic_id,full_name,specialty) VALUES ($1,$2,$3)", [clinicId, i.professional || i.ownerName, i.specialty]);
    if (i.withServices) {
      for (const [n, p, d] of SERVICE_TEMPLATE) await tx.query("INSERT INTO services (clinic_id,name,price,duration_min) VALUES ($1,$2,$3,$4)", [clinicId, n, p, d]);
    }
    await audit(tx, clinicId, { type: "sistema" }, "clinica.creada", { type: "clinic", id: clinicId }, { slug: i.slug, owner: ownerId });
    return { clinicId, ownerId };
  });
  return { ...ids, slug: i.slug, ownerEmail: i.ownerEmail, tempPassword: password };
}
