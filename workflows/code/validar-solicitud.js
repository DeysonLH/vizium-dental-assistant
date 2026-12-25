// VIZIUM — validación de solicitudes entrantes (contrato v1).
// Solo se guarda el HASH del token: el token real vive en el .env de la app, nunca en n8n ni en git.
const crypto = require('crypto');
const TOKEN_SHA256 = '__VIZIUM_TOKEN_SHA256__';
const MAX_SKEW_MS = 5 * 60 * 1000;
const MAX_ITEMS = 300;
const CONTRACTS = {
  resumen_operativo: { arrays: ['appointments', 'overduePayments', 'inventoryAlerts'] },
  recordatorios_confirmacion: { arrays: ['appointments'] },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function check(headersRaw, body, expected) {
  const h = {};
  for (const [k, v] of Object.entries(headersRaw || {})) h[String(k).toLowerCase()] = String(v);
  const token = h['x-vizium-token'] || '';
  const got = crypto.createHash('sha256').update(token).digest();
  const want = Buffer.from(TOKEN_SHA256, 'hex');
  if (!token || !crypto.timingSafeEqual(got, want)) return { valid: false, status: 401, error: 'No autorizado' };
  const ts = Number(h['x-vizium-timestamp']);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SKEW_MS) return { valid: false, status: 401, error: 'Marca de tiempo fuera de rango (posible reenvío)' };
  const idem = h['x-idempotency-key'] || '';
  if (!/^[A-Za-z0-9:_-]{8,120}$/.test(idem)) return { valid: false, status: 400, error: 'Falta x-idempotency-key válida' };
  if (!body || typeof body !== 'object') return { valid: false, status: 400, error: 'Cuerpo JSON requerido' };
  if (body.contractVersion !== 1) return { valid: false, status: 400, error: 'contractVersion no soportada' };
  if (body.action !== expected || !CONTRACTS[expected]) return { valid: false, status: 400, error: 'Acción no permitida en este endpoint' };
  if (!body.clinic || !UUID.test(String(body.clinic.id || '')) || typeof body.clinic.name !== 'string') return { valid: false, status: 400, error: 'clinic.id/clinic.name inválidos' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ''))) return { valid: false, status: 400, error: 'date debe ser YYYY-MM-DD' };
  for (const f of CONTRACTS[expected].arrays) {
    if (!Array.isArray(body[f])) return { valid: false, status: 400, error: f + ' debe ser una lista' };
    if (body[f].length > MAX_ITEMS) return { valid: false, status: 413, error: f + ' excede ' + MAX_ITEMS + ' elementos' };
  }
  return { valid: true, status: 200, error: null, idempotencyKey: idem, payload: body };
}

return $input.all().map((item) => ({ json: check(item.json.headers, item.json.body, item.json.expectedAction) }));
