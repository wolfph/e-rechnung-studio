/**
 * Rechnung als PDF drucken („sichtbarer Teil" eines ZUGFeRD-Dokuments).
 *
 * Bewusst ohne Browser/Puppeteer: pdf-lib mit den Standard-Fonts
 * (Helvetica, WinAnsi → ä/ö/ü/ß/€ funktionieren). Das Layout zeigt
 * denselben Zahlenstand wie die XML (computeTotals).
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { computeTotals, lineNetAmount, type Invoice } from '../model';

const TYPE_NAMES: Record<string, string> = {
  '380': 'Rechnung',
  '381': 'Gutschrift',
  '384': 'Rechnungskorrektur',
  '386': 'Vorauszahlungsrechnung',
};

const UNIT_LABELS: Record<string, string> = {
  C62: 'Stk.',
  HUR: 'Std.',
  DAY: 'Tage',
  KGM: 'kg',
  LTR: 'Liter',
  MTR: 'm',
  MON: 'Mon.',
  PCE: 'Stk.',
  TNE: 't',
};

const BLACK = rgb(0.1, 0.12, 0.16);

/** Zeichen, die Helvetica/WinAnsi nicht darstellen kann, ersetzen. */
function sanitize(text: string): string {
  return text
    .replace(/\u2013|\u2014/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[^\x00-\x7F\u00A0-\u00FF\u20AC\u2022]/g, '?');
}

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}

function formatAmount(n: number, currency: string): string {
  const formatted = new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
  return `${formatted} ${currency}`;
}

export async function renderInvoicePdf(invoice: Invoice): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
const GREY = rgb(0.45, 0.5, 0.56);
const LIGHT = rgb(0.92, 0.94, 0.97);
  doc.setProducer('E-Rechnung-Studio');
  doc.setCreator('E-Rechnung-Studio');

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const A4 = { width: 595.28, height: 841.89 } as const;
  const margin = 56;
  let page = doc.addPage([A4.width, A4.height]);
  let y = A4.height - margin;

  const totals = computeTotals(invoice);
  const curr = invoice.currency;
  const type = TYPE_NAMES[invoice.typeCode] ?? 'Rechnung';

  const w = (text: string, f: PDFFont, s: number) => f.widthOfTextAtSize(sanitize(text), s);

  function newPage() {
    page = doc.addPage([A4.width, A4.height]);
  }

  function ensureSpace(needed: number) {
    if (y - needed < margin + 60) {
      newPage();
      page = doc.getPage(doc.getPageCount() - 1);
      y = A4.height - margin;
    }
  }

  /* ---------- Kopfbereich: Verkäufer links, Käufer rechts ---------- */

  const s = invoice.seller;
  const b = invoice.buyer;

  page.drawText(sanitize(s.name), { x: margin, y, size: 14, font: bold, color: BLACK });
  y -= 17;
  if (s.tradeName && s.tradeName !== s.name) {
    page.drawText(sanitize(`„${s.tradeName}“`), { x: margin, y, size: 9.5, font, color: GREY });
    y -= 13;
  }
  for (const line of [s.street, `${s.zip} ${s.city}`, s.countryCode.toUpperCase()]) {
    page.drawText(sanitize(line), { x: margin, y, size: 9.5, font, color: GREY });
    y -= 13;
  }
  const sellerMeta = [
    s.vatId ? `USt-IdNr.: ${s.vatId}` : s.taxNumber ? `Steuernummer: ${s.taxNumber}` : '',
    s.companyId ? `Reg.-Nr.: ${s.companyId}` : '',
    s.email ?? '',
    s.telephone ?? '',
  ].filter(Boolean);
  for (const line of sellerMeta as string[]) {
    page.drawText(sanitize(line), { x: margin, y, size: 9.5, font, color: GREY });
    y -= 13;
  }

  const buyerX = A4.width - margin - 200;
  let by = A4.height - margin;
  page.drawText(sanitize(b.name), { x: buyerX, y: by, size: 11, font: bold, color: BLACK });
  by -= 15;
  for (const line of [b.street, `${b.zip} ${b.city}`, b.countryCode.toUpperCase()]) {
    page.drawText(sanitize(line), { x: buyerX, y: by, size: 9.5, font, color: BLACK });
    by -= 13;
  }
  if (b.vatId) {
    page.drawText(sanitize(`USt-IdNr.: ${b.vatId}`), { x: buyerX, y: by, size: 9.5, font, color: BLACK });
    by -= 13;
  }

  y = Math.min(y, by) - 26;

  /* ---------- Titel ---------- */

  page.drawText(sanitize(`${type} ${invoice.number}`), { x: margin, y, size: 18, font: bold, color: BLACK });
  y -= 22;

  /* ---------- Metadaten ---------- */

  const metaLines: [string, string][] = [
    ['Rechnungsdatum', formatDate(invoice.issueDate)],
    ['Leitweg-ID', invoice.buyerReference],
    ...(invoice.deliveryDate ? [['Lieferdatum', formatDate(invoice.deliveryDate)] as [string, string]] : []),
    ...(invoice.shipToCity || invoice.shipToZip
      ? [
          [
            'Lieferadresse',
            [invoice.shipToZip, invoice.shipToCity, invoice.shipToCountryCode]
              .filter(Boolean)
              .join(' '),
          ] as [string, string],
        ]
      : []),
    ...(invoice.orderReference ? [['Bestellreferenz', invoice.orderReference] as [string, string]] : []),
    ...(invoice.note ? [['Hinweis', invoice.note] as [string, string]] : []),
  ];
  for (const [label, value] of metaLines) {
    page.drawText(sanitize(label + ':'), { x: margin, y, size: 9.5, font: bold, color: GREY });
    page.drawText(sanitize(value), { x: margin + 95, y, size: 9.5, font, color: BLACK });
    y -= 14;
  }

  /* ---------- Positionstabelle ---------- */

  y -= 14;
  const colPos = margin;
  const colName = margin + 30;
  const colQty = 350;
  const colUnit = 425;
  const colPrice = 470;
  const colTotal = A4.width - margin; // rechtsbündig

  page.drawRectangle({ x: margin, y: y - 5, width: A4.width - 2 * margin, height: 18, color: LIGHT });
  page.drawText('Pos', { x: colPos, y, size: 9, font: bold, color: BLACK });
  page.drawText('Bezeichnung', { x: colName, y, size: 9, font: bold, color: BLACK });
  page.drawText('Menge', { x: colQty, y, size: 9, font: bold, color: BLACK });
  page.drawText('Einheit', { x: colUnit, y, size: 9, font: bold, color: BLACK });
  page.drawText('Einzelpreis', { x: colPrice - w('Einzelpreis', bold, 9), y, size: 9, font: bold, color: BLACK });
  page.drawText('Gesamt', { x: colTotal - w('Gesamt', bold, 9), y, size: 9, font: bold, color: BLACK });
  y -= 22;

  invoice.lines.forEach((line, i) => {
    const num = (n: number, d = 2) =>
      new Intl.NumberFormat('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);

    const descLines = line.description ? wrapText(line.description, font, 8, A4.width - margin - colName - 190) : [];
    const adjLines: Array<{ text: string; sign: '+' | '-' }> = [];
    if (line.allowance?.amount) {
      adjLines.push({ text: `Nachlass${line.allowance.reason ? ` (${line.allowance.reason})` : ''}: -${num(line.allowance.amount)} ${curr}`, sign: '-' });
    }
    if (line.charge?.amount) {
      adjLines.push({ text: `Zuschlag${line.charge.reason ? ` (${line.charge.reason})` : ''}: +${num(line.charge.amount)} ${curr}`, sign: '+' });
    }
    const rowHeight = 14 + descLines.length * 11 + adjLines.length * 11 + 8;
    ensureSpace(rowHeight + 20);

    const net = lineNetAmount(line);
    page.drawText(String(line.lineId || i + 1), { x: colPos, y, size: 9.5, font, color: BLACK });
    page.drawText(sanitize(line.name), { x: colName, y, size: 9.5, font, color: BLACK });
    page.drawText(sanitize(num(line.quantity)), { x: colQty, y, size: 9.5, font, color: BLACK });
    page.drawText(UNIT_LABELS[line.unitCode] ?? line.unitCode, { x: colUnit, y, size: 9.5, font, color: BLACK });
    page.drawText(num(line.unitPrice), { x: colPrice - w(num(line.unitPrice), font, 9.5), y, size: 9.5, font, color: BLACK });
    page.drawText(num(net), { x: colTotal - w(num(net), font, 9.5), y, size: 9.5, font, color: BLACK });
    y -= 13;

    let dy = y;
    for (const dl of descLines) {
      page.drawText(sanitize(dl), { x: colName, y: dy, size: 8, font, color: GREY });
      dy -= 11;
    }
    for (const adj of adjLines) {
      page.drawText(sanitize(adj.text), { x: colName, y: dy, size: 8, font, color: adj.sign === '-' ? GREY : BLACK });
      dy -= 11;
    }
    const extra = descLines.length + adjLines.length;
    if (extra) y -= extra * 11 + 2;
    y -= 8;

    page.drawLine({
      start: { x: margin, y: y + 4 },
      end: { x: A4.width - margin, y: y + 4 },
      thickness: 0.4,
      color: LIGHT,
    });
    y -= 6;
  });

  /* ---------- Summen ---------- */

  y -= 8;
  ensureSpace(60 + totals.taxBreakdown.length * 14);
  const sumLabelX = 390;
  const sumValueX = colTotal;

  function sumRow(label: string, value: string, isBold = false, grey = false) {
    const f = isBold ? bold : font;
    const size = isBold ? 11 : 9.5;
    page.drawText(sanitize(label), { x: sumLabelX, y, size, font: f, color: grey ? GREY : BLACK });
    page.drawText(sanitize(value), { x: sumValueX - w(value, f, size), y, size, font: f, color: grey ? GREY : BLACK });
    y -= isBold ? 17 : 14;
  }

  sumRow('Nettobetrag', formatAmount(totals.taxExclusiveAmount, curr));
  for (const t of totals.taxBreakdown) {
    const rate = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(t.rate);
    if (t.exemptionReason || t.exemptionReasonCode) {
      // Steuerfrei/–beaufschlagt: Grund statt Prozent ausweisen (BT-120/BT-121)
      const reason = [t.exemptionReason, t.exemptionReasonCode].filter(Boolean).join(' · ');
      sumRow(`Steuerschlüssel ${t.category}`, formatAmount(t.taxAmount, curr), false, true);
      for (const rl of wrapText(`Befreiungsgrund: ${reason}`, font, 8, A4.width - margin - sumLabelX - 10)) {
        page.drawText(sanitize(rl), { x: sumLabelX, y, size: 8, font, color: GREY });
        y -= 11;
      }
    } else {
      sumRow(`zzgl. ${rate} % USt (${t.category})`, formatAmount(t.taxAmount, curr), false, true);
    }
  }
  y -= 4;
  page.drawLine({ start: { x: sumLabelX - 10, y: y + 6 }, end: { x: colTotal, y: y + 6 }, thickness: 0.7, color: BLACK });
  sumRow('Gesamtbetrag', formatAmount(totals.payableAmount, curr), true);

  /* ---------- Zahlungsinformationen ---------- */

  y -= 12;
  ensureSpace(60);
  const payLines: string[] = [];
  if (invoice.iban) payLines.push(`Zahlungsziel: IBAN ${invoice.iban}`);
  if (invoice.paymentTerms) payLines.push(invoice.paymentTerms);
  if (invoice.dueDate) payLines.push(`Fällig am ${formatDate(invoice.dueDate)}`);
  for (const line of payLines) {
    page.drawText(sanitize(line), { x: margin, y, size: 9.5, font, color: BLACK });
    y -= 14;
  }

  /* ---------- Fußzeile ---------- */

  const pages = doc.getPages();
  for (const [i, p] of pages.entries()) {
    p.drawText(
      sanitize('Rechnungsdaten als ZUGFeRD-2.x-XML-Beilage (factur-x.xml) eingebettet'),
      { x: margin, y: 36, size: 8, font, color: GREY },
    );
    p.drawText(`Seite ${i + 1} von ${pages.length}`, {
      x: A4.width - margin - w(`Seite ${i + 1} von ${pages.length}`, font, 8),
      y: 36,
      size: 8,
      font,
      color: GREY,
    });
  }

  return doc.save();
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = sanitize(text).split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}
