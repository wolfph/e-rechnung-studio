/**
 * CII-XML (CrossIndustryInvoice, ZUGFeRD 2.x / Factur-X / XRechnung-CII)
 * zurück in das interne Rechnungsmodell parsen — damit aus einer
 * beliebigen hochgeladenen CII-Rechnung ein Rechnungs-PDF gedruckt und
 * die Original-XML als ZUGFeRD-Beilage eingebettet werden kann.
 *
 * Die XML selbst wird beim PDF-Export unverändert eingebettet; das Modell
 * dient ausschließlich dem sichtbaren Rechnungsdruck.
 */

import { XMLParser } from 'fast-xml-parser';
import { round2 } from '../model';
import type { Invoice, LineItem, Party } from '../model';

export class CiiParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CiiParseError';
  }
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true, // rsm:, ram:, udt:, qdt: ablegen
  trimValues: true,
});

type Any = Record<string, unknown>;

/** Elemente sicher als Array liefern (CII wiederholt Elemente oft). */
function asArray(value: unknown): Any[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? (value as Any[]) : [value as Any];
}

function str(obj: Any | undefined | null, ...path: string[]): string {
  let cur: unknown = obj;
  for (const key of path) {
    if (cur === undefined || cur === null || typeof cur !== 'object') return '';
    cur = (cur as Any)[key];
  }
  // Elemente mit Attributen (z. B. <BilledQuantity unitCode="HUR">8.00</…>)
  // werden von fast-xml-parser als { '@_…': …, '#text': '8.00' } geparst
  if (cur !== null && typeof cur === 'object') {
    const text = (cur as Any)['#text'];
    if (text !== undefined && text !== null && typeof text !== 'object') return String(text).trim();
    return '';
  }
  if (cur === undefined || cur === null) return '';
  return String(cur).trim();
}

function num(obj: Any | undefined | null, ...path: string[]): number {
  const s = str(obj, ...path).replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/** udt:DateTimeString format="102" → YYYYMMDD → ISO. */
function parseDateTime102(value: string): string {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return value.slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Parteien                                                            */
/* ------------------------------------------------------------------ */

function parseParty(tradeParty: Any | undefined): Party {
  const address = tradeParty?.['PostalTradeAddress'] as Any | undefined;
  const taxRegistrations = asArray(tradeParty?.['SpecifiedTaxRegistration']);
  const vatReg = taxRegistrations.find((t) => str(t, 'ID', '@_schemeID') === 'VA');
  const fcReg = taxRegistrations.find((t) => str(t, 'ID', '@_schemeID') === 'FC');
  const contacts = asArray(tradeParty?.['DefinedTradeContact']);
  const contact = contacts[0];
  const legalOrg = tradeParty?.['SpecifiedLegalOrganization'] as Any | undefined;
  return {
    name: str(tradeParty, 'Name') || 'Unbekannt',
    tradeName: str(legalOrg, 'TradingBusinessName') || undefined,
    companyId: str(legalOrg, 'ID') || undefined,
    street: str(address, 'LineOne') || '-',
    zip: str(address, 'PostcodeCode') || '-',
    city: str(address, 'CityName') || '-',
    countryCode: str(address, 'CountryID') || 'DE',
    vatId: str(vatReg, 'ID') || undefined,
    taxNumber: str(fcReg, 'ID') || undefined,
    electronicAddress: str(tradeParty, 'URIUniversalCommunication', 'URIID') || undefined,
    telephone: str(contact, 'TelephoneUniversalCommunication', 'CompleteNumber') || undefined,
    email: str(contact, 'EmailURIUniversalCommunication', 'URIID') || undefined,
  };
}

/* ------------------------------------------------------------------ */
/* Positionen                                                          */
/* ------------------------------------------------------------------ */

function parseLineItem(line: Any): LineItem {
  const product = line['SpecifiedTradeProduct'] as Any | undefined;
  const agreement = line['SpecifiedLineTradeAgreement'] as Any | undefined;
  const delivery = line['SpecifiedLineTradeDelivery'] as Any | undefined;
  const settlement = line['SpecifiedLineTradeSettlement'] as Any | undefined;
  const tax = settlement?.['ApplicableTradeTax'] as Any | undefined;

  // BG-20/BG-21: mehrere Nachlässe/Zuschläge zu je einem Betrag sammeln
  let allowanceAmount = 0;
  let allowanceReason: string | undefined;
  let allowanceReasonCode: string | undefined;
  let chargeAmount = 0;
  let chargeReason: string | undefined;
  let chargeReasonCode: string | undefined;
  for (const ac of asArray(settlement?.['SpecifiedTradeAllowanceCharge'])) {
    const isCharge = str(ac, 'ChargeIndicator', 'Indicator').toLowerCase() === 'true';
    const amount = num(ac, 'ActualAmount');
    const reason = str(ac, 'Reason') || undefined;
    const reasonCode = str(ac, 'ReasonCode') || undefined;
    if (isCharge) {
      chargeAmount += amount;
      chargeReason = chargeReason ?? reason;
      chargeReasonCode = chargeReasonCode ?? reasonCode;
    } else {
      allowanceAmount += amount;
      allowanceReason = allowanceReason ?? reason;
      allowanceReasonCode = allowanceReasonCode ?? reasonCode;
    }
  }

  // Nettopreis; falls nur Brutto-Einzelpreis (GrossPrice) ohne Netto vorhanden,
  // den Bruttopreis nehmen (Anzeige-Nähe schlägt Exaktheit beim Druck)
  const netPrice = num(agreement, 'NetPriceProductTradePrice', 'ChargeAmount');
  const grossPrice = num(agreement, 'GrossPriceProductTradePrice', 'ChargeAmount');
  const unitPrice = netPrice || grossPrice;

  return {
    lineId: str(line, 'AssociatedDocumentLineDocument', 'LineID'),
    name: str(product, 'Name') || 'Position',
    // BT-154: SpecifiedTradeProduct/Description; als Fallback die alte
    // IncludedNote-Schreibweise (Positionsnotiz) älterer Dateien lesen
    description:
      str(product, 'Description') ||
      asArray((line['AssociatedDocumentLineDocument'] as Any | undefined)?.['IncludedNote'])
        .map((n) => (typeof n === 'object' && n !== null ? str(n as Any, 'Content') : String(n)))
        .filter(Boolean)[0] ||
      undefined,
    quantity: num(delivery, 'BilledQuantity'),
    unitCode: (str(delivery, 'BilledQuantity', '@_unitCode') || 'C62') as LineItem['unitCode'],
    unitPrice,
    allowance:
      allowanceAmount > 0
        ? { amount: round2(allowanceAmount), reason: allowanceReason, reasonCode: allowanceReasonCode }
        : undefined,
    charge:
      chargeAmount > 0
        ? { amount: round2(chargeAmount), reason: chargeReason, reasonCode: chargeReasonCode }
        : undefined,
    vatCategory: (str(tax, 'CategoryCode') || 'S') as LineItem['vatCategory'],
    vatRate: num(tax, 'RateApplicablePercent'),
    vatExemptionReason: str(tax, 'ExemptionReason') || undefined,
    vatExemptionReasonCode: str(tax, 'ExemptionReasonCode') || undefined,
  };
}

/* ------------------------------------------------------------------ */
/* Hauptfunktion                                                       */
/* ------------------------------------------------------------------ */

/** Prüft, ob es sich um eine CII CrossIndustryInvoice handelt. */
export function isCiiXml(xml: string): boolean {
  return /<\s*(?:[\w.-]+:)?CrossIndustryInvoice[\s>]/.test(xml);
}

/**
 * CII-XML → Rechnungsmodell. Wirft CiiParseError bei fehlendem
 * Wurzelelement oder nicht parsebarem XML.
 */
export function parseCiiInvoice(xml: string): Invoice {
  if (!isCiiXml(xml)) {
    throw new CiiParseError(
      'Keine CII CrossIndustryInvoice — erwartet wird ZUGFeRD 2.x / Factur-X / XRechnung als CII.'
    );
  }

  let doc: Any;
  try {
    doc = parser.parse(xml) as Any;
  } catch (e) {
    throw new CiiParseError(`XML konnte nicht geparst werden: ${e instanceof Error ? e.message : String(e)}`);
  }

  const root = (doc['CrossIndustryInvoice'] ?? doc) as Any;
  const exchanged = root['ExchangedDocument'] as Any | undefined;
  const transaction = root['SupplyChainTradeTransaction'] as Any | undefined;
  const header = transaction?.['ApplicableHeaderTradeAgreement'] as Any | undefined;
  const deliveryHeader = transaction?.['ApplicableHeaderTradeDelivery'] as Any | undefined;
  const settlement = transaction?.['ApplicableHeaderTradeSettlement'] as Any | undefined;

  const number = str(exchanged, 'ID');
  if (!number) {
    throw new CiiParseError('Rechnungsnummer (ram:ID im ExchangedDocument) nicht gefunden.');
  }

  const issueDateTime = str(exchanged, 'IssueDateTime', 'DateTimeString');
  const dueDateDT = asArray(settlement?.['SpecifiedTradePaymentTerms'])
    .map((t) => str(t, 'DueDateDateTime', 'DateTimeString'))
    .find(Boolean);
  const deliveryDT = str(deliveryHeader, 'ActualDeliverySupplyChainEvent', 'OccurrenceDateTime', 'DateTimeString');

  const lines = asArray(transaction?.['IncludedSupplyChainTradeLineItem']).map(parseLineItem);
  if (lines.length === 0) {
    throw new CiiParseError('Keine Rechnungspositionen (IncludedSupplyChainTradeLineItem) gefunden.');
  }

  const paymentTerms = asArray(settlement?.['SpecifiedTradePaymentTerms'])[0];
  const iban = asArray(settlement?.['SpecifiedTradeSettlementPaymentMeans'])
    .map((pm) => str(pm, 'PayeePartyCreditorFinancialAccount', 'IBANID'))
    .find(Boolean);

  return {
    number,
    issueDate: issueDateTime ? parseDateTime102(issueDateTime) : new Date().toISOString().slice(0, 10),
    typeCode: (str(exchanged, 'TypeCode') || '380') as Invoice['typeCode'],
    currency: str(settlement, 'InvoiceCurrencyCode') || 'EUR',
    // Leitweg-ID ist in ZUGFeRD optional — im Modell nur für den PDF-Aufdruck genutzt
    buyerReference: str(header, 'BuyerReference'),
    orderReference: str(header, 'BuyerOrderReferencedDocument', 'IssuerAssignedID') || undefined,
    note: asArray(exchanged?.['IncludedNote'])
      .map((n) => (typeof n === 'object' && n !== null ? str(n as Any, 'Content') : String(n)))
      .filter(Boolean)
      .join(' | ') || undefined,
    paymentTerms: str(paymentTerms, 'Description') || undefined,
    dueDate: dueDateDT ? parseDateTime102(dueDateDT) : undefined,
    deliveryDate: deliveryDT ? parseDateTime102(deliveryDT) : undefined,
    iban: iban || '',
    // Lieferadresse (BG-13) aus ShipToTradeParty, falls vorhanden
    shipToCountryCode:
      str(deliveryHeader, 'ShipToTradeParty', 'PostalTradeAddress', 'CountryID') || undefined,
    shipToZip:
      str(deliveryHeader, 'ShipToTradeParty', 'PostalTradeAddress', 'PostcodeCode') || undefined,
    shipToCity:
      str(deliveryHeader, 'ShipToTradeParty', 'PostalTradeAddress', 'CityName') || undefined,
    format: 'cii-zugferd',
    seller: parseParty(header?.['SellerTradeParty'] as Any | undefined),
    buyer: parseParty(header?.['BuyerTradeParty'] as Any | undefined),
    lines,
  };
}

/**
 * Rechnungsnummer aus beliebigem XML heuristisch ziehen (für Dateinamen).
 * CII: ExchangedDocument/ram:ID · UBL: cbc:ID unter Document-level.
 */
export function guessInvoiceNumber(xml: string): string {
  // CII: erster <ram:ID> nach <rsm:ExchangedDocument>
  const cii = xml.match(/ExchangedDocument[\s\S]{0,200}?<(?:[\w.-]+:)?ID>([^<]+)<\//);
  if (cii?.[1]) return cii[1].trim();
  // UBL: cbc:ID vor cbc:IssueDate
  const ubl = xml.match(/<(?:[\w.-]+:)?ID>([^<]+)<\/(?:[\w.-]+:)?ID>/);
  return ubl?.[1]?.trim() ?? 'Rechnung';
}
