# Informe de QA — fases 1 y 2 (17/12/2026)

Entorno: Windows 11, Ryzen 3, 8 GB, Node 24.22, Edge (Playwright 1.66, canal `msedge`, micrófono simulado con WAV), Ollama qwen3:1.7b, n8n Cloud de prueba.

## Resultados

| Suite | Resultado |
|---|---|
| `tsc --noEmit` | OK |
| `next build` (producción) | OK |
| Unitarias + evals (vitest), PGlite en memoria | **108/108** (+ semántica y OCR opcionales, ambas verificadas) |
| Las mismas unitarias contra **PostgreSQL 16 + pgvector en Docker** (`TEST_DATABASE_URL`) | **96/96**, semántica **1/1** |
| E2E demo de 10 pasos (`demo.spec.ts`) | **OK** |
| E2E seguridad (`security.spec.ts`, 6 casos) | **6/6** |
| E2E módulos e integraciones (`modulos.spec.ts`) | **4/4** |
| Recorrido de pantallas (`scripts/ui-smoke.mjs`) con la app sobre PostgreSQL | 9 pantallas HTTP 200, sin errores de consola de la app |
| Workflows n8n (ejecuciones reales) | token inválido → 401; válido → 200 con prioridades; recordatorios solo en simulación |

## Demo del punto 15 cubierta por el e2e

1 login · 2 activación por voz ("Hey VIZIUM", audio real transcrito por Whisper) · 3 citas de mañana · 4 pagos pendientes · 5 alertas de inventario · 6 workflow n8n autorizado · 7 PDF generado y descargable · 8 respuesta hablada (se verifica la llamada a `speechSynthesis`) · 9 tareas visibles en el panel · 10 aprobación y rechazo de acción sensible.

Capturas: `qa/screenshots/01-panel-tras-demo.png`, `02-centro-aprobaciones.png`.

## Fase 2: qué se prueba

- Módulos: alta/duplicado/aislamiento de pacientes; citas con choque, fuera de horario, en el pasado, reprogramación, «atendida» genera cargo; pagos bajo/sobre el umbral de aprobación; stock sin negativos; usuarios con clave temporal y protección del último propietario; configuración validada y auditada.
- Asistente: 23 frases de fecha/hora en español («pasado mañana», «el lunes», «a las 4 y media»…); enrutamiento de agendar/confirmar/reprogramar/cancelar/no asistió/ficha sin romper recordatorios ni consultas; flujo completo por voz con choque, ambigüedad («¿De qué fecha?») y datos faltantes; finanzas no puede agendar; recepción no ve saldos.
- Base de conocimiento: PDF y Word reales, rechazo de imagen y PDF escaneado, fragmentación, duplicados, aislamiento por clínica, auditoría, documento con instrucciones maliciosas que no dispara herramientas, búsqueda semántica sin coincidencia de palabras.

## Integraciones (con servicios simulados en las pruebas)

Cifrado y detección de manipulación; solo propietario; secretos enmascarados y aislados por clínica; no hay modo real ni activación sin prueba exitosa; la prueba de WhatsApp no envía mensajes; recordatorios en modo prueba van solo al número de prueba y no se duplican; Google crea, actualiza y borra el evento sin datos de contacto; el modelo externo solo se usa activo y probado; auditoría sin secretos. **Con credenciales reales aún no se ha probado** (falta que el titular las cargue).

## Evals del agente (unitarias)

- Todas las frases de ejemplo de la especificación se enrutan a la herramienta correcta.
- Variantes de la palabra de activación mal transcritas ("JVsium", "Visium", "Bizium").
- Respuestas fundamentadas: cifras iguales a la BD.
- El LLM no puede elegir herramientas inexistentes ni fuera del rol.
- Inyección y consultas clínicas rechazadas.

## No cubierto todavía

- Servicios `app`, `n8n` y `ollama` de `docker-compose` (solo se verificó `db`).
- Proveedores LLM externos (sin claves).
- Precisión de Whisper con ruido de consultorio y acentos variados: solo se probó con voz sintética.
- Navegadores distintos de Edge/Chromium; móvil.
- Pruebas de carga multi-clínica.
