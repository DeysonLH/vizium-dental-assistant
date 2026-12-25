# Dependencias, licencias y costos

## Dependencias de ejecución (leídas de `node_modules/*/package.json`)

| Paquete | Uso | Licencia |
|---|---|---|
| next 16.5, react/react-dom 19.3 | UI + API | MIT |
| @electric-sql/pglite 0.6 | Postgres embebido (WASM) | Apache-2.0 |
| pg 8 | PostgreSQL real | MIT |
| @huggingface/transformers 4.3 | Whisper (STT) local | Apache-2.0 |
| onnxruntime-node/web 1.30 | Inferencia ONNX | MIT |
| sharp (transitiva) | Imágenes en transformers.js | Apache-2.0 (libvips LGPL-3.0) |
| jose 6 | JWT | MIT |
| bcryptjs 3 | Hash de contraseñas | BSD-3-Clause |
| zod 4 | Validación | MIT |
| pdf-lib 1.17 | PDF | MIT |
| tailwindcss 4 | Estilos | MIT |

Desarrollo: typescript 5.9 (Apache-2.0), vitest 5 (MIT), @playwright/test 1.66 (Apache-2.0), tsx (MIT).

Modelos: Whisper base (`onnx-community/whisper-base`, MIT), Qwen3 1.7B (Apache-2.0). Voces TTS: las del sistema operativo del usuario (no se redistribuyen).

Todas permiten uso comercial. Pendiente antes de distribuir: aviso de terceros (NOTICE) y revisión de libvips si se empaqueta como instalador.

## Rendimiento medido (Ryzen 3, 8 GB, sin GPU)

| Operación | Resultado |
|---|---|
| Whisper base q8, audio 3,9 s | 3,6 s (≈1× tiempo real); carga + 2 archivos 22,5 s; RSS 790 MB |
| Consulta determinista (citas de mañana) | ~0,3 s |
| Resumen operativo vía n8n Cloud | ~4 s |
| Pregunta general vía Ollama qwen3:1.7b (en frío) | ~25 s |
| Demo e2e de 10 pasos | ~60 s |

Con 8 GB, Whisper + Ollama + navegador dejan poca RAM libre; para clientes se recomienda 16 GB o LLM externo.

## Dependencias añadidas en la fase 2

| Paquete / modelo | Licencia | Uso |
|---|---|---|
| @electric-sql/pglite-pgvector 0.1.3 | Apache-2.0 | pgvector en la base local |
| pdfjs-dist 6.5 | Apache-2.0 | Texto de PDF |
| mammoth 1.13 | BSD-2-Clause | Texto de Word (.docx) |
| Xenova/multilingual-e5-small (ONNX q8) | MIT | Embeddings locales para la base de conocimiento |
| Imagen pgvector/pgvector:pg16 | PostgreSQL License | Base de datos en Docker |
| tesseract.js 7 (+ datos `spa`) | Apache-2.0 | OCR local |
| @napi-rs/canvas | MIT | Rasterizar PDF escaneados para OCR |
| nodemailer 10 | MIT-0 | Correo SMTP |
| jszip | MIT o GPL-3.0 (doble licencia; se usa bajo MIT) | Exportación Excel propia |

Docker Desktop es gratuito para uso personal y empresas pequeñas (menos de 250 empleados y menos de USD 10 M de ingresos anuales); verifique los términos vigentes antes de instalarlo en clientes.

## Estimación de costos mensuales (USD, referencial, sin IGV)

| Escenario | Componentes | Costo |
|---|---|---|
| Local (actual) | PC de la clínica, Ollama, Whisper, PGlite | 0 + electricidad |
| Servidor propio por clínica | VPS 4 vCPU/8 GB (app + Postgres + n8n self-hosted) | 20–40 |
| Con LLM externo | Haiku/GPT-mini, ~300 consultas/día que lleguen al LLM (la mayoría son deterministas y no consumen tokens) | 3–15 |
| n8n Cloud | Plan de pago tras la prueba | según plan vigente de n8n (verificar) |
| WhatsApp Cloud API | Conversaciones de utilidad (recordatorios), tarifa Meta para Perú | variable por mensaje (verificar tarifa vigente) |

Precios de terceros cambian: verificar en la web de cada proveedor antes de cotizar. Ningún servicio de pago está contratado.
