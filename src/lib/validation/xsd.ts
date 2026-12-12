import { validateXML, type XMLValidationResult, type XMLValidationError } from 'xmllint-wasm';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';

export type InvoiceFormat = 'ubl' | 'cii';

export interface SchemaIssue {
  message: string;
  line?: string;
}

/* ------------------------------------------------------------------ */
/* Dateisystem-Zugriff auf die gebündelten Schemas                     */
/* ------------------------------------------------------------------ */

function schemaRoot(): string {
  return path.join(process.cwd(), 'schemas', 'xsd');
}

function walk(dir: string, base = dir): { fileName: string; contents: string }[] {
  const out: { fileName: string; contents: string }[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else if (entry.name.endsWith('.xsd')) {
      out.push({
        fileName: path.relative(base, full).replace(/\\+/g, '/'),
        contents: readFileSync(full, 'utf8'),
      });
    }
  }
  return out;
}

interface SchemaSet {
  main: { fileName: string; contents: string };
  preload: { fileName: string; contents: string }[];
}

let cache: Record<InvoiceFormat, SchemaSet> | null = null;

function loadSchemas(): Record<InvoiceFormat, SchemaSet> {
  if (cache) return cache;

  const ublFiles = walk(path.join(schemaRoot(), 'ubl'));
  const ublMainFile = ublFiles.find((f) => f.fileName === 'maindoc/UBL-Invoice-2.1.xsd');
  if (!ublMainFile) throw new Error('UBL-Invoice-2.1.xsd nicht gefunden');

  const ublPreload: SchemaSet['preload'] = [];
  for (const f of ublFiles) {
    if (f === ublMainFile) continue;
    ublPreload.push({
      fileName: f.fileName.startsWith('maindoc/') ? f.fileName.slice('maindoc/'.length) : f.fileName,
      contents: f.contents,
    });
    if (f.fileName.startsWith('common/')) {
      ublPreload.push({ fileName: '../' + f.fileName, contents: f.contents });
      ublPreload.push({ fileName: path.basename(f.fileName), contents: f.contents });
    }
  }

  const ciiFiles = walk(path.join(schemaRoot(), 'cii'));
  const ciiMainFile = ciiFiles.find((f) => f.fileName.endsWith('CrossIndustryInvoice_100pD16B.xsd'));
  if (!ciiMainFile) throw new Error('CrossIndustryInvoice_100pD16B.xsd nicht gefunden');

  cache = {
    ubl: { main: { fileName: 'UBL-Invoice-2.1.xsd', contents: ublMainFile.contents }, preload: ublPreload },
    cii: {
      main: { fileName: 'CrossIndustryInvoice_100pD16B.xsd', contents: ciiMainFile.contents },
      preload: ciiFiles
        .filter((f) => f !== ciiMainFile)
        .map((f) => ({ fileName: path.basename(f.fileName), contents: f.contents })),
    },
  };
  return cache;
}

/* ------------------------------------------------------------------ */
/* XSD-Validierung (libxml2/WASM)                                      */
/* ------------------------------------------------------------------ */

export async function validateAgainstXsd(
  xml: string,
  format: InvoiceFormat
): Promise<{ valid: boolean; issues: SchemaIssue[] }> {
  const { main, preload } = loadSchemas()[format];
  let result: XMLValidationResult;
  try {
    result = await validateXML({
      xml: [{ fileName: 'invoice.xml', contents: xml }],
      schema: [main],
      preload,
      initialMemoryPages: 1024,
      maxMemoryPages: 4096,
    });
  } catch (e) {
    return { valid: false, issues: [{ message: e instanceof Error ? e.message : String(e) }] };
  }
  const issues: SchemaIssue[] = (result.errors ?? []).map((m: XMLValidationError) => ({
    message: m.message,
    line: m.loc ? String(m.loc.lineNumber) : undefined,
  }));
  return { valid: result.valid, issues };
}
