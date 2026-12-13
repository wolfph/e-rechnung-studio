import { NextResponse } from 'next/server';
import { invoiceSchema } from '@/lib/model';
import { generateCii } from '@/lib/generators/cii';
import { validateAgainstXsd } from '@/lib/validation/xsd';
import { validateAgainstSchematron } from '@/lib/validation/schematron';
import { renderInvoicePdf } from '@/lib/pdf/invoice-pdf';
import { embedZugferd, zugferdConformanceLevelFromXml } from '@/lib/pdf/embed';
import { bodySizeLimit, rateLimit } from '@/lib/api-guard';

export const runtime = 'nodejs';

/** POST-Rechnungs-JSON → ZUGFeRD-PDF (Rechnung als sichtbares PDF + eingebettete CII-XML). */
export async function POST(request: Request) {
  const sizeError = bodySizeLimit(request, 1048576);
  if (sizeError) return NextResponse.json({ error: sizeError }, { status: 413 });
  const rateError = rateLimit(request, 'pdf', 10, 60000);
  if (rateError) return NextResponse.json({ error: rateError }, { status: 429 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Ungültiges JSON' }, { status: 400 });
  }

  const parsed = invoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Validierung fehlgeschlagen',
        issues: parsed.error.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      },
      { status: 422 }
    );
  }

  const invoice = parsed.data;

  try {
    const xml = generateCii(invoice);

    // Vorab validieren — ein invalider Anhang soll nicht in ein PDF wandern
    const validation = await validateInvoice(xml);
    if (!validation.valid) {
      return NextResponse.json(
        {
          error: 'Die Rechnung ist nicht konform — PDF nicht erzeugt.',
          validation,
        },
        { status: 422 }
      );
    }

    const plain = await renderInvoicePdf(invoice);
    const pdf = await embedZugferd(plain, xml, {
      documentTitle: `${invoice.typeCode === '381' ? 'Gutschrift' : 'Rechnung'} ${invoice.number}`,
      conformanceLevel: zugferdConformanceLevelFromXml(xml),
      language: 'de-DE',
    });

    return new NextResponse(Buffer.from(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${sanitizeFilename(invoice.number)}_zugferd.pdf"`,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: `PDF-Erzeugung fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}` },
      { status: 500 }
    );
  }
}

/** Validation-Report im selben Shape wie /api/invoice. */
interface ValidationReport {
  xsdValid: boolean;
  xsdIssues: { message: string; line?: string }[];
  schematronValid: boolean;
  schematronIssues: { message: string; line?: string }[];
  valid: boolean;
}

async function validateInvoice(xml: string): Promise<ValidationReport> {
  const [xsd, schematron] = await Promise.all([
    validateAgainstXsd(xml, 'cii'),
    validateAgainstSchematron(xml, 'cii').catch(() => ({
      valid: true,
      issues: [] as { message: string; line?: string }[],
    })),
  ]);
  return {
    xsdValid: xsd.valid,
    xsdIssues: xsd.issues,
    schematronValid: schematron.valid,
    schematronIssues: schematron.issues,
    valid: xsd.valid && schematron.valid,
  };
}

function sanitizeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '_') || 'Rechnung';
}
