# Arquitectura — VIZIUM Assistant (Dental Edition) · Fases 1 y 2

## Principios

1. **Determinista primero.** Las consultas de negocio (citas, cobros, inventario) se resuelven con reglas e instrucciones SQL verificables. El LLM solo interviene para (a) elegir herramienta cuando las reglas no reconocen la petición, validado contra el registro y el rol del usuario, o (b) responder conocimiento general, siempre etiquetado como "general".
2. **Núcleo reutilizable + vertical dental.** Auth, RBAC, multi-tenant, auditoría, aprobaciones, tareas, voz, rutinas e integraciones son genéricos. Lo dental vive en `seed`, herramientas y textos; un hotel o academia reemplaza esas piezas.
3. **Un solo backend (Node).** Next.js App Router aloja UI y API (route handlers). Se descartó FastAPI para no duplicar modelos, validación ni auth.
4. **Adaptadores intercambiables.** BD (PGlite ↔ PostgreSQL), LLM (Ollama ↔ Anthropic/OpenAI/Gemini), STT (Whisper local), TTS (voces del sistema), automatización (n8n Cloud ↔ self-hosted).
5. **Nada sensible sin humano.** Toda acción con efectos externos o financieros pasa por el centro de aprobaciones.

## Vista general

```mermaid
flowchart LR
  subgraph Navegador
    UI[Panel React<br/>Tailwind v4]
    MIC[Micrófono<br/>AudioWorklet + VAD]
    TTS[speechSynthesis<br/>voces del SO]
  end
  subgraph "Servidor Node (127.0.0.1:3100)"
    API[Route handlers<br/>auth · CSRF · RBAC]
    COORD[Coordinador<br/>reglas + LLM opcional]
    ENG[Motor de herramientas<br/>zod · rate limit · aprobaciones]
    STT[Whisper base q8<br/>transformers.js / ONNX]
    SCHED[Rutinas programadas<br/>inicio/cierre del día]
    PDF[Generador PDF<br/>pdf-lib]
  end
  DB[(PGlite / PostgreSQL<br/>clínicas aisladas por clinic_id)]
  OLL[Ollama local<br/>qwen3:1.7b]
  N8N[n8n<br/>webhooks protegidos]
  UI -->|JSON| API
  MIC -->|PCM 16 kHz| API --> STT
  API --> COORD --> ENG --> DB
  COORD -. fallback .-> OLL
  ENG -->|HTTPS + token| N8N
  ENG --> PDF --> DB
  SCHED --> ENG
  API -->|texto + speech| TTS
```

## Flujo de una orden de voz

```mermaid
sequenceDiagram
  participant U as Usuario
  participant B as Navegador
  participant S as Servidor
  participant W as Whisper local
  participant C as Coordinador
  participant T as Herramienta
  U->>B: "Hey VIZIUM, ¿cuántas citas hay mañana?"
  B->>B: VAD detecta voz (no se graba fuera de la ventana)
  B->>S: POST /api/voice/transcribe (Float32 16 kHz, ≤20 s)
  S->>W: transcribir (es)
  W-->>S: "JVsium, cuantas citas hay mañana"
  S-->>B: hadWake=true, command
  B->>S: POST /api/assistant/message (sesión + Origin)
  S->>C: clasificar (reglas) → agenda.citas_del_dia(mañana)
  C->>T: runTool (RBAC, zod, auditoría, task_run)
  T-->>C: datos + fuentes
  C-->>B: respuesta, speech, tarjetas, fuentes
  B->>U: voz sintetizada + tarjetas
```

La frase de activación **no autentica**: el usuario ya debe tener sesión iniciada; la voz solo es un canal de entrada.

## Flujo de acción sensible (aprobación humana)

```mermaid
stateDiagram-v2
  [*] --> pendiente: herramienta sensible solicitada
  pendiente --> aprobada: owner aprueba (UPDATE atómico)
  pendiente --> rechazada: owner rechaza
  pendiente --> expirada: vence (48 h por defecto)
  aprobada --> ejecutada: herramienta OK
  aprobada --> fallida: error (registrado)
```

Clave de idempotencia = SHA-256(herramienta|entrada|día): repetir la orden no crea aprobaciones duplicadas.

## Módulos y estado

| Módulo | Estado |
|---|---|
| Login, sesiones, bloqueo por intentos, cambio de contraseña (obligatorio con clave temporal) | Implementado y probado |
| Panel ejecutivo (KPIs, tareas, notificaciones, salud) | Implementado |
| Asistente texto + voz (wake word, interrumpir, silenciar) | Implementado |
| Agenda: semana por profesional, crear, reprogramar, confirmar, cancelar, atendida (genera cargo), inasistencia; choques y horario validados | Implementado (pantalla + asistente) |
| Pacientes: alta, edición, búsqueda, archivo, consentimiento de contacto, historial de citas y cobros | Implementado |
| Cobros: cargos, pagos con aprobación según umbral, resumen | Implementado |
| Inventario: materiales, movimientos (entrada/salida/ajuste), alertas de stock y vencimiento | Implementado |
| Base de conocimiento: PDF con texto, Word, Markdown; búsqueda híbrida (texto completo + pgvector con e5 local); respuestas con fuente | Implementado |
| Usuarios y roles (propietario), configuración de clínica, auditoría consultable | Implementado |
| Agentes: coordinador, agenda, pacientes, finanzas, inventario, documental, automatizaciones | Implementados (reglas deterministas + LLM de respaldo) |
| Aprobaciones, tareas, automatizaciones n8n, informes PDF, rutinas inicio/cierre | Implementados |
| OCR de PDF escaneados, exportación Excel, calendario externo, WhatsApp/correo real, agentes comercial y auditor autónomo | Pendientes (no se muestran en la UI) |

## Datos

Esquema en `apps/web/src/server/db/migrations/` (`001_core.sql`, `002_modulos.sql`: pacientes ampliados, movimientos de inventario, base de conocimiento con `tsvector` español y `vector(384)`). Todas las tablas de negocio llevan `clinic_id`; cada consulta filtra por la clínica de la sesión. `audit_log` es solo inserción (trigger). `appointments` impide solapamientos por profesional (`EXCLUDE USING gist`).

## Decisiones y alternativas

| Decisión | Motivo | Alternativa futura |
|---|---|---|
| PGlite (con pgvector) o PostgreSQL 16 + pgvector | El mismo SQL corre en ambos; la suite pasa en los dos | Supabase gestionado con `DATABASE_URL` |
| Embeddings `multilingual-e5-small` local | Español, 384 dim., MIT, sin enviar documentos fuera | Modelo mayor o API externa con autorización |
| Whisper base q8 en Node | Sin binarios nativos extra; ~1× tiempo real en Ryzen 3 | whisper.cpp / faster-whisper en servidor dedicado |
| TTS del navegador | Sin coste ni licencias dudosas | Piper (verificar licencia de voces y espeak-ng GPL) o ElevenLabs con autorización |
| qwen3:1.7b | Única opción viable con 8 GB RAM | qwen3:4b/8b en hardware mayor o API externa |
| n8n Cloud (prueba) | Disponible y verificado | n8n self-hosted junto a la app (ver `docker/`) |
