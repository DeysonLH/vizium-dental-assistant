import bcrypt from "bcryptjs";
import type { Db } from "./client";
import { seedKnowledge } from "./seed-kb";
import { localDateISO, zonedTime } from "../core/time";

/**
 * Datos 100 % FICTICIOS para demostración. Fechas relativas a "hoy" en la zona de la clínica,
 * para que la demo siempre sea coherente (citas de mañana, pagos vencidos este mes, etc.).
 * Teléfonos con prefijo +51 900 000 xxx y correos @ejemplo.pe: no corresponden a personas reales.
 */

export const DEMO_PASSWORD_DEFAULT = "Vizium-Demo-2026";

export const DEFAULT_SETTINGS = {
  hours: {
    "1": ["09:00", "19:00"], "2": ["09:00", "19:00"], "3": ["09:00", "19:00"],
    "4": ["09:00", "19:00"], "5": ["09:00", "19:00"], "6": ["09:00", "13:00"],
  } as Record<string, [string, string]>,
  slotMinutes: 30,
  schedules: {
    inicio_dia: { enabled: true, time: "07:30" },
    cierre_dia: { enabled: true, time: "19:30" },
  },
  voice: { wakeWord: true, storeTranscripts: true, wakePhrases: ["hey vizium", "oye vizium"] },
  modules: { agenda: true, finanzas: true, inventario: true, reportes: true, automatizaciones: true },
  inventory: { expiryWarningDays: 45 },
  approvals: { expiryHours: 48 },
};

type SeedOpts = { now?: Date; password?: string };

export async function seedDemo(db: Db, opts: SeedOpts = {}) {
  const now = opts.now ?? new Date();
  const password = opts.password ?? (process.env.VIZIUM_DEMO_PASSWORD || DEMO_PASSWORD_DEFAULT);
  const hash = await bcrypt.hash(password, 10);

  const a = await seedClinic(db, {
    slug: "sonrisa-plena",
    name: "Clínica Dental Sonrisa Plena",
    district: "Miraflores, Lima",
    users: [
      ["gerencia@sonrisaplena.demo", "Dra. Ana Torres", "owner"],
      ["recepcion@sonrisaplena.demo", "Julia Ramos", "recepcion"],
      ["finanzas@sonrisaplena.demo", "Pedro Salas", "finanzas"],
    ],
    staff: [
      ["Dra. Lucía Paredes", "Ortodoncia"],
      ["Dr. Martín Quispe", "Odontología general"],
      ["Dra. Carla Medina", "Endodoncia"],
    ],
    patients: PATIENTS_A,
    hash, now, rich: true,
  });

  const owner = (await db.query<{ id: string }>("SELECT id FROM users WHERE clinic_id=$1 AND role='owner' LIMIT 1", [a])).rows[0]?.id ?? null;
  await seedKnowledge(db, a, owner);

  const b = await seedClinic(db, {
    slug: "dental-andina",
    name: "Dental Andina",
    district: "Cayma, Arequipa",
    users: [["gerencia@dentalandina.demo", "Dr. Raúl Chávez", "owner"]],
    staff: [["Dr. Raúl Chávez", "Odontología general"]],
    patients: PATIENTS_B,
    hash, now, rich: false,
  });
  return { clinicA: a, clinicB: b };
}

const SERVICES: [string, number, number][] = [
  ["Consulta y diagnóstico", 80, 30],
  ["Limpieza dental (profilaxis)", 150, 45],
  ["Resina simple", 180, 45],
  ["Endodoncia unirradicular", 650, 90],
  ["Control de ortodoncia", 120, 30],
  ["Blanqueamiento dental", 690, 60],
  ["Extracción simple", 200, 45],
];

const PATIENTS_A: [string, boolean, boolean][] = [
  ["María Fernanda Rojas", true, false], ["José Luis Huamán", true, false], ["Rosa Elena Quispe", true, false],
  ["Carlos Alberto Mendoza", true, false], ["Lucía Sofía Vargas", false, false], ["Jorge Andrés Salazar", true, false],
  ["Patricia Milagros León", true, false], ["Miguel Ángel Torres", true, true], ["Ana Cecilia Castillo", true, false],
  ["Luis Fernando Chávez", true, false], ["Carmen Rosa Flores", false, false], ["Diego Alonso Ramírez", true, false],
  ["Valeria Nicole Paredes", true, false], ["Ricardo Javier Espinoza", true, false], ["Gabriela Inés Morales", true, false],
  ["Fernando José Gutiérrez", true, false], ["Daniela Alejandra Soto", true, false], ["Renato Sebastián Cruz", false, false],
  ["Claudia Beatriz Navarro", true, false], ["Andrés Felipe Poma", true, false],
];
const PATIENTS_B: [string, boolean, boolean][] = [
  ["Elena Mamani Ccori", true, false], ["Víctor Hugo Apaza", true, false], ["Silvia Condori Paz", true, false],
];

type ClinicSpec = {
  slug: string; name: string; district: string;
  users: [string, string, string][]; staff: [string, string][];
  patients: [string, boolean, boolean][]; hash: string; now: Date; rich: boolean;
};

async function seedClinic(db: Db, s: ClinicSpec) {
  const tz = "America/Lima";
  const existing = await db.query<{ id: string }>("SELECT id FROM clinics WHERE slug=$1", [s.slug]);
  if (existing.rows[0]) return existing.rows[0].id;

  return db.transaction(async (tx) => {
    const clinicId = (await tx.query<{ id: string }>(
      `INSERT INTO clinics (slug,name,timezone,currency,settings,branding) VALUES ($1,$2,$3,'PEN',$4,$5) RETURNING id`,
      [s.slug, s.name, tz, JSON.stringify(DEFAULT_SETTINGS), JSON.stringify({ district: s.district, accent: "#7c8cff" })],
    )).rows[0].id;

    for (const [email, name, role] of s.users) {
      await tx.query(`INSERT INTO users (clinic_id,email,full_name,role,password_hash) VALUES ($1,$2,$3,$4,$5)`,
        [clinicId, email, name, role, s.hash]);
    }
    const staffIds: string[] = [];
    for (const [name, spec] of s.staff) {
      staffIds.push((await tx.query<{ id: string }>(`INSERT INTO staff (clinic_id,full_name,specialty) VALUES ($1,$2,$3) RETURNING id`,
        [clinicId, name, spec])).rows[0].id);
    }
    const services: { id: string; price: number; dur: number; name: string }[] = [];
    for (const [name, price, dur] of SERVICES) {
      const id = (await tx.query<{ id: string }>(`INSERT INTO services (clinic_id,name,price,duration_min) VALUES ($1,$2,$3,$4) RETURNING id`,
        [clinicId, name, price, dur])).rows[0].id;
      services.push({ id, price, dur, name });
    }
    const patientIds: string[] = [];
    let i = 0;
    for (const [name, consent, optOut] of s.patients) {
      i++;
      const phone = `+51 900 000 ${String(100 + i).padStart(3, "0")}`;
      const email = `${name.split(" ")[0].toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")}.${i}@ejemplo.pe`;
      patientIds.push((await tx.query<{ id: string }>(
        `INSERT INTO patients (clinic_id,full_name,document_id,phone,email,consent_contact,opted_out,last_visit_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [clinicId, name, `DNI-FICT-${1000 + i}`, phone, i % 6 === 0 ? null : email, consent, optOut,
          new Date(s.now.getTime() - (i * 11) * 86400000)],
      )).rows[0].id);
    }

    const day = (off: number) => localDateISO(tz, off, s.now);
    // Días hábiles (lunes a viernes) para el historial y las citas futuras, así respetan el horario de atención.
    const weekday = (k: number) => {
      const dir = k > 0 ? 1 : -1;
      let off = k > 0 ? 1 : 0, found = 0;
      while (found < Math.abs(k)) { off += dir; const d = zonedTime(tz, day(off), 12).getUTCDay(); if (d >= 1 && d <= 5) found++; }
      return off;
    };
    const appt = async (off: number, hh: number, mm: number, staffIdx: number, patIdx: number, svcIdx: number, status: string) => {
      const svc = services[svcIdx];
      const start = zonedTime(tz, day(off), hh, mm);
      const end = new Date(start.getTime() + svc.dur * 60000);
      await tx.query(
        `INSERT INTO appointments (clinic_id,patient_id,staff_id,service_id,starts_at,ends_at,status) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [clinicId, patientIds[patIdx % patientIds.length], staffIds[staffIdx % staffIds.length], svc.id, start, end, status]);
    };

    if (!s.rich) {
      await appt(1, 10, 0, 0, 0, 0, "programada");
      await appt(1, 11, 0, 0, 1, 1, "confirmada");
      await tx.query(`INSERT INTO charges (clinic_id,patient_id,concept,amount,paid_amount,due_date) VALUES ($1,$2,'Resina simple',180,0,$3)`,
        [clinicId, patientIds[2], day(-5)]);
      await tx.query(`INSERT INTO inventory_items (clinic_id,name,category,unit,stock,min_stock,supplier) VALUES ($1,'Guantes de nitrilo M','Bioseguridad','caja',1,4,'Proveedor Sur SAC (ficticio)')`, [clinicId]);
      return clinicId;
    }

    // Historial reciente (atendidas / inasistencias)
    for (let k = -6; k <= -1; k++) {
      const off = weekday(k);
      await appt(off, 9, 0, 0, k + 20, 4, "atendida");
      await appt(off, 10, 0, 1, k + 14, 1, k === -3 ? "no_asistio" : "atendida");
      await appt(off, 15, 0, 2, k + 8, 2, "atendida");
    }
    // Hoy
    await appt(0, 9, 30, 1, 3, 1, "confirmada");
    await appt(0, 11, 0, 0, 4, 4, "confirmada");
    await appt(0, 16, 0, 2, 5, 3, "programada");
    // Mañana: 7 citas, 4 sin confirmar
    await appt(1, 9, 0, 1, 0, 0, "programada");
    await appt(1, 10, 0, 0, 1, 4, "confirmada");
    await appt(1, 11, 30, 2, 2, 3, "programada");
    await appt(1, 12, 30, 1, 6, 2, "confirmada");
    await appt(1, 15, 0, 0, 8, 5, "programada");
    await appt(1, 16, 30, 1, 9, 1, "confirmada");
    await appt(1, 17, 30, 2, 7, 6, "programada");
    // Pasado mañana y siguientes (con huecos libres)
    const d2 = weekday(1), d3 = weekday(2);
    await appt(d2, 9, 0, 0, 10, 4, "programada");
    await appt(d2, 10, 30, 1, 11, 1, "programada");
    await appt(d2, 15, 0, 2, 12, 3, "confirmada");
    await appt(d3, 11, 0, 1, 13, 0, "programada");
    await appt(d3, 16, 0, 0, 14, 5, "programada");

    // Cobros: pagados, pendientes por vencer y vencidos
    const charge = async (patIdx: number, concept: string, amount: number, paid: number, dueOff: number) => {
      const id = (await tx.query<{ id: string }>(
        `INSERT INTO charges (clinic_id,patient_id,concept,amount,paid_amount,due_date) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [clinicId, patientIds[patIdx], concept, amount, paid, day(dueOff)])).rows[0].id;
      if (paid > 0) {
        await tx.query(`INSERT INTO payments (clinic_id,charge_id,amount,method,paid_at) VALUES ($1,$2,$3,$4,$5)`,
          [clinicId, id, paid, paid > 500 ? "transferencia" : "yape", new Date(s.now.getTime() + (dueOff - 2) * 86400000)]);
      }
    };
    await charge(2, "Endodoncia unirradicular — cuota 2 de 2", 325, 0, -12);
    await charge(5, "Endodoncia unirradicular", 650, 300, -8);
    await charge(8, "Blanqueamiento dental", 690, 0, -3);
    await charge(11, "Tratamiento de ortodoncia — cuota de mes", 280, 0, -1);
    await charge(14, "Resina simple x2", 360, 180, 4);
    await charge(16, "Tratamiento de ortodoncia — cuota de mes", 280, 0, 9);
    await charge(0, "Consulta y diagnóstico", 80, 80, -2);
    await charge(3, "Limpieza dental (profilaxis)", 150, 150, -1);
    await charge(4, "Control de ortodoncia", 120, 120, 0);
    await charge(9, "Extracción simple", 200, 200, -4);

    // Inventario
    const inv: [string, string, string, number, number, number | null, string][] = [
      ["Anestesia lidocaína 2% (cartucho)", "Anestesia", "caja x50", 2, 5, 120, "DentalMed Perú (ficticio)"],
      ["Guantes de nitrilo talla M", "Bioseguridad", "caja x100", 3, 6, null, "BioProtect SAC (ficticio)"],
      ["Resina compuesta A2", "Restauración", "jeringa", 4, 4, 300, "DentalMed Perú (ficticio)"],
      ["Hipoclorito de sodio 5,25%", "Endodoncia", "frasco 500 ml", 1, 3, 25, "Química Dental (ficticio)"],
      ["Mascarillas quirúrgicas", "Bioseguridad", "caja x50", 12, 6, null, "BioProtect SAC (ficticio)"],
      ["Brackets metálicos (kit)", "Ortodoncia", "kit", 6, 3, null, "OrtoAndes (ficticio)"],
      ["Gel blanqueador 35%", "Estética", "jeringa", 5, 2, 30, "Estética Dental Lima (ficticio)"],
      ["Fresas de diamante surtidas", "Instrumental", "set", 8, 4, null, "DentalMed Perú (ficticio)"],
      ["Algodón en rollos", "Consumibles", "paquete", 20, 10, null, "BioProtect SAC (ficticio)"],
      ["Limas endodónticas K 25 mm", "Endodoncia", "caja x6", 7, 3, null, "Química Dental (ficticio)"],
      ["Ionómero de vidrio", "Restauración", "kit", 3, 2, 200, "DentalMed Perú (ficticio)"],
      ["Eyectores de saliva", "Consumibles", "bolsa x100", 9, 5, null, "BioProtect SAC (ficticio)"],
    ];
    for (const [name, cat, unit, stock, min, expDays, sup] of inv) {
      await tx.query(
        `INSERT INTO inventory_items (clinic_id,name,category,unit,stock,min_stock,expires_on,supplier) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [clinicId, name, cat, unit, stock, min, expDays === null ? null : day(expDays), sup]);
    }
    return clinicId;
  });
}
