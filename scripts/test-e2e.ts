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
    taxNumber: '9143/108/12345',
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
    // Befreite Leistung (Kategorie E): Befreiungsgrund ist Pflicht
    {
      lineId: '3',
      name: 'Befreite Umsätze (§ 4 Nr. 21 UStG)',
      quantity: 1,
      unitCode: 'C62',
      unitPrice: 50,
      vatCategory: 'E',
      vatRate: 0,
      vatExemptionReason: 'Steuerfreie Umsätze gemäß § 4 Nr. 21 UStG',
    },
  ],
};

// Gutschrift (Typ 381) — prüft den CreditNote-XSD-Pfad
const creditNote: Invoice = { ...sample, number: 'GS-2024-001', typeCode: '381' };

// Steuerkategorien AE / K / G / O mit ihren Zusatzpflichten
const catBase: Invoice = {
  ...sample,
  number: 'RE-CAT',
  seller: { ...sample.seller, taxNumber: undefined },
  buyer: { ...sample.buyer, vatId: 'BE0999999999' },
};
const catInvoices: { label: string; inv: Invoice }[] = [
  {
    label: 'Kategorie AE (Reverse Charge)',
    inv: {
      ...catBase,
      deliveryDate: '2024-01-10',
      lines: [
        {
          lineId: '1', name: 'RC-Leistung', quantity: 1, unitCode: 'C62', unitPrice: 100,
          vatCategory: 'AE', vatRate: 0,
          vatExemptionReason: 'Steuerschuldnerschaft des Leistungsempfängers (Reverse-Charge-Verfahren)',
        },
      ],
    },
  },
  {
    label: 'Kategorie K (innergemeinschaftlich)',
    inv: {
      ...catBase,
      deliveryDate: '2024-01-10',
      shipToCountryCode: 'BE',
      shipToZip: '1000',
      shipToCity: 'Brüssel',
      lines: [
        {
          lineId: '1', name: 'IG-Lieferung', quantity: 1, unitCode: 'C62', unitPrice: 100,
          vatCategory: 'K', vatRate: 0, vatExemptionReason: 'Innergemeinschaftliche Lieferung',
        },
      ],
    },
  },
  {
    label: 'Kategorie G (Export)',
    inv: {
      ...catBase,
      deliveryDate: '2024-01-10',
      lines: [
        {
          lineId: '1', name: 'Export', quantity: 1, unitCode: 'C62', unitPrice: 100,
          vatCategory: 'G', vatRate: 0, vatExemptionReason: 'Ausfuhrlieferung in ein Drittland',
        },
      ],
    },
  },
  {
    label: 'Kategorie O (nicht steuerbar, ohne USt-IdNr.)',
    inv: {
      ...catBase,
      seller: { ...catBase.seller, vatId: undefined, companyId: 'HRB 12345' },
      buyer: { ...catBase.buyer, vatId: undefined },
      lines: [
        {
          lineId: '1', name: 'Nicht steuerbarer Umsatz', quantity: 1, unitCode: 'C62', unitPrice: 100,
          vatCategory: 'O', vatRate: 0, vatExemptionReason: 'Nicht steuerbarer Umsatz gemäß § 1 Abs. 5 UStG',
        },
      ],
    },
  },
];

// Dezimalfälle: 4 Nachkommastellen dürfen nicht zu R120-Verstößen führen
const decimals: Invoice = {
  ...sample,
  number: 'RE-2024-002',
  lines: [
    { lineId: '1', name: 'Masse-Ware', quantity: 1000, unitCode: 'KGM', unitPrice: 0.0125, vatCategory: 'S', vatRate: 19 },
    { lineId: '2', name: 'Zeiterfassung', quantity: 1.005, unitCode: 'HUR', unitPrice: 100, vatCategory: 'S', vatRate: 19 },
  ],
};

async function check(label: string, xml: string, format: 'ubl' | 'cii') {
  const xsd = await validateAgainstXsd(xml, format);
  const sch = await validateAgainstSchematron(xml, format);
  const errors = sch.issues.filter((i) => i.severity !== 'warning').length;
  const warnings = sch.issues.length - errors;
  console.log(
    `${label}: XSD ${xsd.valid ? 'OK' : 'FEHLER'} | Schematron ${sch.valid ? 'OK' : 'FEHLER'} (${errors} Fehler, ${warnings} Warnungen)`
  );
  for (const i of xsd.issues.slice(0, 5)) console.log('  XSD:', i.message.slice(0, 160));
  for (const i of sch.issues.filter((x) => x.severity !== 'warning').slice(0, 8))
    console.log('  SCH:', i.message.slice(0, 200));
  return { xsd, sch };
}

async function main() {
  let failed = false;

  const parsed = invoiceSchema.parse(sample);
  const ubl = generateUbl(parsed);
  writeFileSync('_out_ubl.xml', ubl);
  const ublRes = await check('UBL-XRechnung', ubl, 'ubl');
  if (!ublRes.xsd.valid || !ublRes.sch.valid) failed = true;

  const cii = generateCii(parsed);
  writeFileSync('_out_cii.xml', cii);
  const ciiRes = await check('CII-ZUGFeRD', cii, 'cii');
  if (!ciiRes.xsd.valid || !ciiRes.sch.valid) failed = true;

  // Regression: Gutschriften (CreditNote) scheiterten an der falschen XSD
  const cnParsed = invoiceSchema.parse(creditNote);
  const cnUbl = generateUbl(cnParsed);
  const cnRes = await check('UBL-CreditNote (381)', cnUbl, 'ubl');
  if (!cnRes.xsd.valid || !cnRes.sch.valid) failed = true;

  // Steuerkategorien AE/K/G/O inkl. ihrer Zusatzpflichten
  for (const { label, inv } of catInvoices) {
    const p = invoiceSchema.parse(inv);
    for (const [fmt, xml, xfmt] of [
      ['UBL', generateUbl(p), 'ubl'],
      ['CII', generateCii(p), 'cii'],
    ] as const) {
      const res = await check(`${label} (${fmt})`, xml, xfmt);
      if (!res.xsd.valid || !res.sch.valid) failed = true;
    }
  }

  // Regression: 4 Nachkommastellen (Menge/Preis) werden nicht mehr abgeschnitten
  const decParsed = invoiceSchema.parse(decimals);
  const decUbl = generateUbl(decParsed);
  if (!decUbl.includes('>0.0125<')) {
    console.log('Dezimaltest UBL: Preis 0.0125 fehlt im XML!');
    failed = true;
  }
  const decCii = generateCii(decParsed);
  if (!decCii.includes('>0.0125<')) {
    console.log('Dezimaltest CII: Preis 0.0125 fehlt im XML!');
    failed = true;
  }
  const decRes = await check('Dezimalfälle (UBL)', decUbl, 'ubl');
  if (!decRes.xsd.valid || !decRes.sch.valid) failed = true;
  const decResCii = await check('Dezimalfälle (CII)', decCii, 'cii');
  if (!decResCii.xsd.valid || !decResCii.sch.valid) failed = true;

  // Regression: DueDate-Mappings (BT-9)
  if (!cnUbl.includes('<cbc:PaymentDueDate>2024-01-29</cbc:PaymentDueDate>')) {
    console.log('BT-9: Fälligkeitsdatum fehlt in der UBL-Gutschrift (PaymentDueDate)!');
    failed = true;
  }
  if (cnUbl.includes('<cbc:DueDate>')) {
    console.log('BT-9: UBL-CreditNote darf kein DueDate-Element enthalten!');
    failed = true;
  }
  const noTerms = invoiceSchema.parse({ ...sample, paymentTerms: undefined });
  const noTermsCii = generateCii(noTerms);
  if (!noTermsCii.includes('<ram:SpecifiedTradePaymentTerms>')) {
    console.log('BT-9: CII ohne PaymentTerms verliert das Fälligkeitsdatum!');
    failed = true;
  }
  // Regression: CII-Positionsbeschreibung (BT-154) in SpecifiedTradeProduct/Description
  if (!/ram:Name>[^<]+<\/ram:Name>\s*<ram:Description>/.test(cii)) {
    console.log('BT-154: CII-Positionsbeschreibung nicht in SpecifiedTradeProduct/Description!');
    failed = true;
  }

  // Steuernummer (BT-32) muss im XML landen
  if (!ubl.includes('>9143/108/12345<')) {
    console.log('BT-32: Steuernummer fehlt im UBL-XML!');
    failed = true;
  }
  if (!cii.includes('schemeID="FC"')) {
    console.log('BT-32: Steuernummer (FC) fehlt im CII-XML!');
    failed = true;
  }
  // Juristischer Name (BT-27) muss als RegistrationName vorliegen
  if (!ubl.includes('<cbc:RegistrationName>BeispielKraft GmbH</cbc:RegistrationName>')) {
    console.log('BT-27: RegistrationName fehlt im UBL-XML!');
    failed = true;
  }

  // Viewer auf eigener und offizieller Instanz
  const v1 = renderInvoiceHtml(ubl);
  console.log('Viewer(ubl):', v1.format, v1.html.length, 'bytes,', v1.html.includes('<html') ? 'html ok' : 'html BROKEN');
  const v2 = renderInvoiceHtml(cii);
  console.log('Viewer(cii):', v2.format, v2.html.length, 'bytes');

  if (failed) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
