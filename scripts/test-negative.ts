import { validateAgainstSchematron } from '../src/lib/validation/schematron';
import { readFileSync, writeFileSync } from 'fs';
import { renderInvoiceHtml } from '../src/lib/viewer/render';

/**
 * Negative Tests: manipulierte oder unvollständige Rechnungen MÜSSEN
 * durch die (zweistufige) Schematron-Prüfung fallen. Speziell wird
 * geprüft, dass die EN-16931-Kernregeln (Stufe 1) tatsächlich ziehen.
 */
async function expectInvalid(label: string, xml: string, mustContain: string[]) {
  const r = await validateAgainstSchematron(xml, 'ubl');
  const messages = r.issues.map((i) => i.message).join(' | ');
  const missing = mustContain.filter((id) => !messages.includes(id));
  const ok = !r.valid && missing.length === 0;
  console.log(
    `${ok ? '✓' : '✗ FEHLER'} ${label}: valid=${r.valid}, ${r.issues.length} Verstöße` +
      (missing.length ? ` — erwartet aber fehlend: ${missing.join(', ')}` : '')
  );
  if (!ok) {
    console.log('  Gefundene IDs:', [...new Set(r.issues.map((i) => i.message.match(/^\[?([A-Z]+-?[A-Z]*-?\d+)/)?.[1] ?? '?'))].join(', '));
  }
  return ok;
}

async function main() {
  let ok = true;
  const base = readFileSync('_out_ubl.xml', 'utf8');

  // 1. Summe manipuliert: TaxInclusiveAmount ≠ Summe (BR-CO-16)
  ok = (await expectInvalid(
    'TaxInclusiveAmount auf 999999.00 geändert',
    base.replace(
      /(<cbc:TaxInclusiveAmount currencyID="EUR">)([\d.]+)/,
      (_m, p1) => p1 + '999999.00'
    ),
    ['BR-CO-16']
  )) && ok;

  // 2. Steuerbetrag manipuliert: TaxTotal ≠ Σ TaxSubtotal (BR-CO-14)
  ok = (await expectInvalid(
    'Steuerbetrag (TaxTotal) um 0.01 erhöht',
    base.replace(
      /(<cbc:TaxAmount currencyID="EUR">)([\d.]+)/,
      (_m, p1, num) => p1 + (parseFloat(num) + 0.01).toFixed(2)
    ),
    ['BR-CO-14']
  )) && ok;

  // 3. Kategorie E ohne Befreiungsgrund (BR-E-10)
  ok = (await expectInvalid(
    'Kategorie E ohne Befreiungsgrund',
    base.replace(/<cbc:TaxExemptionReason>[^<]*<\/cbc:TaxExemptionReason>\s*/g, ''),
    ['BR-E-10']
  )) && ok;

  // 4. Fehlender juristischer Name (BR-06)
  ok = (await expectInvalid(
    'RegistrationName entfernt',
    base.replace(/<cac:PartyLegalEntity>\s*<cbc:RegistrationName>[^<]*<\/cbc:RegistrationName>\s*<\/cac:PartyLegalEntity>\s*/g, ''),
    ['BR-06']
  )) && ok;

  // 5. Fehlende Rechnungsnummer (BR-02) und Leitweg-ID (BR-DE-15)
  ok = (await expectInvalid(
    'Rechnungsnummer + BuyerReference entfernt',
    base
      .replace(/<cbc:ID>RE-2024-001<\/cbc:ID>\s*/m, '')
      .replace(/<cbc:BuyerReference>[^<]*<\/cbc:BuyerReference>\s*/m, ''),
    ['BR-02', 'BR-DE-15']
  )) && ok;

  // 6. Warnungen machen nicht ungültig: fehlendes Lieferdatum ist nur „soll" (BR-DE-TMP)
  //    → eine Rechnung ohne deliveryDate bleibt valid=true, sofern sie ohne Warnung… :
  const noDelivery = readFileSync('_out_ubl.xml', 'utf8').replace(
    /<cac:Delivery>\s*<cbc:ActualDeliveryDate>[^<]*<\/cbc:ActualDeliveryDate>\s*<\/cac:Delivery>\s*/,
    ''
  );
  const warnRes = await validateAgainstSchematron(noDelivery, 'ubl');
  const hasWarnings = warnRes.issues.some((i) => i.severity === 'warning');
  const warnOk = warnRes.valid && hasWarnings;
  console.log(
    `${warnOk ? '✓' : '✗ FEHLER'} Ohne Lieferdatum: valid=${warnRes.valid} (erwartet: true), Warnungen=${warnRes.issues.length - warnRes.issues.filter((i) => i.severity !== 'warning').length}`
  );
  ok = ok && warnOk;

  // Viewer auf fremder (offizieller) Testinstanz — die Instanz liegt nicht im
  // Repo (Lizenz des xrechnung-visualization-Testbestands); Fall überspringen,
  // wenn sie auf dieser Maschine nicht vorhanden ist.
  const instancePath = '../_downloads/visualization/test/instances/maxRechnung_ubl.xml';
  try {
    const instance = readFileSync(instancePath, 'utf8');
    const v = renderInvoiceHtml(instance);
    writeFileSync('_viewer-official.html', v.html);
    console.log('official instance viewer:', v.format, v.html.length, 'bytes');
  } catch {
    console.log(`SKIP official instance viewer (${instancePath} nicht gefunden)`);
  }

  if (!ok) process.exit(1);
}
main();
