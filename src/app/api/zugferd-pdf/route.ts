import { NextResponse } from 'next/server';
import {
  parseCiiInvoice,
  CiiParseError,
} from '@/lib/parse/cii-parse';
import { renderInvoicePdf } from '@/lib/pdf/invoice-pdf';
import { embedZugferd, zugferdConformanceLevelFromXml } from '@/lib/pdf/embed';
import { bodySizeLimit, rateLimit } from '@/lib/api-guard';

export const runtime = 'nodejs';

/**
 * POST { xml } → ZUGFeRD-PDF-Download.
 *
 * Anders als /api/pdf wird hier die übermittelte XML **unverändert** als
 * Beilage eingebettet (keine Regenerierung aus dem Formularmodell) und es
 * findet keine XRechnung-Schematron-Blockade statt — so lassen sich auch
 * fremde ZUGFeRD-EN16931-/EXTENDED-Rechnungen zu einem PDF mit Beilage machen.
 * Voraussetzung: CII CrossIndustryInvoice (UBL wird abgelehnt).
 */
export async function POST(request: Request) {
  const sizeError = bodySizeLimit(request, 26214400);
  if (sizeError) return NextResponse.json({ error: sizeError }, { status: 413 });
  const rateError = rateLimit(request, 'zugferd-pdf', 10, 60000);
  if (rateError) return NextResponse.json({ error: rateError }, { status: 429 });
  let body: { xml?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Ungültiges JSON' }, { status: 400 });
  }

  const xml = (body.xml ?? '').trim();
  if (!xml) {
    return NextResponse.json({ error: 'Keine XML übermittelt' }, { status: 400 });
  }

  if (/<\s*(?:[\w.-]+:)?CrossIndustryDocument[\s>]/.test(xml)) {
    return NextResponse.json(
      { error: 'ZUGFeRD 1.0 (CrossIndustryDocument) wird nicht unterstützt — bitte ZUGFeRD 2.x / Factur-X verwenden.' },
      { status: 422 }
    );
  }

  let invoice;
  try {
    invoice = parseCiiInvoice(xml);
  } catch (e) {
    const msg =
      e instanceof CiiParseError
        ? e.message
        : `CII-Parsing fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`;
    return NextResponse.json({ error: msg }, { status: 422 });
  }

  try {
    const plain = await renderInvoicePdf(invoice);
    const pdf = await embedZugferd(plain, xml, {
      documentTitle: `${invoice.typeCode === '381' ? 'Gutschrift' : 'Rechnung'} ${invoice.number}`,
      conformanceLevel: zugferdConformanceLevelFromXml(xml),
      language: 'de-DE',
    });

    const filename = `${invoice.number.replace(/[^A-Za-z0-9._-]+/g, '_') || 'Rechnung'}_zugferd.pdf`;
    return new NextResponse(Buffer.from(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: `PDF-Erzeugung fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}` },
      { status: 500 }
    );
  }
}
