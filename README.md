# VIZIUM Assistant · Dental

A voice and text assistant that runs the front office of a small dental clinic: appointments, patients, payments, stock and documents. Actions that move money or message patients wait for a person to approve them.

[Versión en español](README.es.md)

![Assistant answering from a clinic document and booking an appointment](qa/screenshots/modulos/asistente-kb-cita.png)

## The problem

Small clinics lose time switching between a calendar, a payments notebook and WhatsApp. General chatbots can answer questions, but they can also invent figures. Here, every business answer comes from the clinic's database and shows its source.

## What it does

- **Voice commands in Spanish**, such as "Agenda una limpieza para Rosa el lunes a las 12". Speech is transcribed on the machine with Whisper.
- **Rules first, AI second.** Business requests are handled by verifiable rules and SQL. The language model is only a fallback, and it can only pick tools the user's role allows.
- **Approval center** for sensitive actions, with expiry and protection against duplicates.
- **Knowledge base** that reads PDF and Word files and answers with the source document.
- **n8n workflows** for daily priorities and appointment reminders. Reminders run in simulation mode.
- **Several clinics in one system**, with data separated by clinic, roles, and an audit log that rejects edits.

| Schedule | Payments |
|---|---|
| ![Weekly schedule](qa/screenshots/modulos/agenda.png) | ![Payments](qa/screenshots/modulos/cobros.png) |

## Stack

Next.js 16, React 19, TypeScript, PostgreSQL + pgvector (or embedded PGlite), n8n, Whisper through transformers.js, Ollama, Vitest and Playwright.

## Run it

You need Node.js 22 or later. No database install is required for the demo.

```bash
cd apps/web
npm ci
cp .env.example .env.local   # fill in SESSION_SECRET
npm run db:reset             # creates the schema and fictional data
npm run dev                  # http://127.0.0.1:3100
```

Sign in as `gerencia@sonrisaplena.demo` with the demo password from `.env.example`. Ollama and n8n are optional.

## Tests

`npm test` runs 108 unit and routing tests. `npm run test:e2e` covers the full demo, security and modules in the browser.

## Status

Working demo with fictional data. WhatsApp, email and Google Calendar connections are built and tested against simulated services, not yet with real accounts.

More detail, in Spanish: [architecture](docs/ARQUITECTURA.md) · [security](docs/SEGURIDAD.md) · [n8n](docs/N8N.md) · [testing](docs/QA.md) · [setup](docs/INSTALACION.md)

---
© 2026 Deyson Loroña. Published for portfolio review. All rights reserved: no permission is granted to copy, sell or redistribute this work.
