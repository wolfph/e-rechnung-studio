import { validateAgainstSchematron } from '../src/lib/validation/schematron';
import { readFileSync, writeFileSync } from 'fs';
import { generateUbl } from '../src/lib/generators/ubl';
import { invoiceSchema } from '../src/lib/model';
import { renderInvoiceHtml } from '../src/lib/viewer/render';

const { readFileSync: rf } = { readFileSync };

async function main() {
  // UBL ohne Rechnungsnummer (BR-01) und ohne BuyerReference (BR-DE-21)
  const raw = readFileSync('_out_ubl.xml', 'utf8')
    .replace(/<cbc:ID>RE-2024-001<\/cbc:ID>\s*/m, '')
    .replace(/<cbc:BuyerReference>[^<]*<\/cbc:BuyerReference>\s*/m, '');
  const r = await validateAgainstSchematron(raw, 'ubl');
  console.log('schematron valid:', r.valid);
  r.issues.slice(0, 6).forEach((i) => console.log('✗', (i.message || '').slice(0, 120)));

  // Viewer auf fremder (offizieller) Testinstanz
  const instance = readFileSync('../_downloads/visualization/test/instances/maxRechnung_ubl.xml', 'utf8');
  const v = renderInvoiceHtml(instance);
  writeFileSync('_viewer-official.html', v.html);
  console.log('official instance viewer:', v.format, v.html.length, 'bytes');
}
main();
