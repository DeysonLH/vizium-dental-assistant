// Reglas deterministas de priorización (sin IA): reproducibles y auditables.
const { payload, idempotencyKey } = $input.first().json;
const appts = payload.appointments || [];
const overdue = payload.overduePayments || [];
const inv = payload.inventoryAlerts || [];
const sinConfirmar = appts.filter((a) => a.status === 'programada');
const montoVencido = overdue.reduce((s, p) => s + Number(p.balance || 0), 0);
const criticos = inv.filter((i) => (i.tipo || []).includes('vencido') || Number(i.stock) === 0);
const bajos = inv.filter((i) => (i.tipo || []).includes('stock_bajo'));
const prioridades = [];
if (sinConfirmar.length) prioridades.push({ nivel: sinConfirmar.length >= 3 ? 'alta' : 'media', area: 'agenda', titulo: sinConfirmar.length + ' citas de mañana sin confirmar', accion: 'Enviar recordatorios de confirmación (requiere aprobación)' });
if (overdue.length) prioridades.push({ nivel: montoVencido >= 500 ? 'alta' : 'media', area: 'finanzas', titulo: overdue.length + ' cobros vencidos por S/ ' + montoVencido.toFixed(2), accion: 'Revisar cobranza con recepción y registrar pagos recibidos' });
if (criticos.length) prioridades.push({ nivel: 'alta', area: 'inventario', titulo: criticos.length + ' materiales vencidos o agotados', accion: 'Retirar vencidos y reponer de inmediato' });
if (bajos.length) prioridades.push({ nivel: bajos.length >= 3 ? 'alta' : 'media', area: 'inventario', titulo: bajos.length + ' materiales en stock mínimo', accion: 'Preparar solicitud de compra' });
const orden = { alta: 0, media: 1, baja: 2 };
prioridades.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
return [{ json: {
  ok: true, workflow: 'resumen_operativo', contractVersion: 1, idempotencyKey,
  executionId: $execution.id, clinicId: payload.clinic.id, date: payload.date,
  resumen: { citas: appts.length, sinConfirmar: sinConfirmar.length, cobrosVencidos: overdue.length, montoVencido: Number(montoVencido.toFixed(2)), alertasInventario: inv.length },
  prioridades, generadoEn: new Date().toISOString(),
} }];
