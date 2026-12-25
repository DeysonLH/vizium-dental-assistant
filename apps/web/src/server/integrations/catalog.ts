/** Definición de las integraciones configurables desde la pantalla Integraciones (sin lógica de red). */
export type FieldDef = {
  key: string; label: string; secret?: boolean; required?: boolean; help?: string;
  type?: "text" | "number" | "select" | "checkbox" | "email"; options?: [string, string][]; placeholder?: string; default?: string;
};
export type IntegrationKind = "whatsapp" | "smtp" | "google_calendar" | "llm";
export type IntegrationDef = { kind: IntegrationKind; name: string; summary: string; cost: string; fields: FieldDef[]; setup: string[] };

export const INTEGRATIONS: IntegrationDef[] = [
  {
    kind: "whatsapp", name: "WhatsApp Cloud API (Meta)",
    summary: "Envía los recordatorios de confirmación aprobados por WhatsApp con una plantilla aprobada por Meta.",
    cost: "Meta cobra por conversación de utilidad según su tarifa vigente para Perú.",
    setup: [
      "En developers.facebook.com cree una app de tipo Business y agregue el producto WhatsApp.",
      "Copie el «Phone number ID» y genere un token permanente de usuario del sistema con permiso whatsapp_business_messaging.",
      "Cree y espere la aprobación de una plantilla de utilidad con 3 variables: {{1}} nombre, {{2}} fecha, {{3}} hora.",
      "Deje el modo prueba activo: todos los mensajes irán solo a su número de prueba hasta que cambie a modo real.",
    ],
    fields: [
      { key: "phone_number_id", label: "Phone number ID", required: true, placeholder: "1234567890" },
      { key: "access_token", label: "Token de acceso", secret: true, required: true },
      { key: "template_name", label: "Nombre de la plantilla", required: true, placeholder: "recordatorio_cita" },
      { key: "template_lang", label: "Idioma de la plantilla", default: "es", placeholder: "es" },
      { key: "graph_version", label: "Versión de Graph API", default: "v23.0", help: "Consulte la versión vigente en el changelog de Meta." },
      { key: "test_recipient", label: "Número de prueba (su WhatsApp)", required: true, placeholder: "+51 9xx xxx xxx", help: "En modo prueba, todo mensaje se envía solo aquí." },
      { key: "mode", label: "Modo de envío", type: "select", default: "prueba", options: [["prueba", "Prueba: solo al número de prueba"], ["real", "Real: a los pacientes con consentimiento"]] },
    ],
  },
  {
    kind: "smtp", name: "Correo (SMTP)",
    summary: "Envía informes PDF y avisos por correo desde la cuenta de la clínica.",
    cost: "Gratis con la cuenta de correo de la clínica (Gmail requiere contraseña de aplicación).",
    setup: [
      "Gmail: active la verificación en 2 pasos y cree una contraseña de aplicación en myaccount.google.com/apppasswords.",
      "Servidor smtp.gmail.com, puerto 465 con SSL (o 587 con STARTTLS).",
    ],
    fields: [
      { key: "host", label: "Servidor SMTP", required: true, placeholder: "smtp.gmail.com" },
      { key: "port", label: "Puerto", type: "number", default: "465" },
      { key: "secure", label: "Conexión SSL/TLS directa (puerto 465)", type: "checkbox", default: "true" },
      { key: "user", label: "Usuario", required: true, type: "email" },
      { key: "password", label: "Contraseña o contraseña de aplicación", secret: true, required: true },
      { key: "from", label: "Remitente visible", placeholder: "Clínica Sonrisa <correo@dominio.pe>" },
    ],
  },
  {
    kind: "google_calendar", name: "Google Calendar",
    summary: "Copia las citas de VIZIUM en un calendario de Google (creación, cambios y cancelaciones).",
    cost: "Gratis.",
    setup: [
      "En console.cloud.google.com cree un proyecto y habilite «Google Calendar API».",
      "Configure la pantalla de consentimiento (tipo externo, en prueba, agregue su correo como usuario de prueba).",
      "Cree un ID de cliente OAuth de tipo «Aplicación web» con este URI de redirección autorizado: http://127.0.0.1:3100/api/integrations/google/callback",
      "Pegue aquí el ID y el secreto, guarde y pulse «Conectar con Google».",
    ],
    fields: [
      { key: "client_id", label: "ID de cliente OAuth", required: true },
      { key: "client_secret", label: "Secreto de cliente", secret: true, required: true },
      { key: "calendar_id", label: "ID del calendario", default: "primary", help: "«primary» es su calendario principal." },
    ],
  },
  {
    kind: "llm", name: "Modelo de lenguaje externo",
    summary: "Usa Claude, OpenAI o Gemini en lugar del modelo local para redactar respuestas y entender órdenes libres.",
    cost: "Pago por uso según el proveedor; la mayoría de órdenes se resuelven sin modelo y no consumen.",
    setup: ["Cree una clave de API en la consola del proveedor y fije un límite de gasto mensual allí."],
    fields: [
      { key: "provider", label: "Proveedor", type: "select", default: "anthropic", options: [["anthropic", "Anthropic (Claude)"], ["openai", "OpenAI"], ["gemini", "Google Gemini"]] },
      { key: "model", label: "Modelo", placeholder: "claude-haiku-5-5", help: "Vacío = modelo por defecto del proveedor." },
      { key: "api_key", label: "Clave de API", secret: true, required: true },
    ],
  },
];

export const defOf = (k: string) => INTEGRATIONS.find((d) => d.kind === k);
