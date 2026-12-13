import { NextResponse } from 'next/server';
import { renderInvoiceHtml } from '@/lib/viewer/render';
import { bodySizeLimit, rateLimit } from '@/lib/api-guard';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const sizeError = bodySizeLimit(request, 5242880);
  if (sizeError) return NextResponse.json({ error: sizeError }, { status: 413 });
  const rateError = rateLimit(request, 'view', 30, 60000);
  if (rateError) return NextResponse.json({ error: rateError }, { status: 429 });
  let body: { xml?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Ungültiges JSON' }, { status: 400 });
  }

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
