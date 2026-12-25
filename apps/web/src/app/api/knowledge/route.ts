import { handle } from "@/server/http";
import { UserError } from "@/server/core/errors";
import { addDocument, extractText, listDocuments, MAX_UPLOAD_BYTES } from "@/server/modules/conocimiento";

export const runtime = "nodejs";

export const GET = handle(async (ctx) => ({ items: await listDocuments(ctx) }));

/** Carga multipart: file + title + category. El texto extraído se guarda; el archivo original no. */
export const POST = handle(async (ctx, req) => {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 100_000) throw new UserError("El archivo supera 8 MB.");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new UserError("Adjunte un archivo.");
  if (file.size > MAX_UPLOAD_BYTES) throw new UserError("El archivo supera 8 MB.");
  const content = await extractText(file.name, file.type, Buffer.from(await file.arrayBuffer()));
  return addDocument(ctx, { title: form.get("title") || file.name.replace(/\.[^.]+$/, ""), category: form.get("category") || undefined },
    { name: file.name, mime: file.type || "application/octet-stream", content });
});
