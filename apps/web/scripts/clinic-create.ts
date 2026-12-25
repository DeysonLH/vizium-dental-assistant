import "./env";
import { parseArgs } from "node:util";
import { createDb } from "../src/server/db/client";
import { runMigrations } from "../src/server/db/migrate";
import { createClinic } from "../src/server/modules/onboarding";

// Alta de clínica nueva. Ejemplo:
// npm run clinic:create -- --nombre "Clínica Dental Lima" --slug dental-lima --distrito "Surco, Lima" --correo dueno@clinica.pe --propietario "Dra. Ana Pérez"
const { values } = parseArgs({
  options: {
    nombre: { type: "string" }, slug: { type: "string" }, distrito: { type: "string" },
    correo: { type: "string" }, propietario: { type: "string" }, profesional: { type: "string" },
    especialidad: { type: "string" }, "sin-servicios": { type: "boolean" },
  },
});
if (!values.nombre || !values.slug || !values.correo || !values.propietario) {
  console.error("Faltan datos. Uso: npm run clinic:create -- --nombre \"…\" --slug mi-clinica --correo dueno@dominio.pe --propietario \"Nombre\" [--distrito \"…\"] [--profesional \"…\"] [--especialidad \"…\"] [--sin-servicios]");
  process.exit(1);
}
const db = await createDb();
try {
  await runMigrations(db);
  const r = await createClinic(db, {
    name: values.nombre, slug: values.slug, district: values.distrito ?? "", ownerEmail: values.correo, ownerName: values.propietario,
    professional: values.profesional, specialty: values.especialidad, withServices: !values["sin-servicios"],
  });
  console.log(`Clínica creada: ${values.nombre} (${r.slug})`);
  console.log(`Propietario: ${r.ownerEmail}`);
  console.log(`Contraseña temporal (se muestra solo esta vez; deberá cambiarla al ingresar): ${r.tempPassword}`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await db.close();
}
