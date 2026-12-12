/* Test: extract.ts gegen echte PDFs (positiv + Fehlerfall) */
import { readFileSync } from 'fs';
import {
  extractInvoiceXmlFromPdf,
  PdfExtractError,
} from '../src/lib/pdf/extract';

async function main() {
  for (const file of process.argv.slice(2)) {
    const buf = readFileSync(file);
    console.log('===', file, buf.length, 'bytes');
    try {
      const r = extractInvoiceXmlFromPdf(new Uint8Array(buf));
      console.log('OK  attachment:', r.attachmentName);
      console.log('    attachments:', r.attachments.map((a) => `${a.name} (${a.size}b${a.looksLikeXml ? ', XML' : ''})`).join('; '));
      console.log('    xml head:', r.xml.slice(0, 160).replace(/\n/g, ' '));
      console.log('    root:', r.xml.match(/<(?:[\w.-]+:)?(?:CrossIndustryInvoice|Invoice|CreditNote)\b/i)?.[0]);
    } catch (e) {
      if (e instanceof PdfExtractError) {
        console.log('EXPECTED ERROR', e.code, '-', e.message);
      } else {
        throw e;
      }
    }
  }
  process.exit(0);
}

main().catch((e) => {
  console.error('FAILED:', e?.message || e);
  process.exit(1);
});
