# Instalación, configuración, uso y despliegue

## Requisitos (modo local verificado)

- Windows 10/11, macOS o Linux; 8 GB RAM mínimo (16 GB recomendado).
- Node.js 22+ (probado con 24.22) y npm.
- Ollama con `qwen3:1.7b` (`ollama pull qwen3:1.7b`). Opcional: sin Ollama el asistente sigue respondiendo todo lo de negocio; solo pierde preguntas generales.
- Microsoft Edge o Chrome (micrófono y voces del sistema). En Windows, instale la voz española "Sabina" o "Helena" para mejor TTS.
- Base de datos: PGlite embebido (sin instalar nada) **o** PostgreSQL 16 + pgvector en Docker (recomendado; verificado en este equipo con Docker Desktop 4.103 sobre WSL2).

## Instalación

```powershell
cd apps/web
npm install
copy .env.example .env.local   # luego complete SESSION_SECRET y N8N_*
npm run db:reset               # crea esquema + datos FICTICIOS
npm run build
npm start                      # http://127.0.0.1:3100
```

### PostgreSQL + pgvector con Docker (verificado)

```powershell
cd docker
copy .env.example .env          # complete POSTGRES_PASSWORD, SESSION_SECRET, N8N_ENCRYPTION_KEY, N8N_WEBHOOK_TOKEN
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db   # publica solo en 127.0.0.1:55432
```

En `apps/web/.env.local`: `DATABASE_URL=postgres://vizium:<POSTGRES_PASSWORD>@127.0.0.1:55432/vizium`. Luego `npm run db:migrate` y `npm run db:seed` (los scripts leen `.env.local`). `db:reset` solo reinicia la base local PGlite y se niega a tocar `DATABASE_URL`. Se usa el puerto 55432 porque Windows reserva el 5432 en algunos equipos con Hyper-V.

El primer uso del micrófono descarga el modelo Whisper (~80 MB) y la primera indexación de la base de conocimiento descarga `multilingual-e5-small` (~120 MB, MIT) a `data/models`. `EMBEDDINGS=off` desactiva la búsqueda semántica (queda la búsqueda por palabras). `npm install` avisa de scripts de instalación de `onnxruntime-node`, `protobufjs` y `esbuild`: se inspeccionaron y no son necesarios en Windows (los binarios vienen incluidos; el de onnxruntime solo descarga CUDA).

## Usuarios demo (datos ficticios)

Contraseña: valor de `VIZIUM_DEMO_PASSWORD` (por defecto `Vizium-Demo-2026`).

| Usuario | Clínica | Rol |
|---|---|---|
| gerencia@sonrisaplena.demo | Clínica Dental Sonrisa Plena (Miraflores) | Gerencia (owner) |
| recepcion@sonrisaplena.demo | Sonrisa Plena | Recepción |
| finanzas@sonrisaplena.demo | Sonrisa Plena | Finanzas |
| gerencia@dentalandina.demo | Dental Andina (Cayma, Arequipa) | Gerencia — prueba de aislamiento |

## Uso rápido

- Escriba o pulse el micrófono. Con "Escucha activa" encendida, diga "Hey VIZIUM" y la orden (o la orden en los 8 s siguientes).
- `Esc` o el botón de detener interrumpe la voz. El interruptor de voz silencia las respuestas habladas.
- Gestión por voz o texto: "Agenda una cita de limpieza para María Fernanda Rojas el lunes a las 10 con la doctora Paredes", "Confirma la cita de Rosa Quispe", "Reprograma la cita del lunes de Ana Castillo para el martes a las 4", "Cancela la cita de Carlos Mendoza", "Jorge Salazar no vino", "Dame el teléfono de Patricia León". Si falta un dato o hay ambigüedad, el asistente pregunta en vez de suponer.
- Exportar: botón «Excel» en Agenda, Pacientes, Cobros e Inventario (recepción no exporta saldos). Informes PDF: «Enviar por correo» aparece para el propietario cuando el correo está activo.
- Base de conocimiento: "¿Qué formas de pago aceptamos?", "¿Cuál es la política de cancelaciones?". Responde con el documento de la clínica como fuente.
- Ejemplos: "¿Qué pacientes tenemos mañana?", "¿Quiénes tienen pagos pendientes?", "¿Qué materiales están por agotarse?", "Genera el informe operativo en PDF", "Ejecuta el resumen operativo", "Envía recordatorios de confirmación a los pacientes de mañana" (crea una aprobación).

## Pruebas

```powershell
npm test               # unitarias + evals de enrutamiento (PGlite en memoria)
# mismas pruebas contra PostgreSQL real (crea bases temporales vizium_test_*):
$env:TEST_DATABASE_URL = "postgres://vizium:<clave>@127.0.0.1:55432/vizium"; npm test
$env:KB_SEMANTIC = "1"; npx vitest run tests/unit/kb-semantic.test.ts   # búsqueda semántica con el modelo local
npm run test:e2e       # demo de 10 pasos y seguridad (Edge, micrófono simulado)
npm run typecheck
```

## Alta de una clínica nueva

```powershell
npm run clinic:create -- --nombre "Clínica Dental Lima" --slug dental-lima --distrito "Surco, Lima" --correo dueno@clinica.pe --propietario "Dra. Ana Pérez"
```

Crea la clínica vacía (sin pacientes), un profesional, un catálogo base de 5 servicios editable y el usuario propietario con una contraseña temporal que se muestra una sola vez y debe cambiarse en el primer ingreso. Luego el propietario configura horarios en **Configuración** y credenciales en **Integraciones**.

## Configuración por clínica

`clinics.settings` (JSON): horario, duración de turnos, horarios de rutinas (`inicio_dia` 07:30, `cierre_dia` 19:30), voz (activación, guardar transcripciones), días de aviso de vencimiento, expiración de aprobaciones. Se edita en **Configuración** (propietario y administración): horario por día, rutinas, voz y retención, monto máximo de pagos sin aprobación (por defecto 0: todo pago pasa por aprobación), profesionales y servicios. Cada cambio queda en la auditoría.

## Despliegue y actualización (servidor propio)

1. Servidor Linux con TLS (Caddy/Nginx delante de la app). Nunca exponga Ollama (11434) ni PostgreSQL a Internet.
2. `DATABASE_URL` a PostgreSQL 16 + pgvector; `SESSION_SECRET` fuerte; `NODE_ENV=production`.
3. Actualizar: `git pull` → `npm ci` → `npm run db:migrate` (migraciones versionadas en `schema_migrations`) → `npm run build` → reiniciar el servicio. Respalde la BD antes de migrar (`pg_dump`).
4. `docker/docker-compose.yml` describe el despliegue completo (app, Postgres+pgvector, n8n, Ollama). En este equipo se verificó el servicio `db` (PostgreSQL 16 + pgvector) con la app y las pruebas; los servicios `app`, `n8n` y `ollama` del compose aún no se han levantado aquí (8 GB de RAM): pruébelos en el servidor antes de producción.

## Respaldos

- BD: `pg_dump` diario con retención de 30 días (o copia de `data/pglite` con la app detenida).
- Workflows: JSON en `workflows/` (este repositorio).
- Secretos: gestor de contraseñas del titular; nunca en git.
