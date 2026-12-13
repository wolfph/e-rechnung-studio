import type { Invoice, Party } from '../model';
import { computeTotals, lineNetAmount } from '../model';
import { XmlWriter, fmt2, fmtQty } from '../xml-writer';

export const XRECHNUNG_30_CUSTOMIZATION =
  'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
export const EN16931_PROFILE = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

/** Erzeugt eine XRechnung 3.0 als UBL 2.1 Invoice (Rechnung) bzw. CreditNote (Gutschrift). */
export function generateUbl(invoice: Invoice): string {
  const totals = computeTotals(invoice);
  const isCreditNote = invoice.typeCode === '381';
  const docName = isCreditNote ? 'CreditNote' : 'Invoice';
  const lineTagName = isCreditNote ? 'cac:CreditNoteLine' : 'cac:InvoiceLine';
  const qtyTagName = isCreditNote ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity';
  const typeCodeTag = isCreditNote ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode';

  const cur = invoice.currency;
  const w = new XmlWriter();

  w.declaration();
  w.raw(
    `<${docName} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${docName}-2"` +
      ` xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"` +
      ` xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">`
  );

  // BG-2 Prozesssteuerung
  w.el('cbc:CustomizationID', XRECHNUNG_30_CUSTOMIZATION);
  w.el('cbc:ProfileID', EN16931_PROFILE);
  // Dokumentdaten
  w.el('cbc:ID', invoice.number);
  w.el('cbc:IssueDate', invoice.issueDate);
  if (!isCreditNote) w.el('cbc:DueDate', invoice.dueDate);
  w.el(typeCodeTag, invoice.typeCode);
  w.el('cbc:Note', invoice.note);
  w.el('cbc:DocumentCurrencyCode', invoice.currency);
  w.el('cbc:BuyerReference', invoice.buyerReference);

  if (invoice.orderReference) {
    w.open('cac:OrderReference');
    w.el('cbc:ID', invoice.orderReference);
    w.close('cac:OrderReference');
  }

  const partyBlock = (p: Party) => {
    w.open('cac:Party');
    if (p.electronicAddress) {
      w.el('cbc:EndpointID', p.electronicAddress, { schemeID: 'EM' });
    }
    // BT-28/BT-45 Handelsname — nur wenn er vom juristischen Namen (BT-27/44) abweicht
    if (p.tradeName?.trim() && p.tradeName.trim() !== p.name.trim()) {
      w.open('cac:PartyName');
      w.el('cbc:Name', p.tradeName);
      w.close('cac:PartyName');
    }
    w.open('cac:PostalAddress');
    w.el('cbc:StreetName', p.street);
    w.el('cbc:CityName', p.city);
    w.el('cbc:PostalZone', p.zip);
    w.open('cac:Country');
    w.el('cbc:IdentificationCode', p.countryCode);
    w.close('cac:Country');
    w.close('cac:PostalAddress');
    if (p.vatId) {
      w.open('cac:PartyTaxScheme');
      w.el('cbc:CompanyID', p.vatId);
      w.open('cac:TaxScheme');
      w.el('cbc:ID', 'VAT');
      w.close('cac:TaxScheme');
      w.close('cac:PartyTaxScheme');
    }
    // BT-32/BT-50 Steuernummer: eigenes PartyTaxScheme mit abweichendem Steuerschema
    if (p.taxNumber?.trim()) {
      w.open('cac:PartyTaxScheme');
      w.el('cbc:CompanyID', p.taxNumber);
      w.open('cac:TaxScheme');
      w.el('cbc:ID', 'FC');
      w.close('cac:TaxScheme');
      w.close('cac:PartyTaxScheme');
    }
    // BT-27/BT-44 juristischer Name (BR-06/BR-07) und BT-30 Registernummer (BR-CO-26)
    w.open('cac:PartyLegalEntity');
    w.el('cbc:RegistrationName', p.name);
    w.el('cbc:CompanyID', p.companyId);
    w.close('cac:PartyLegalEntity');
    if (p.telephone || p.email) {
      w.open('cac:Contact');
      // BT-41 Kontaktstelle — in UBL auf cac:Contact/cbc:Name abgebildet
      w.el('cbc:Name', p.name);
      w.el('cbc:Telephone', p.telephone);
      w.el('cbc:ElectronicMail', p.email);
      w.close('cac:Contact');
    }
    w.close('cac:Party');
  };

  w.open('cac:AccountingSupplierParty');
  partyBlock(invoice.seller);
  w.close('cac:AccountingSupplierParty');

  w.open('cac:AccountingCustomerParty');
  partyBlock(invoice.buyer);
  w.close('cac:AccountingCustomerParty');

  if (invoice.deliveryDate || invoice.shipToCountryCode) {
    w.open('cac:Delivery');
    if (invoice.deliveryDate) w.el('cbc:ActualDeliveryDate', invoice.deliveryDate);
    // BG-15 Lieferadresse (BT-80/78/77, Pflicht-Anteile bei Kategorie K)
    if (invoice.shipToCountryCode) {
      w.open('cac:DeliveryLocation');
      w.open('cac:Address');
      if (invoice.shipToCity) w.el('cbc:CityName', invoice.shipToCity);
      if (invoice.shipToZip) w.el('cbc:PostalZone', invoice.shipToZip);
      w.open('cac:Country');
      w.el('cbc:IdentificationCode', invoice.shipToCountryCode);
      w.close('cac:Country');
      w.close('cac:Address');
      w.close('cac:DeliveryLocation');
    }
    w.close('cac:Delivery');
  }

  // Fälligkeitsdatum (BT-9): Rechnungen tragen es auf Dokumentebene;
  // die UBL-CreditNote hat kein DueDate-Element → PaymentMeans/PaymentDueDate
  if (invoice.iban || (isCreditNote && invoice.dueDate)) {
    w.open('cac:PaymentMeans');
    w.el('cbc:PaymentMeansCode', '30'); // 30 = Kreditüberweisung
    if (isCreditNote && invoice.dueDate) w.el('cbc:PaymentDueDate', invoice.dueDate);
    if (invoice.iban) {
      w.open('cac:PayeeFinancialAccount');
      w.el('cbc:ID', invoice.iban);
      w.el('cbc:Name', invoice.seller.name);
      w.close('cac:PayeeFinancialAccount');
    }
    w.close('cac:PaymentMeans');
  }

  if (invoice.paymentTerms) {
    w.open('cac:PaymentTerms');
    w.el('cbc:Note', invoice.paymentTerms);
    w.close('cac:PaymentTerms');
  }

  // BG-23 Steueraufschlüsselung
  w.open('cac:TaxTotal');
  w.el('cbc:TaxAmount', fmt2(totals.taxTotal), { currencyID: cur });
  for (const g of totals.taxBreakdown) {
    w.open('cac:TaxSubtotal');
    w.el('cbc:TaxableAmount', fmt2(g.taxableAmount), { currencyID: cur });
    w.el('cbc:TaxAmount', fmt2(g.taxAmount), { currencyID: cur });
    w.open('cac:TaxCategory');
    w.el('cbc:ID', g.category);
    // Kategorie O: kein Steuersatz ausgeben (BR-O-05)
    w.el('cbc:Percent', String(g.rate));
    if (g.exemptionReasonCode) w.el('cbc:TaxExemptionReasonCode', g.exemptionReasonCode);
    if (g.exemptionReason) w.el('cbc:TaxExemptionReason', g.exemptionReason);
    w.open('cac:TaxScheme');
    w.el('cbc:ID', 'VAT');
    w.close('cac:TaxScheme');
    w.close('cac:TaxCategory');
    w.close('cac:TaxSubtotal');
  }
  w.close('cac:TaxTotal');

  // BG-1 berechnete Beträge
  w.open('cac:LegalMonetaryTotal');
  w.el('cbc:LineExtensionAmount', fmt2(totals.lineExtensionAmount), { currencyID: cur });
  w.el('cbc:TaxExclusiveAmount', fmt2(totals.taxExclusiveAmount), { currencyID: cur });
  w.el('cbc:TaxInclusiveAmount', fmt2(totals.grandTotal), { currencyID: cur });
  w.el('cbc:PayableAmount', fmt2(totals.payableAmount), { currencyID: cur });
  w.close('cac:LegalMonetaryTotal');

  invoice.lines.forEach((line, i) => {
    // BT-131 = Menge × Einzelpreis − Nachlass (BG-20) + Zuschlag (BG-21)
    const lineAmount = lineNetAmount(line);
    w.open(lineTagName);
    w.el('cbc:ID', line.lineId || String(i + 1));
    w.el(qtyTagName, fmtQty(line.quantity), { unitCode: line.unitCode });
    w.el('cbc:LineExtensionAmount', fmt2(lineAmount), { currencyID: cur });
    // BG-20/BG-21: AllowanceCharge steht laut XSD vor cac:Item;
    // der USt-Satz der Position wird geerbt (kein eigener TaxCategory-Zweig nötig)
    if (line.allowance && line.allowance.amount > 0) {
      w.open('cac:AllowanceCharge');
      w.el('cbc:ChargeIndicator', 'false');
      if (line.allowance.reasonCode) w.el('cbc:AllowanceChargeReasonCode', line.allowance.reasonCode);
      if (line.allowance.reason) w.el('cbc:AllowanceChargeReason', line.allowance.reason);
      w.el('cbc:Amount', fmt2(line.allowance.amount), { currencyID: cur });
      w.close('cac:AllowanceCharge');
    }
    if (line.charge && line.charge.amount > 0) {
      w.open('cac:AllowanceCharge');
      w.el('cbc:ChargeIndicator', 'true');
      if (line.charge.reasonCode) w.el('cbc:AllowanceChargeReasonCode', line.charge.reasonCode);
      if (line.charge.reason) w.el('cbc:AllowanceChargeReason', line.charge.reason);
      w.el('cbc:Amount', fmt2(line.charge.amount), { currencyID: cur });
      w.close('cac:AllowanceCharge');
    }
    w.open('cac:Item');
    if (line.description) w.el('cbc:Description', line.description);
    w.el('cbc:Name', line.name);
    w.open('cac:ClassifiedTaxCategory');
    w.el('cbc:ID', line.vatCategory);
    // BT-152 bei Kategorie O weglassen (BR-O-05); im Breakdown (BT-119) bleibt der Satz
    if (line.vatCategory !== 'O') w.el('cbc:Percent', String(line.vatRate));
    // Kein TaxExemptionReason im Item: UBL-CR-601 verbietet es auf Positionsebene —
    // der Befreiungsgrund steht ausschließlich im Steuer-Breakdown (BG-23)
    w.open('cac:TaxScheme');
    w.el('cbc:ID', 'VAT');
    w.close('cac:TaxScheme');
    w.close('cac:ClassifiedTaxCategory');
    w.close('cac:Item');
    w.open('cac:Price');
    w.el('cbc:PriceAmount', fmtQty(line.unitPrice), { currencyID: cur });
    w.close('cac:Price');
    w.close(lineTagName);
  });

  w.raw(`</${docName}>`);
  return w.toString();
}
