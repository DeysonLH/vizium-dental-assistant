# Workflows n8n

Los JSON importables están en `workflows/`. Se generan desde `workflows/code/*.js` con `npm run n8n:build` (desde `apps/web`) o `node workflows/build.mjs`.

| Workflow | Archivo | Webhook | Sensible |
|---|---|---|---|
| VIZIUM \| Core - Validar solicitud | `vizium-core-validar-solicitud.json` | (sub-workflow) | — |
| VIZIUM \| Operaciones - Resumen operativo | `vizium-ops-resumen-operativo.json` | `POST /webhook/vizium/v1/resumen-operativo` | No |
| VIZIUM \| Agenda - Recordatorios de confirmacion | `vizium-agenda-recordatorios-confirmacion.json` | `POST /webhook/vizium/v1/recordatorios-confirmacion` | Sí (requiere aprobación en la app) |

Los workflows se probaron en una instancia de n8n Cloud. Usa la URL de tu propia instancia en `N8N_BASE_URL`.

## Contrato v1

Cabeceras: `x-vizium-token`, `x-vizium-timestamp` (ms epoch, ±5 min), `x-idempotency-key` (8–120 caracteres `[A-Za-z0-9:_-]`), `User-Agent` de navegador (los webhooks tienen `ignoreBots`).

Cuerpo: `{ contractVersion: 1, action, clinic: { id (uuid), name }, date: "YYYY-MM-DD", ... }` y listas según acción (máx. 300 elementos):
- `resumen_operativo`: `appointments`, `overduePayments`, `inventoryAlerts` (datos minimizados: sin teléfonos).
- `recordatorios_confirmacion`: `appointments`, `mode: "simulacion"`, `dateLabel`. Cualquier otro `mode` → 409.

Respuestas: 200 con resultado; 400/401/409/413 con `{ ok: false, error }`. La app reintenta solo 5xx/429/red (máx. 2, backoff exponencial) y nunca 4xx.

## Importar en otra instancia

1. Importe primero `vizium-core-validar-solicitud.json`.
2. En su nodo *Validar token y contrato*, reemplace `__VIZIUM_TOKEN_SHA256__` por el SHA-256 de su token:
   `node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('hex'))" "SU_TOKEN"`
3. Importe los otros dos y, en el nodo *Validar solicitud*, reemplace `__ID_WORKFLOW_VALIDAR_SOLICITUD__` por el ID del sub-workflow.
4. Publique los tres. Ponga el token (no el hash) en `N8N_WEBHOOK_TOKEN` del `.env.local` de la app.

El token jamás se guarda en n8n ni en git: solo su hash.

## Límites conocidos

- n8n Cloud no alcanza `localhost`: los workflows reciben los datos en la solicitud y no consultan la BD.
- El registro central de ejecuciones vive en la app (`task_runs` + `audit_log`, con el `executionId` de n8n). Un Error Trigger global de n8n queda para la fase self-hosted.
- No hay envíos reales: WhatsApp Cloud API está pendiente de autorización y credenciales.
