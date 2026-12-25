/** Control de acceso por roles. Permisos mínimos por rol; el propietario decide aprobaciones. */
export const PERMISSIONS = [
  "agenda.read", "agenda.write",
  "pacientes.read", "pacientes.write",
  "finanzas.read", "finanzas.write",
  "inventario.read", "inventario.write",
  "reportes.generate",
  "automatizaciones.read", "automatizaciones.run",
  "aprobaciones.read", "aprobaciones.decide",
  "auditoria.read",
  "conocimiento.read", "conocimiento.write",
  "usuarios.manage", "configuracion.manage", "integraciones.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];
export type Role = "owner" | "admin" | "recepcion" | "finanzas";

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  // Administración gestiona la operación, pero no decide aprobaciones, ni administra usuarios ni credenciales externas.
  admin: PERMISSIONS.filter((p) => p !== "aprobaciones.decide" && p !== "usuarios.manage" && p !== "integraciones.manage"),
  recepcion: ["agenda.read", "agenda.write", "pacientes.read", "pacientes.write", "inventario.read", "inventario.write",
    "automatizaciones.read", "aprobaciones.read", "conocimiento.read"],
  finanzas: ["agenda.read", "pacientes.read", "finanzas.read", "finanzas.write", "inventario.read", "reportes.generate",
    "aprobaciones.read", "conocimiento.read"],
};

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Propietario", admin: "Administración", recepcion: "Recepción", finanzas: "Finanzas",
};

export function can(role: Role, perm: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(perm) ?? false;
}

export class ForbiddenError extends Error {
  status = 403;
  constructor(public perm: Permission) { super(`Permiso requerido: ${perm}`); }
}

export function assertCan(role: Role, perm: Permission) {
  if (!can(role, perm)) throw new ForbiddenError(perm);
}
