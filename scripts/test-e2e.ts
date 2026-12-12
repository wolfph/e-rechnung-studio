import { invoiceSchema, type Invoice } from '../src/lib/model';
import { generateUbl } from '../src/lib/generators/ubl';
import { generateCii } from '../src/lib/generators/cii';
import { validateAgainstXsd } from '../src/lib/validation/xsd';
import { validateAgainstSchematron } from '../src/lib/validation/schematron';
import { renderInvoiceHtml } from '../src/lib/viewer/render';
import { writeFileSync } from 'fs';

const sample: Invoice = {
  number: 'RE-2024-001',
  issueDate: '2024-01-15',
  typeCode: '380',
  currency: 'EUR',
  buyerReference: '04011000-12345-67',
  orderReference: 'BEST-42',
  note: 'Vielen Dank für Ihren Auftrag.',
  paymentTerms: 'Zahlbar innerhalb von 14 Tagen.',
  dueDate: '2024-01-29',
  iban: 'DE02120300000000202051',
  deliveryDate: '2024-01-10',
  format: 'ubl-xrechnung',
  seller: {
    name: 'BeispielKraft GmbH',
    street: 'Musterstraße 12',
    zip: '80331',
    city: 'München',
    countryCode: 'DE',
    vatId: 'DE123456789',
    electronicAddress: 'buchhaltung@beispielkraft.de',
    telephone: '+49 89 123456',
    email: 'buchhaltung@beispielkraft.de',
  },
  buyer: {
    name: 'Musterkunde AG',
    street: 'Kundenweg 3',
    zip: '10115',
    city: 'Berlin',
    countryCode: 'DE',
    vatId: 'DE987654321',
    electronicAddress: 'rechnungen@musterkunde.de',
    telephone: '+49 30 987654',
    email: 'kontakt@musterkunde.de',
  },
  lines: [
    { lineId: '1', name: 'Beratung Softwarearchitektur', description: 'Sprint 12', quantity: 8, unitCode: 'HUR', unitPrice: 120, vatCategory: 'S', vatRate: 19 },
    { lineId: '2', name: 'Hosting Español-Paket', quantity: 3, unitCode: 'MON', unitPrice: 49.9, vatCategory: 'S', vatRate: 7 },
  ],
  ...({} as Record<string, never>),
};

async function check(label: string, xml: string, format: 'ubl' | 'cii') {
  const xsd = await validateAgainstXsd(xml, format);
  const sch = await validateAgainstSchematron(xml, format);
  console.log(`${label}: XSD ${xsd.valid ? 'OK' : 'FEHLER'} | Schematron ${sch.valid ? 'OK' : 'FEHLER'} (${sch.issues.length})`);
  for (const i of xsd.issues.slice(0, 5)) console.log('  XSD:', i.message.slice(0, 160));
  for (const i of sch.issues.slice(0, 8)) console.log('  SCH:', i.message.slice(0, 200));
  return { xsd, sch };
}

async function main() {
  const parsed = invoiceSchema.parse(sample);

  const ubl = generateUbl(parsed);
  writeFileSync('_out_ubl.xml', ubl);
  const ublRes = await check('UBL-XRechnung', ubl, 'ubl');

  const cii = generateCii(parsed);
  writeFileSync('_out_cii.xml', cii);
  const ciiRes = await check('CII-ZUGFeRD', cii, 'cii');

  // Viewer auf eigener und offizieller Instanz
  const v1 = renderInvoiceHtml(ubl);
  console.log('Viewer(ubl):', v1.format, v1.html.length, 'bytes,', v1.html.includes('<html') ? 'html ok' : 'html BROKEN');
  const v2 = renderInvoiceHtml(cii);
  console.log('Viewer(cii):', v2.format, v2.html.length, 'bytes');

  if (!ublRes.xsd.valid || !ciiRes.xsd.valid || !ublRes.sch.valid || !ciiRes.sch.valid) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
