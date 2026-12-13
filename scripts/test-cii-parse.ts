/* Test: CII generieren → zurückparsen → Felder vergleichen */
import { readFileSync } from 'fs';
import { invoiceSchema, computeTotals } from '../src/lib/model';
import { generateCii } from '../src/lib/generators/cii';
import { parseCiiInvoice } from '../src/lib/parse/cii-parse';

async function main() {
  const invoice = invoiceSchema.parse(JSON.parse(readFileSync('scripts/sample-request-cii.json', 'utf8')));
  const xml = generateCii(invoice);
  const back = parseCiiInvoice(xml);

  const checks: Array<[string, unknown, unknown]> = [
    ['number', back.number, invoice.number],
    ['issueDate', back.issueDate, invoice.issueDate],
    ['typeCode', back.typeCode, invoice.typeCode],
    ['currency', back.currency, invoice.currency],
    ['buyerReference', back.buyerReference, invoice.buyerReference],
    ['orderReference', back.orderReference, invoice.orderReference],
    ['deliveryDate', back.deliveryDate, invoice.deliveryDate],
    ['dueDate', back.dueDate, invoice.dueDate],
    ['iban', back.iban, invoice.iban],
    ['seller.name', back.seller.name, invoice.seller.name],
    ['seller.vatId', back.seller.vatId, invoice.seller.vatId],
    ['buyer.name', back.buyer.name, invoice.buyer.name],
    ['lines.length', back.lines.length, invoice.lines.length],
    ['line[0].name', back.lines[0].name, invoice.lines[0].name],
    ['line[0].description', back.lines[0].description, invoice.lines[0].description],
    ['line[0].quantity', back.lines[0].quantity, invoice.lines[0].quantity],
    ['line[0].unitPrice', back.lines[0].unitPrice, invoice.lines[0].unitPrice],
    ['line[0].vatRate', back.lines[0].vatRate, invoice.lines[0].vatRate],
    ['line[0].allowance.amount', back.lines[0].allowance?.amount, invoice.lines[0].allowance?.amount],
    ['line[0].allowance.reason', back.lines[0].allowance?.reason, invoice.lines[0].allowance?.reason],
    ['line[1].charge.amount', back.lines[1].charge?.amount, invoice.lines[1].charge?.amount],
    ['line[1].charge.reason', back.lines[1].charge?.reason, invoice.lines[1].charge?.reason],
  ];

  let failed = 0;
  for (const [name, got, want] of checks) {
    const ok = String(got) === String(want);
    if (!ok) failed++;
    console.log(`${ok ? 'OK ' : 'FAIL'} ${name}: ${JSON.stringify(got)}${ok ? '' : ` ≠ ${JSON.stringify(want)}`}`);
  }

  // Summen müssen übereinstimmen
  const tOriginal = computeTotals(invoice);
  const tBack = computeTotals(back);
  const totalsOk =
    tOriginal.lineExtensionAmount === tBack.lineExtensionAmount &&
    tOriginal.taxTotal === tBack.taxTotal &&
    tOriginal.payableAmount === tBack.payableAmount;
  console.log(`${totalsOk ? 'OK ' : 'FAIL'} totals: ${tBack.payableAmount} (original ${tOriginal.payableAmount})`);
  if (!totalsOk) failed++;

  console.log(failed === 0 ? '\nALL OK' : `\n${failed} FAILURES`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('FAILED:', e?.message || e);
  process.exit(1);
});
