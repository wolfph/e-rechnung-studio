import { NextResponse } from 'next/server';
import { readBytesWithLimit, readBodyWithLimit, rateLimit } from '@/lib/api-guard';
import {
  extractInvoiceXmlFromPdf,
  PdfExtractError,
} from '@/lib/pdf/extract';

export const runtime = 'nodejs';

/** POST { data: base64, filename? } oder Raw-Upload (Content-Type: application/pdf) */
export async function POST(request: Request) {
  const rateError = rateLimit(request, 'pdf-extract', 10, 60000);
  if (rateError) return NextResponse.json({ error: rateError }, { status: 429 });
  try {
    let bytes: Uint8Array;
    const contentType = request.headers.get('content-type') ?? '';

    if (contentType.includes('application/json')) {
      const bodyRes = await readBodyWithLimit(request, 26214400);
      if (!bodyRes.ok) return NextResponse.json({ error: bodyRes.error }, { status: 413 });
      let body: { data?: string; filename?: string };
      try {
        body = JSON.parse(bodyRes.data) as { data?: string; filename?: string };
      } catch {
        return NextResponse.json({ error: 'Ungültiges JSON' }, { status: 400 });
      }
      if (!body.data) {
        return NextResponse.json(
          { error: 'Keine PDF-Daten übermittelt (Feld „data“) — bitte eine PDF-Datei hochladen.' },
          { status: 400 },
        );
      }
      let buf: Buffer;
      try {
        buf = Buffer.from(body.data, 'base64');
      } catch {
        return NextResponse.json({ error: 'Ungültige Base64-Daten' }, { status: 400 });
      }
      bytes = new Uint8Array(buf);
    } else {
      // Raw-Upload: PDF-Binary direkt als Body (gestreamt, mit Größenlimit)
      const bodyRes = await readBytesWithLimit(request, 26214400);
      if (!bodyRes.ok) return NextResponse.json({ error: bodyRes.error }, { status: 413 });
      bytes = bodyRes.data;
    }

    const result = extractInvoiceXmlFromPdf(bytes);
    return NextResponse.json(result);
  } catch (e) {
    if (e instanceof PdfExtractError) {
      const status = e.code === 'INVALID_PDF' ? 400 : 422;
      return NextResponse.json({ error: e.message, code: e.code }, { status });
    }
    return NextResponse.json(
      { error: `Extraktion fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}` },
      { status: 500 },
    );
  }
}
