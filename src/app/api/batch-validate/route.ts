import { NextResponse } from 'next/server';
import { detectFormat } from '@/lib/viewer/render';
import { validateAgainstXsd } from '@/lib/validation/xsd';
import { validateAgainstSchematron } from '@/lib/validation/schematron';
import { extractInvoiceXmlFromPdf, PdfExtractError } from '@/lib/pdf/extract';
import type { BatchResultItem, BatchSummary, ValidationReport } from '@/lib/validation-types';
import { bodySizeLimit, rateLimit } from '@/lib/api-guard';

export const runtime = 'nodejs';

const MAX_FILES = 50;
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB pro Datei

/**
 * POST multipart/form-data mit einem oder mehreren Feldern „files“.
 * Akzeptiert E-Rechnungs-XML (UBL/CII) und ZUGFeRD-PDFs (XML wird
 * aus dem PDF-Anhang extrahiert). Prüft jede Datei einzeln gegen
 * XSD und Schematron — eine fehlerhafte Datei bricht den Lauf nicht ab.
 */
export async function POST(request: Request) {
  const rateError = rateLimit(request, 'batch-validate', 6, 60000);
  if (rateError) return NextResponse.json({ error: rateError }, { status: 429 });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'Ungültiger Upload (multipart/form-data erwartet)' },
      { status: 400 },
    );
  }

  const files = form.getAll('files').filter((f): f is File => f instanceof File);
  if (files.length === 0) {
    return NextResponse.json({ error: 'Keine Dateien übermittelt' }, { status: 400 });
  }
  if (files.length > MAX_FILES) {
    return NextResponse.json(
      { error: `Zu viele Dateien: ${files.length} (maximal ${MAX_FILES} pro Lauf)` },
      { status: 413 },
    );
  }

  // Sequenziell: XSD (WASM) und Schematron (SaxonJS) sind CPU-lastig,
  // Parallelität brächte hier keinen Gewinn.
  const results: BatchResultItem[] = [];
  for (const file of files) {
    results.push(await checkFile(file));
  }

  const summary: BatchSummary = {
    total: results.length,
    valid: results.filter((r) => r.status === 'valid').length,
    invalid: results.filter((r) => r.status === 'invalid').length,
    errors: results.filter((r) => r.status === 'error').length,
  };

  return NextResponse.json({ results, summary });
}

async function checkFile(file: File): Promise<BatchResultItem> {
  const item: BatchResultItem = {
    filename: file.name,
    size: file.size,
    source: 'xml',
    status: 'error',
  };

  if (file.size === 0) {
    item.error = 'Leere Datei';
    return item;
  }
  if (file.size > MAX_FILE_BYTES) {
    item.error = `Datei zu groß (${(file.size / 1024 / 1024).toFixed(1)} MB, maximal ${MAX_FILE_BYTES / 1024 / 1024} MB)`;
    return item;
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  // PDF-Erkennung über die Magic Bytes „%PDF“, nicht über die Endung
  const isPdf =
    bytes.length > 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46;

  let xml: string;
  if (isPdf) {
    item.source = 'pdf';
    try {
      const extracted = extractInvoiceXmlFromPdf(bytes);
      xml = extracted.xml;
      item.pdfAttachment = extracted.attachmentName;
    } catch (e) {
      item.error =
        e instanceof PdfExtractError
          ? e.message
          : `PDF-Extraktion fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`;
      return item;
    }
  } else {
    xml = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }

  try {
    item.format = detectFormat(xml);
  } catch (e) {
    item.error = e instanceof Error ? e.message : 'Unbekanntes Format';
    return item;
  }

  const xsdFormat = item.format === 'cii' ? 'cii' : 'ubl';
  const [xsd, schematron] = await Promise.all([
    validateAgainstXsd(xml, xsdFormat),
    validateAgainstSchematron(xml, xsdFormat),
  ]);

  const validation: ValidationReport = {
    xsdValid: xsd.valid,
    xsdIssues: xsd.issues,
    schematronValid: schematron.valid,
    schematronIssues: schematron.issues,
    valid: xsd.valid && schematron.valid,
  };
  item.validation = validation;
  item.status = validation.valid ? 'valid' : 'invalid';
  return item;
}
