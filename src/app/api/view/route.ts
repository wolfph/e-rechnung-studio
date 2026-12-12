import { NextResponse } from 'next/server';
import { renderInvoiceHtml } from '@/lib/viewer/render';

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
