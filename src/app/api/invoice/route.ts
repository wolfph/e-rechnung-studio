import { NextResponse } from 'next/server';
import { invoiceSchema } from '@/lib/model';
import { generateUbl } from '@/lib/generators/ubl';
import { generateCii } from '@/lib/generators/cii';
import { validateAgainstXsd } from '@/lib/validation/xsd';
import { validateAgainstSchematron } from '@/lib/validation/schematron';

export const runtime = 'nodejs';

export async function POST(request: Request) {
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
  const xml = invoice.format === 'cii-zugferd' ? generateCii(invoice) : generateUbl(invoice);

  const format = invoice.format === 'cii-zugferd' ? 'cii' : 'ubl';
  const [xsd, schematron] = await Promise.all([
    validateAgainstXsd(xml, format),
    validateAgainstSchematron(xml, format),
  ]);

  return NextResponse.json({
    xml,
    filename: `${invoice.number.replace(/[^\w.-]+/g, '_')}_${invoice.format === 'cii-zugferd' ? 'zugferd.xml' : 'xrechnung.xml'}`,
    validation: {
      xsdValid: xsd.valid,
      xsdIssues: xsd.issues,
      schematronValid: schematron.valid,
      schematronIssues: schematron.issues,
      valid: xsd.valid && schematron.valid,
    },
  });
}
