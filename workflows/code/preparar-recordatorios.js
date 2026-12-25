// Construye los mensajes. En modo 'simulacion' no se envía nada: el canal real (WhatsApp Cloud API)
// no está conectado ni autorizado. Cualquier otro modo se rechaza explícitamente.
const { payload, idempotencyKey } = $input.first().json;
if (payload.mode !== 'simulacion') {
  return [{ json: { ok: false, status: 409, error: 'Canal de envío real no habilitado. Solo se admite mode=simulacion.' } }];
}
const preparados = [];
const omitidos = [];
for (const a of payload.appointments) {
  if (a.status !== 'programada') { omitidos.push({ appointmentId: a.id, motivo: 'ya_confirmada' }); continue; }
  if (!a.consentContact) { omitidos.push({ appointmentId: a.id, paciente: a.patient, motivo: 'sin_consentimiento' }); continue; }
  if (a.optedOut) { omitidos.push({ appointmentId: a.id, paciente: a.patient, motivo: 'baja_solicitada' }); continue; }
  if (!a.phone) { omitidos.push({ appointmentId: a.id, paciente: a.patient, motivo: 'sin_telefono' }); continue; }
  const nombre = String(a.patient).split(' ')[0];
  preparados.push({
    appointmentId: a.id, paciente: a.patient, canal: 'whatsapp', destino: a.phone, estadoEnvio: 'simulado',
    mensaje: 'Hola ' + nombre + ', le recordamos su cita en ' + payload.clinic.name + ' el ' + payload.dateLabel + ' a las ' + a.time + ' (' + a.service + '). Responda SI para confirmar o REPROGRAMAR si necesita otro horario. Si no desea recibir recordatorios, responda BAJA.',
  });
}
return [{ json: { ok: true, status: 200, workflow: 'recordatorios_confirmacion', modo: 'simulacion', idempotencyKey, executionId: $execution.id, enviadosReales: 0, preparados, omitidos } }];
