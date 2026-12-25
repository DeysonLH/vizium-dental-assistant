# Integraciones: estado real

Las credenciales se cargan en la app, en **Administración → Integraciones** (solo el propietario). Se guardan cifradas con AES-256-GCM (clave `INTEGRATIONS_KEY`, fuera de la base y de git), nunca se devuelven completas al navegador y cada cambio queda auditado. Cada integración tiene «Probar conexión» (solo lectura: no envía nada) y no se usa hasta que la prueba es exitosa y el propietario la activa.

| Integración | Estado | Qué falta |
|---|---|---|
| n8n Cloud (prueba) | **Conectada y verificada** (ejecuciones reales 200/401) | Plan de pago o migrar a self-hosted antes del vencimiento de la prueba |
| Ollama local (qwen3:1.7b) | **Verificada** | — |
| Whisper local | **Verificado** con audios de prueba | — |
| Anthropic / OpenAI / Gemini | **Implementada, pendiente de su clave.** La prueba hace una llamada mínima; activado, reemplaza a Ollama para esa clínica | Clave de API con límite de gasto definido en la consola del proveedor |
| WhatsApp Cloud API | **Implementada, pendiente de sus credenciales.** Prueba de conexión, mensaje de prueba a su número y envío de recordatorios aprobados. Modo prueba por defecto: todo va a su número; el modo real exige una prueba exitosa | Cuenta Meta Business, número, plantilla de utilidad aprobada con 3 variables (nombre, fecha, hora), token permanente |
| ElevenLabs / Piper (TTS) | No integrado; se usa TTS del navegador | Autorización de gasto (ElevenLabs) o revisión de licencias (Piper/espeak-ng) |
| Google Calendar | **Implementada, pendiente de sus credenciales.** OAuth, copia automática de citas (crear/cambiar/cancelar) y sincronización de 30 días; el evento no lleva teléfono ni documento | ID y secreto de cliente OAuth (tipo aplicación web) con el URI de redirección que muestra la pantalla |
| Correo (SMTP / Gmail) | **Implementada, pendiente de sus credenciales.** Prueba de inicio de sesión, correo de prueba y envío de informes PDF (solo propietario) | Servidor SMTP y contraseña (en Gmail, contraseña de aplicación) |
| PostgreSQL 16 + pgvector (Docker local) | **Verificado**: migraciones, datos demo, app y suite completa (97/97) contra el contenedor | Servidor de producción con respaldos |
| Supabase gestionado | Compatible por `DATABASE_URL`, **no probado** | Proyecto autorizado por el titular |
| Embeddings locales (multilingual-e5-small) | **Verificado** (búsqueda semántica en PGlite y PostgreSQL) | — |
| OCR de PDF escaneados e imágenes | **Verificado** con Tesseract local (español); hasta 15 páginas por PDF | — |
| Facturación electrónica SUNAT | No integrado | Proveedor OSE/PSE |

Regla: ninguna integración se marca como conectada sin una ejecución real comprobada.
