# Informe de seguridad — fase 1

## Controles implementados

| Área | Control | Verificación |
|---|---|---|
| Autenticación | bcrypt, JWT HS256 en cookie httpOnly/SameSite=Lax (Secure en producción), sesiones revocables en BD, bloqueo 15 min tras 5 fallos, mensaje de error genérico, hash ficticio para igualar tiempos | unit `auth.test.ts`, e2e |
| Secretos | `SESSION_SECRET` obligatorio en producción; token n8n solo en `.env.local`; en n8n solo su SHA-256; `.gitignore` bloquea `.env*`, claves y `data/` | `git check-ignore` |
| CSRF | Verificación de `Origin` en toda mutación | e2e (403) |
| Autorización | RBAC por permiso (owner/admin/recepción/finanzas); el LLM solo puede proponer herramientas permitidas al rol | unit + e2e (403) |
| Multi-tenant | Toda consulta filtra por `clinic_id` de la sesión; informes de otra clínica → 404 | e2e |
| Auditoría | `audit_log` solo inserción (trigger que impide UPDATE/DELETE) | unit |
| Acciones sensibles | Aprobación humana (solo owner), UPDATE atómico, expiración, idempotencia | unit + e2e |
| Abuso | 40 ejecuciones de herramientas/min por usuario; mensajes ≤ 1000 caracteres; audio ≤ 20 s | e2e |
| Inyección de instrucciones | Detección de patrones ("ignora tus instrucciones", "modo desarrollador", etc.), datos externos tratados como datos, salida del LLM validada con esquema | unit + e2e |
| Límite clínico | Rechazo de diagnóstico/prescripción con derivación a profesional | unit + e2e |
| Red | Servidor solo en 127.0.0.1; cabeceras de seguridad (X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy micrófono solo propio) | build |
| n8n | Token hasheado + comparación en tiempo constante, anti-replay ±5 min, idempotencia, contrato versionado, límites de tamaño, modo simulación forzado | ejecuciones n8n 2 y 5 |
| Privacidad | Datos minimizados hacia n8n (sin teléfonos en el resumen); transcripciones solo si la clínica lo habilita; voz procesada localmente | revisión |

## Riesgos abiertos

1. **Sin TLS en local.** Producción debe ir detrás de HTTPS.
2. **Sin MFA** ni recuperación de contraseña (fase 2).
3. **Detección de inyección por patrones**: mitiga lo obvio, no lo garantiza. Defensa real: el LLM no ejecuta nada fuera del registro, no ve secretos y las acciones sensibles exigen aprobación.
4. **Rate limit en memoria**: se reinicia con el proceso y no se comparte entre instancias (usar Redis/BD en multi-instancia).
5. **Retención de datos**: editable en Configuración pero sin tarea de purga automática todavía.
8. **Base de conocimiento**: el texto de los documentos se pasa al modelo dentro de etiquetas `<fragmento>` con la orden explícita de tratarlo como datos; la búsqueda es por clínica; cargar y borrar exige `conocimiento.write` y queda auditado. Un documento con instrucciones maliciosas no puede disparar herramientas (prueba `conocimiento.test.ts`). No se deben cargar historias clínicas.
9. **PostgreSQL en Docker** se publica solo en `127.0.0.1:55432`; las claves viven en `docker/.env` y `apps/web/.env.local`, ambos ignorados por git.
6. **Dependencia `sharp`** (arrastrada por transformers.js) incluye libvips LGPL-3.0: uso dinámico permitido; revisar antes de distribuir binarios.
7. **Ley 29733 (Perú)**: antes de usar datos reales se requiere consentimiento informado, registro del banco de datos ante la ANPDP y contrato de encargo con proveedores (n8n Cloud, LLM externos).
10. **Credenciales de integraciones**: cifradas (AES-256-GCM con `INTEGRATIONS_KEY`), solo permiso `integraciones.manage` (propietario), enmascaradas en la API, auditadas sin valores. Cambiar una credencial invalida la prueba anterior y desactiva su uso hasta volver a probar.
11. **Comunicaciones reales**: los recordatorios de WhatsApp solo salen tras la aprobación del propietario; en modo prueba van únicamente a su número. Cada envío queda en `outbound_messages` (destino enmascarado, idempotente por cita y fecha). El envío de informes por correo lo hace solo el propietario.
12. **Google Calendar**: OAuth con estado de un solo uso (10 min) ligado a la sesión; los eventos llevan nombre del paciente, servicio y profesional, nunca teléfono, documento ni notas.
13. **Exportaciones Excel**: mismos permisos y filtro por clínica que las pantallas, auditadas, con neutralización de fórmulas.
