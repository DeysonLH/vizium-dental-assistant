// Genera los JSON importables de n8n a partir del código de /workflows/code.
// El token NO va en el JSON: el nodo de validación lleva el marcador __VIZIUM_TOKEN_SHA256__,
// que se reemplaza al importar (ver docs/N8N.md) con el SHA-256 del token de su .env.
import fs from "node:fs";
const code = (f) => fs.readFileSync(new URL(`./code/${f}`, import.meta.url), "utf8").trimEnd();
const SUB_ID = "__ID_WORKFLOW_VALIDAR_SOLICITUD__";
const schema = ["headers", "body", "expectedAction"].map((id) => ({ id, displayName: id, required: false, defaultMatch: false, display: true, canBeUsedToMatch: true, type: id === "expectedAction" ? "string" : "object" }));
const settings = { executionOrder: "v1", executionTimeout: 60, saveDataSuccessExecution: "all", saveDataErrorExecution: "all" };
const n = (name, type, typeVersion, position, parameters, extra = {}) => ({ name, type, typeVersion, position, parameters, ...extra });
const ifValid = (name, field, pos) => n(name, "n8n-nodes-base.if", 2.2, pos, { conditions: { options: { caseSensitive: true, leftValue: "", typeValidation: "strict" }, conditions: [{ leftValue: `={{ $json.${field} }}`, operator: { type: "boolean", operation: "true", singleValue: true } }], combinator: "and" } });
const webhook = (path, pos) => n("Recibir solicitud", "n8n-nodes-base.webhook", 2.3, pos, { httpMethod: "POST", path, responseMode: "responseNode", options: { ignoreBots: true } });
const validar = (action, pos) => n("Validar solicitud", "n8n-nodes-base.executeWorkflow", 1.4, pos, { source: "database", workflowId: { __rl: true, mode: "id", value: SUB_ID, cachedResultName: "VIZIUM | Core - Validar solicitud" }, mode: "once", workflowInputs: { mappingMode: "defineBelow", value: { headers: "={{ $json.headers }}", body: "={{ $json.body }}", expectedAction: action }, matchingColumns: [], schema }, options: { waitForSubWorkflow: true } });
const ok = (pos) => n("Responder resultado", "n8n-nodes-base.respondToWebhook", 1.5, pos, { respondWith: "firstIncomingItem", options: { responseCode: 200 } });
const err = (pos) => n("Responder error", "n8n-nodes-base.respondToWebhook", 1.5, pos, { respondWith: "json", responseBody: "={{ JSON.stringify({ ok: false, error: $json.error }) }}", options: { responseCode: "={{ $json.status }}" } });
const c = (a, b, i = 0) => ({ [a]: { main: [] } }) && [a, b, i];
const conn = (pairs) => { const o = {}; for (const [a, b, i = 0] of pairs) { o[a] ??= { main: [] }; while (o[a].main.length <= i) o[a].main.push([]); o[a].main[i].push({ node: b, type: "main", index: 0 }); } return o; };

const wfs = {
  "vizium-core-validar-solicitud.json": {
    name: "VIZIUM | Core - Validar solicitud",
    nodes: [
      n("Solicitud a validar", "n8n-nodes-base.executeWorkflowTrigger", 1.3, [0, 0], { inputSource: "workflowInputs", workflowInputs: { values: [{ name: "headers", type: "object" }, { name: "body", type: "object" }, { name: "expectedAction", type: "string" }] } }),
      n("Validar token y contrato", "n8n-nodes-base.code", 2, [224, 0], { mode: "runOnceForAllItems", language: "javaScript", jsCode: code("validar-solicitud.js") }),
    ],
    connections: conn([["Solicitud a validar", "Validar token y contrato"]]),
    settings: { executionOrder: "v1", callerPolicy: "workflowsFromSameOwner" },
  },
  "vizium-ops-resumen-operativo.json": {
    name: "VIZIUM | Operaciones - Resumen operativo",
    nodes: [webhook("vizium/v1/resumen-operativo", [0, 96]), validar("resumen_operativo", [224, 96]), ifValid("Solicitud válida", "valid", [448, 96]),
      n("Calcular prioridades", "n8n-nodes-base.code", 2, [672, 0], { mode: "runOnceForAllItems", language: "javaScript", jsCode: code("calcular-prioridades.js") }), ok([896, 0]), err([672, 192])],
    connections: conn([["Recibir solicitud", "Validar solicitud"], ["Validar solicitud", "Solicitud válida"], ["Solicitud válida", "Calcular prioridades"], ["Solicitud válida", "Responder error", 1], ["Calcular prioridades", "Responder resultado"]]),
    settings,
  },
  "vizium-agenda-recordatorios-confirmacion.json": {
    name: "VIZIUM | Agenda - Recordatorios de confirmacion",
    nodes: [webhook("vizium/v1/recordatorios-confirmacion", [0, 128]), validar("recordatorios_confirmacion", [224, 128]), ifValid("Solicitud válida", "valid", [448, 128]),
      n("Preparar recordatorios", "n8n-nodes-base.code", 2, [672, 48], { mode: "runOnceForAllItems", language: "javaScript", jsCode: code("preparar-recordatorios.js") }),
      ifValid("Preparación correcta", "ok", [896, 48]), ok([1120, 0]), err([1120, 224])],
    connections: conn([["Recibir solicitud", "Validar solicitud"], ["Validar solicitud", "Solicitud válida"], ["Solicitud válida", "Preparar recordatorios"], ["Solicitud válida", "Responder error", 1], ["Preparar recordatorios", "Preparación correcta"], ["Preparación correcta", "Responder resultado"], ["Preparación correcta", "Responder error", 1]]),
    settings,
  },
};
for (const [f, wf] of Object.entries(wfs)) fs.writeFileSync(new URL(`./${f}`, import.meta.url), JSON.stringify(wf, null, 2) + "\n");
console.log("JSON generados:", Object.keys(wfs).join(", "));
