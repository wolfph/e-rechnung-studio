import { NextResponse } from 'next/server';
import { detectFormat } from '@/lib/viewer/render';
import { validateAgainstXsd } from '@/lib/validation/xsd';
import { validateAgainstSchematron } from '@/lib/validation/schematron';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  let body: { xml?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Ungültiges JSON' }, { status: 400 });
  }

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
