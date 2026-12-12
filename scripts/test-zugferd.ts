/* Test: ZUGFeRD-Erzeugung + Roundtrip (eigener Extraktor liest das PDF zurück) */
import { readFileSync, writeFileSync } from 'fs';
import { invoiceSchema } from '../src/lib/model';
import { generateCii } from '../src/lib/generators/cii';
import { renderInvoicePdf } from '../src/lib/pdf/invoice-pdf';
import { embedZugferd } from '../src/lib/pdf/embed';
import { extractInvoiceXmlFromPdf } from '../src/lib/pdf/extract';

async function main() {
  const sampleRaw = JSON.parse(readFileSync('scripts/sample-request-cii.json', 'utf8'));
  const invoice = invoiceSchema.parse(sampleRaw);

  // 1) XML generieren → 2) Rechnungs-PDF drucken → 3) einbetten
  const xml = generateCii(invoice);
  const plain = await renderInvoicePdf(invoice);
  const pdfBytes = await embedZugferd(plain, xml, {
    documentTitle: `Rechnung ${invoice.number}`,
    conformanceLevel: 'EN 16931',
  });
  writeFileSync('_zuggenerd-test.pdf', pdfBytes);
  console.log('PDF erzeugt:', pdfBytes.length, 'bytes,', BigInt(pdfBytes.length) > 0 ? 'OK' : 'LEER');

  // 4) Roundtrip: eigener Extraktor → XML vergleich
  const back = extractInvoiceXmlFromPdf(pdfBytes);
  console.log('Roundtrip attachment:', back.attachmentName);
  const identical = back.xml === xml;
  console.log('XML identisch:', identical);

  // 5) Struktur — strukturiert prüfen (Dicts liegen in Objekt-Streams, Text-grep greift ins Leere)
  const { PDFDocument, PDFName, PDFDict, PDFRawStream } = await import('pdf-lib');
  const reloaded = await PDFDocument.load(pdfBytes);
  console.log('reload ok, pages:', reloaded.getPageCount());
  let afRelationship = false;
  for (const [, obj] of reloaded.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict && obj.get(PDFName.of('Type'))?.toString() === '/Filespec') {
      afRelationship = obj.get(PDFName.of('AFRelationship'))?.toString() === '/Data';
    }
  }
  const metaStream = reloaded.catalog.get(PDFName.of('Metadata'));
  const metaObj = metaStream ? reloaded.context.lookup(metaStream) : undefined;
  const raw = metaObj && 'contents' in metaObj ? (metaObj as { contents: Uint8Array }).contents : new Uint8Array();
  const xmp = Buffer.from(raw).toString('utf8');
  console.log('AFRelationship /Data:', afRelationship);
  console.log('XMP fx:ConformanceLevel:', xmp.includes('<fx:ConformanceLevel>EN 16931</fx:ConformanceLevel>'));
  console.log('pdfaid:part 3:', xmp.includes('<pdfaid:part>3</pdfaid:part>'));
  console.log('Catalog /AF:', !!reloaded.catalog.get(PDFName.of('AF')));
  console.log('Catalog /Lang:', reloaded.catalog.get(PDFName.of('Lang'))?.toString());
  process.exit(identical && afRelationship ? 0 : 1);
}

main().catch((e) => {
  console.error('FAILED:', e?.message || e);
  process.exit(1);
});
