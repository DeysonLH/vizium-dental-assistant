# VIZIUM Assistant · Dental

Asistente por voz y texto para la administración de una clínica dental pequeña: citas, pacientes, cobros, inventario y documentos. Las acciones que mueven dinero o escriben a pacientes esperan la aprobación de una persona.

[English version](README.md)

![Asistente respondiendo con un documento y agendando una cita](qa/screenshots/modulos/asistente-kb-cita.png)

## El problema

Una clínica pequeña pierde tiempo saltando entre la agenda, el cuaderno de pagos y WhatsApp. Un chatbot general responde, pero también puede inventar cifras. Aquí cada respuesta de negocio sale de la base de datos y muestra su fuente.

## Qué hace

- **Órdenes por voz en español**, transcritas en el propio equipo con Whisper.
- **Primero reglas, después IA.** El modelo de lenguaje es un respaldo y solo puede elegir herramientas permitidas para el rol del usuario.
- **Centro de aprobaciones** con vencimiento y protección contra duplicados.
- **Base de conocimiento** que lee PDF y Word y responde con el documento de origen.
- **Flujos de n8n** para prioridades del día y recordatorios, estos últimos en modo simulación.
- **Varias clínicas en un sistema**, con datos separados, roles y una auditoría que rechaza modificaciones.

## Cómo probarlo

Necesitas Node.js 22 o superior.

```bash
cd apps/web
npm ci
cp .env.example .env.local   # completa SESSION_SECRET
npm run db:reset             # crea el esquema y los datos ficticios
npm run dev                  # http://127.0.0.1:3100
```

Entra como `gerencia@sonrisaplena.demo` con la contraseña de demostración de `.env.example`. Ollama y n8n son opcionales.

## Estado

Demo funcional con datos ficticios y 108 pruebas unitarias. Las conexiones con WhatsApp, correo y Google Calendar se probaron con servicios simulados, todavía no con cuentas reales.

Más detalle: [arquitectura](docs/ARQUITECTURA.md) · [seguridad](docs/SEGURIDAD.md) · [n8n](docs/N8N.md) · [pruebas](docs/QA.md) · [instalación](docs/INSTALACION.md)

---
© 2026 Deyson Loroña. Publicado como portafolio. Todos los derechos reservados: no se autoriza copiar, vender ni redistribuir este trabajo.
