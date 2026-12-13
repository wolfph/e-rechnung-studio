import type { Invoice, Party, Totals } from '../model';
import { computeTotals, lineNetAmount } from '../model';
import { XmlWriter, fmt2, fmtQty } from '../xml-writer';
import { XRECHNUNG_30_CUSTOMIZATION } from './ubl';
import { EN16931_PROFILE } from './ubl';

/** CII-Datumsformat 102: YYYYMMDD */
function ciiDate(iso: string): string {
  return iso.replace(/-/g, '');
}

const NS = {
  rsm: 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
  qdt: 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100',
  ram: 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
  udt: 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
};

/**
 * Erzeugt ZUGFeRD-kompatibles CII (CrossIndustryInvoice, EN 16931).
 * ZUGFeRD 2.x nutzt dieselbe CII-Struktur; die Einbettung in ein
 * PDF/A-3 ist bewusst noch nicht Teil dieser Version.
 */
export function generateCii(invoice: Invoice): string {
  const totals = computeTotals(invoice);
  const cur = invoice.currency;
  const w = new XmlWriter();

  w.declaration();
  w.raw(
    `<rsm:CrossIndustryInvoice xmlns:rsm="${NS.rsm}" xmlns:qdt="${NS.qdt}"` +
      ` xmlns:ram="${NS.ram}" xmlns:udt="${NS.udt}">`
  );

  // BG-2 Kontext
  w.open('rsm:ExchangedDocumentContext');
  w.open('ram:BusinessProcessSpecifiedDocumentContextParameter');
  w.el('ram:ID', EN16931_PROFILE);
  w.close('ram:BusinessProcessSpecifiedDocumentContextParameter');
  w.open('ram:GuidelineSpecifiedDocumentContextParameter');
  w.el('ram:ID', XRECHNUNG_30_CUSTOMIZATION);
  w.close('ram:GuidelineSpecifiedDocumentContextParameter');
  w.close('rsm:ExchangedDocumentContext');

  // Dokumentkopf
  w.open('rsm:ExchangedDocument');
  w.el('ram:ID', invoice.number);
  w.el('ram:TypeCode', invoice.typeCode);
  w.open('ram:IssueDateTime');
  w.el('udt:DateTimeString', ciiDate(invoice.issueDate), { format: '102' });
  w.close('ram:IssueDateTime');
  if (invoice.note) {
    w.open('ram:IncludedNote');
    w.el('ram:Content', invoice.note);
    w.close('ram:IncludedNote');
  }
  w.close('rsm:ExchangedDocument');

  w.open('rsm:SupplyChainTradeTransaction');

  // BG-25 Positionen
  invoice.lines.forEach((line, i) => {
    w.open('ram:IncludedSupplyChainTradeLineItem');

    w.open('ram:AssociatedDocumentLineDocument');
    w.el('ram:LineID', line.lineId || String(i + 1));
    w.close('ram:AssociatedDocumentLineDocument');

    w.open('ram:SpecifiedTradeProduct');
    w.el('ram:Name', line.name);
    // BT-154 Beschreibung gehört in SpecifiedTradeProduct/Description
    // (IncludedNote wäre die Positionsnotiz BT-127)
    if (line.description) w.el('ram:Description', line.description);
    w.close('ram:SpecifiedTradeProduct');

    w.open('ram:SpecifiedLineTradeAgreement');
    w.open('ram:NetPriceProductTradePrice');
    w.el('ram:ChargeAmount', fmtQty(line.unitPrice));
    w.close('ram:NetPriceProductTradePrice');
    w.close('ram:SpecifiedLineTradeAgreement');

    w.open('ram:SpecifiedLineTradeDelivery');
    w.el('ram:BilledQuantity', fmtQty(line.quantity), { unitCode: line.unitCode });
    w.close('ram:SpecifiedLineTradeDelivery');

    w.open('ram:SpecifiedLineTradeSettlement');
    w.open('ram:ApplicableTradeTax');
    // Reihenfolge laut D16B TradeTaxType: TypeCode → ExemptionReason →
    // CategoryCode → ExemptionReasonCode → RateApplicablePercent
    w.el('ram:TypeCode', 'VAT');
    if (line.vatExemptionReason) w.el('ram:ExemptionReason', line.vatExemptionReason);
    w.el('ram:CategoryCode', line.vatCategory);
    if (line.vatExemptionReasonCode) w.el('ram:ExemptionReasonCode', line.vatExemptionReasonCode);
    // RateApplicablePercent bei Kategorie O weglassen (BR-O-05); im Breakdown bleibt der Satz
    if (line.vatCategory !== 'O') w.el('ram:RateApplicablePercent', String(line.vatRate));
    w.close('ram:ApplicableTradeTax');
    // BG-20/BG-21: Nachlass/Zuschlag erbt den USt-Satz der Position;
    // laut XSD nach ApplicableTradeTax, vor der Zeilensumme
    if (line.allowance && line.allowance.amount > 0) {
      w.open('ram:SpecifiedTradeAllowanceCharge');
      w.open('ram:ChargeIndicator');
      w.el('udt:Indicator', 'false');
      w.close('ram:ChargeIndicator');
      w.el('ram:ActualAmount', fmt2(line.allowance.amount), { currencyID: invoice.currency });
      if (line.allowance.reasonCode) w.el('ram:ReasonCode', line.allowance.reasonCode);
      if (line.allowance.reason) w.el('ram:Reason', line.allowance.reason);
      w.close('ram:SpecifiedTradeAllowanceCharge');
    }
    if (line.charge && line.charge.amount > 0) {
      w.open('ram:SpecifiedTradeAllowanceCharge');
      w.open('ram:ChargeIndicator');
      w.el('udt:Indicator', 'true');
      w.close('ram:ChargeIndicator');
      w.el('ram:ActualAmount', fmt2(line.charge.amount), { currencyID: invoice.currency });
      if (line.charge.reasonCode) w.el('ram:ReasonCode', line.charge.reasonCode);
      if (line.charge.reason) w.el('ram:Reason', line.charge.reason);
      w.close('ram:SpecifiedTradeAllowanceCharge');
    }
    w.open('ram:SpecifiedTradeSettlementLineMonetarySummation');
    w.el('ram:LineTotalAmount', fmt2(lineNetAmount(line)));
    w.close('ram:SpecifiedTradeSettlementLineMonetarySummation');
    w.close('ram:SpecifiedLineTradeSettlement');

    w.close('ram:IncludedSupplyChainTradeLineItem');
  });

  // BG-7 / BG-2 Kopfabschiedsvereinbarung
  w.open('ram:ApplicableHeaderTradeAgreement');
  w.el('ram:BuyerReference', invoice.buyerReference);
  const tradeParty = (p: Party) => {
    w.el('ram:Name', p.name);

    // BT-30/BT-47 Register-/Identifikationsnummer (BR-CO-26) und
    // BT-28/BT-45 Handelsname — im selben SpecifiedLegalOrganization-Block
    if (p.companyId?.trim() || (p.tradeName?.trim() && p.tradeName.trim() !== p.name.trim())) {
      w.open('ram:SpecifiedLegalOrganization');
      w.el('ram:ID', p.companyId);
      if (p.tradeName?.trim() && p.tradeName.trim() !== p.name.trim()) {
        w.el('ram:TradingBusinessName', p.tradeName);
      }
      w.close('ram:SpecifiedLegalOrganization');
    }
    if (p.telephone || p.email) {
      w.open('ram:DefinedTradeContact');
      // BT-41 Kontaktstelle — in CII auf DefinedTradeContact/PersonName abgebildet
      w.el('ram:PersonName', p.name);
      if (p.telephone) {
        w.open('ram:TelephoneUniversalCommunication');
        w.el('ram:CompleteNumber', p.telephone);
        w.close('ram:TelephoneUniversalCommunication');
      }
      if (p.email) {
        w.open('ram:EmailURIUniversalCommunication');
        w.el('ram:URIID', p.email);
        w.close('ram:EmailURIUniversalCommunication');
      }
      w.close('ram:DefinedTradeContact');
    }
    w.open('ram:PostalTradeAddress');
    w.el('ram:PostcodeCode', p.zip);
    w.el('ram:LineOne', p.street);
    w.el('ram:CityName', p.city);
    w.el('ram:CountryID', p.countryCode);
    w.close('ram:PostalTradeAddress');
    if (p.electronicAddress) {
      w.open('ram:URIUniversalCommunication');
      w.el('ram:URIID', p.electronicAddress, { schemeID: 'EM' });
      w.close('ram:URIUniversalCommunication');
    }
    if (p.vatId) {
      w.open('ram:SpecifiedTaxRegistration');
      w.el('ram:ID', p.vatId, { schemeID: 'VA' });
      w.close('ram:SpecifiedTaxRegistration');
    }
    // BT-32/BT-50 Steuernummer (lokal, schemeID FC)
    if (p.taxNumber?.trim()) {
      w.open('ram:SpecifiedTaxRegistration');
      w.el('ram:ID', p.taxNumber, { schemeID: 'FC' });
      w.close('ram:SpecifiedTaxRegistration');
    }
  };
  w.open('ram:SellerTradeParty');
  tradeParty(invoice.seller);
  w.close('ram:SellerTradeParty');
  w.open('ram:BuyerTradeParty');
  tradeParty(invoice.buyer);
  w.close('ram:BuyerTradeParty');
  if (invoice.orderReference) {
    // BT-13 Bestellreferenz
    w.open('ram:BuyerOrderReferencedDocument');
    w.el('ram:IssuerAssignedID', invoice.orderReference);
    w.close('ram:BuyerOrderReferencedDocument');
  }
  w.close('ram:ApplicableHeaderTradeAgreement');

  // BG-13 Lieferung (Mindestangabe)
  w.open('ram:ApplicableHeaderTradeDelivery');
  // BT-80 Lieferland (Pflicht bei Kategorie K, BR-IC-12)
  if (invoice.shipToCountryCode) {
    w.open('ram:ShipToTradeParty');
    w.open('ram:PostalTradeAddress');
    if (invoice.shipToZip) w.el('ram:PostcodeCode', invoice.shipToZip);
    if (invoice.shipToCity) w.el('ram:CityName', invoice.shipToCity);
    w.el('ram:CountryID', invoice.shipToCountryCode);
    w.close('ram:PostalTradeAddress');
    w.close('ram:ShipToTradeParty');
  }
  if (invoice.deliveryDate) {
    w.open('ram:ActualDeliverySupplyChainEvent');
    w.open('ram:OccurrenceDateTime');
    w.el('udt:DateTimeString', ciiDate(invoice.deliveryDate), { format: '102' });
    w.close('ram:OccurrenceDateTime');
    w.close('ram:ActualDeliverySupplyChainEvent');
  }
  w.close('ram:ApplicableHeaderTradeDelivery');

  // BG-19 Abrechnung
  w.open('ram:ApplicableHeaderTradeSettlement');
  w.el('ram:InvoiceCurrencyCode', cur);
  if (invoice.iban) {
    w.open('ram:SpecifiedTradeSettlementPaymentMeans');
    w.el('ram:TypeCode', '30');
    w.open('ram:PayeePartyCreditorFinancialAccount');
    w.el('ram:IBANID', invoice.iban);
    w.el('ram:AccountName', invoice.seller.name);
    w.close('ram:PayeePartyCreditorFinancialAccount');
    w.close('ram:SpecifiedTradeSettlementPaymentMeans');
  }
  ciiTaxTotals(w, totals);
  // BT-20/BT-9: PaymentTerms auch ohne Freitext ausgeben, sobald ein
  // Fälligkeitsdatum gesetzt ist (sonst geht BT-9 verloren)
  if (invoice.paymentTerms || invoice.dueDate) {
    w.open('ram:SpecifiedTradePaymentTerms');
    w.el('ram:Description', invoice.paymentTerms);
    if (invoice.dueDate) {
      w.open('ram:DueDateDateTime');
      w.el('udt:DateTimeString', ciiDate(invoice.dueDate), { format: '102' });
      w.close('ram:DueDateDateTime');
    }
    w.close('ram:SpecifiedTradePaymentTerms');
  }
  ciiMonetarySummation(w, invoice, totals);
  w.close('ram:ApplicableHeaderTradeSettlement');

  w.close('rsm:SupplyChainTradeTransaction');
  w.raw('</rsm:CrossIndustryInvoice>');
  return w.toString();
}

function ciiTaxTotals(w: XmlWriter, totals: Totals) {
  for (const g of totals.taxBreakdown) {
    w.open('ram:ApplicableTradeTax');
    // Reihenfolge laut D16B TradeTaxType
    w.el('ram:CalculatedAmount', fmt2(g.taxAmount));
    w.el('ram:TypeCode', 'VAT');
    if (g.exemptionReason) w.el('ram:ExemptionReason', g.exemptionReason);
    w.el('ram:BasisAmount', fmt2(g.taxableAmount));
    w.el('ram:CategoryCode', g.category);
    if (g.exemptionReasonCode) w.el('ram:ExemptionReasonCode', g.exemptionReasonCode);
    w.el('ram:RateApplicablePercent', String(g.rate));
    w.close('ram:ApplicableTradeTax');
  }
}

function ciiMonetarySummation(w: XmlWriter, invoice: Invoice, totals: Totals) {
  w.open('ram:SpecifiedTradeSettlementHeaderMonetarySummation');
  w.el('ram:LineTotalAmount', fmt2(totals.lineExtensionAmount));
  w.el('ram:ChargeTotalAmount', fmt2(0));
  w.el('ram:AllowanceTotalAmount', fmt2(0));
  w.el('ram:TaxBasisTotalAmount', fmt2(totals.taxBasisTotal));
  w.el('ram:TaxTotalAmount', fmt2(totals.taxTotal), { currencyID: invoice.currency });
  w.el('ram:GrandTotalAmount', fmt2(totals.grandTotal));
  w.el('ram:DuePayableAmount', fmt2(totals.payableAmount));
  w.close('ram:SpecifiedTradeSettlementHeaderMonetarySummation');
}
