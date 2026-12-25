import { describe, it, expect } from "vitest";
import { freshDb, ctxFor } from "./helpers";
import { indexPending, searchKnowledge } from "@/server/modules/conocimiento";

// Búsqueda semántica con el modelo local de embeddings (se descarga una vez a data/models).
// Se ejecuta con KB_SEMANTIC=1 para no exigir la descarga en cada corrida.
describe.runIf(process.env.KB_SEMANTIC === "1")("búsqueda semántica (pgvector + e5 local)", () => {
  it("encuentra por significado aunque no coincidan las palabras", async () => {
    const { db, clinicA } = await freshDb();
    const n = await indexPending(db);
    expect(n).toBeGreaterThan(0);
    const ctx = await ctxFor(db, clinicA, "recepcion");
    // Ninguna de estas palabras aparece literalmente: «tardanza», «demorarse», «impuntual».
    const hits = await searchKnowledge(ctx, "¿qué pasa si el paciente se demora en llegar?");
    expect(hits[0]?.content).toMatch(/tolerancia de 15 minutos/);
    expect(["vector", "ambos"]).toContain(hits[0].via);
    const pay = await searchKnowledge(ctx, "¿puedo pagar con el celular?");
    expect(pay.map((h) => h.content).join(" ")).toMatch(/Yape/);
  }, 600_000);
});
