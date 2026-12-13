import { NextResponse } from 'next/server';
import { detectFormat } from '@/lib/viewer/render';
import { validateAgainstXsd } from '@/lib/validation/xsd';
import { validateAgainstSchematron } from '@/lib/validation/schematron';
import { readJsonWithLimit, rateLimit } from '@/lib/api-guard';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const rateError = rateLimit(request, 'validate', 30, 60000);
  if (rateError) return NextResponse.json({ error: rateError }, { status: 429 });
  const parsed = await readJsonWithLimit<{ xml?: string }>(request, 5242880);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const body = parsed.data;

  const xml = (body.xml ?? '').trim();
  if (!xml) return NextResponse.json({ error: 'Keine XML übermittelt' }, { status: 400 });

  let format: ReturnType<typeof detectFormat>;
  try {
    format = detectFormat(xml);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Unbekanntes Format' },
      { status: 422 }
    );
  }

  const xsdFormat = format === 'cii' ? 'cii' : 'ubl';
  const [xsd, schematron] = await Promise.all([
    validateAgainstXsd(xml, xsdFormat),
    validateAgainstSchematron(xml, xsdFormat),
  ]);

  return NextResponse.json({
    format,
    validation: {
      xsdValid: xsd.valid,
      xsdIssues: xsd.issues,
      schematronValid: schematron.valid,
      schematronIssues: schematron.issues,
      valid: xsd.valid && schematron.valid,
    },
  });
}
