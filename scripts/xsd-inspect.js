const s = require('fs').readFileSync(
  'schemas/xsd/cii/uncefact/data/standard/CrossIndustryInvoice_ReusableAggregateBusinessInformationEntity_100pD16B.xsd',
  'utf8'
);
const ti = s.indexOf('<xsd:complexType name="TradePartyType"');
console.log(
  'TradePartyType:',
  (s.slice(ti, ti + 3000).match(/<xsd:element name="([^".]+)"/g) || []).slice(0, 20).join('\n  ')
);
const dc = s.indexOf('<xsd:complexType name="DefinedTradeContactType"');
console.log('DefinedTradeContactType:', (s.slice(dc, dc + 2500).match(/<xsd:element name="([^".]+)"/g) || []).join('\n  '));
