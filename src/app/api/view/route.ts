import { NextResponse } from 'next/server';
import { renderInvoiceHtml } from '@/lib/viewer/render';
import { readJsonWithLimit, rateLimit } from '@/lib/api-guard';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const rateError = rateLimit(request, 'view', 30, 60000);
  if (rateError) return NextResponse.json({ error: rateError }, { status: 429 });
  const parsed = await readJsonWithLimit<{ xml?: string }>(request, 5242880);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const body = parsed.data;

  const xml = (body.xml ?? '').trim();
  if (!xml) return NextResponse.json({ error: 'Keine XML übermittelt' }, { status: 400 });

  try {
    const { html, format } = renderInvoiceHtml(xml);
    return NextResponse.json({ html, format });
  } catch (e) {
    return NextResponse.json(
      { error: `Anzeige fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}` },
      { status: 422 }
    );
  }
}
