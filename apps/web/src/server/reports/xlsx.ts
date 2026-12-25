import JSZip from "jszip";

/** Escritor mínimo de Excel (.xlsx, Office Open XML) sin dependencias extra. Una hoja, encabezados en negrita. */
export type Cell = string | number | Date | null | undefined;

const XML_ESC: Record<string, string> = { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" };
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const esc = (s: string) => s.replace(/[<>&"]/g, (c) => XML_ESC[c]).replace(CONTROL, "");

function col(n: number) {
  let s = ""; let k = n + 1;
  while (k > 0) { const m = (k - 1) % 26; s = String.fromCharCode(65 + m) + s; k = Math.floor((k - 1) / 26); }
  return s;
}
// Excel cuenta días desde 1899-12-30 (fecha local de Lima, UTC-5 sin horario de verano).
const serial = (d: Date) => (d.getTime() - 5 * 3600000) / 86400000 + 25569;

export type XlsxOpts = { dateCols?: number[]; dateTimeCols?: number[]; moneyCols?: number[] };

export async function buildXlsx(sheetName: string, headers: string[], rows: Cell[][], opts: XlsxOpts = {}) {
  const cell = (v: Cell, ref: string, ci: number, header: boolean) => {
    if (v === null || v === undefined || v === "") return `<c r="${ref}"/>`;
    if (header) return `<c r="${ref}" t="inlineStr" s="1"><is><t>${esc(String(v))}</t></is></c>`;
    if (v instanceof Date) return `<c r="${ref}" s="${opts.dateTimeCols?.includes(ci) ? 3 : 2}"><v>${serial(v)}</v></c>`;
    if (typeof v === "number") return `<c r="${ref}"${opts.moneyCols?.includes(ci) ? ' s="4"' : ""}><v>${v}</v></c>`;
    // Evita inyección de fórmulas al abrir el archivo (=, +, -, @ al inicio).
    const s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(s)}</t></is></c>`;
  };
  const row = (r: Cell[], ri: number, header = false) => `<row r="${ri + 1}">${r.map((v, ci) => cell(v, `${col(ci)}${ri + 1}`, ci, header)).join("")}</row>`;
  const widths = headers.map((h, ci) => Math.min(60, Math.max(h.length, ...rows.slice(0, 200).map((r) => (r[ci] instanceof Date ? 16 : String(r[ci] ?? "").length))) + 2));
  const last = `${col(headers.length - 1)}${rows.length + 1}`;
  const safeName = esc(sheetName.slice(0, 31).replace(/[\\/?*[\]:]/g, " "));

  const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` +
    `<sheetData>${row(headers, 0, true)}${rows.map((r, i) => row(r, i + 1)).join("")}</sheetData>` +
    (rows.length ? `<autoFilter ref="A1:${last}"/>` : "") + "</worksheet>";

  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>');
  zip.file("_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
  zip.file("xl/workbook.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${safeName}" sheetId="1" r:id="rId1"/></sheets>` +
    (rows.length ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${safeName}'!$A$1:$${col(headers.length - 1)}$${rows.length + 1}</definedName></definedNames>` : "") +
    "</workbook>");
  zip.file("xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  zip.file("xl/styles.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="3"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/><numFmt numFmtId="166" formatCode="&quot;S/&quot; #,##0.00"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders>' +
    '<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="166" applyNumberFormat="1"/></cellXfs></styleSheet>');
  zip.file("xl/worksheets/sheet1.xml", sheet);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
