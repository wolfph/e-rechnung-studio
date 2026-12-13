import { NextResponse } from 'next/server';
import { invoiceSchema } from '@/lib/model';
import { generateUbl } from '@/lib/generators/ubl';
import { generateCii } from '@/lib/generators/cii';
import { validateAgainstXsd } from '@/lib/validation/xsd';
import { validateAgainstSchematron } from '@/lib/validation/schematron';
import { readJsonWithLimit, rateLimit } from '@/lib/api-guard';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const rateError = rateLimit(request, 'invoice', 30, 60000);
  if (rateError) return NextResponse.json({ error: rateError }, { status: 429 });
  const parsedBody = await readJsonWithLimit<unknown>(request, 1048576);
  if (!parsedBody.ok)
    return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
  const body = parsedBody.data;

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
