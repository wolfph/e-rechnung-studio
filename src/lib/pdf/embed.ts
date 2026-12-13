/**
 * ZUGFeRD 2.x / Factur-X: Rechnungs-XML in ein PDF einbetten.
 *
 * Erzeugt aus einem beliebigen Rechnungs-PDF eine ZUGFeRD-Struktur:
 *   - Dateianhang (Filespec + EmbeddedFile, MIME text/xml)
 *   - /AFRelationship /Data im Filespec (pdf-lib setzt keinen Default)
 *   - XMP-Metadaten mit pdfaid:part 3 (PDF/A-3-Erklärung) und
 *     fx:-Bundle-Metadaten (DocumentType/DocumentFileName/ConformanceLevel)
 *
 * Hinweis zur Konformität: Die erzeugte Datei ist technisch eine PDF mit
 * vollständiger ZUGFeRD-2.x-Anhangstruktur (AF/Names/AFRelationship/XMP).
 * Vollständiges PDF/A-3 (OutputIntent mit ICC-Profil, getaggte Inhalte,
 * alle Fonts eingebettet) hängt vom Basis-PDF ab und wird hier nicht
 * garantiert — ein veraPDF-Check des Gesamtdokuments steht noch aus.
 * Die Anhangstruktur entspricht dem ZUGFeRD-/Factur-X-Standard und wird
 * von üblichen E-Rechnungs-Readern (z. B. Mustangproject) gelesen.
 */

import { PDFDocument, PDFName, PDFString, AFRelationship } from 'pdf-lib';

export interface ZugferdEmbedOptions {
  /** Dateiname des Anhangs; Factur-X-Norm ist `factur-x.xml` */
  attachmentName?: string;
  /** fx:ConformanceLevel, z. B. 'EN 16931' oder 'XRECHNUNG' */
  conformanceLevel?: string;
  /** dc:title des Dokuments, z. B. „Rechnung RE-001" */
  documentTitle?: string;
  /** Sprache des Dokuments (Katalog /Lang) */
  language?: string;
}

const XPACKET_ID = 'W5M0MpCehiHzreSzNTczkc9d';

function xmpEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function isoDate(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** ZUGFeRD-/Factur-X-XMP-Bundle erzeugen (ungetaggt, padding für xpacket). */
function buildZugferdXmp(opts: Required<ZugferdEmbedOptions>, now: Date): string {
  const title = xmpEscape(opts.documentTitle);
  const padding = ' '.repeat(1400); // xpacket-Padding (PDF/A-üblich)
  return `<?xpacket begin="\uFEFF" id="${XPACKET_ID}"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
 <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">
   <pdf:Producer>E-Rechnung-Studio</pdf:Producer>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
   <xmp:CreatorTool>E-Rechnung-Studio</xmp:CreatorTool>
   <xmp:CreateDate>${isoDate(now)}</xmp:CreateDate>
   <xmp:ModifyDate>${isoDate(now)}</xmp:ModifyDate>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
   <pdfaid:part>3</pdfaid:part>
   <pdfaid:conformance>B</pdfaid:conformance>
  </rdf:Description>
  <rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#">
   <fx:DocumentType>INVOICE</fx:DocumentType>
   <fx:DocumentFileName>${xmpEscape(opts.attachmentName)}</fx:DocumentFileName>
   <fx:Version>1.0</fx:Version>
   <fx:ConformanceLevel>${xmpEscape(opts.conformanceLevel)}</fx:ConformanceLevel>
  </rdf:Description>
 </rdf:RDF>
</x:xmpmeta>${padding}
<?xpacket end="w"?>`;
}

/**
 * Leitet das fx:ConformanceLevel aus der Guideline-ID der eingebetteten
 * CII-XML ab, damit XMP und Beilage zusammenpassen (ZUGFeRD 2.x):
 * XRechnung-Guideline → XRECHNUNG, ZUGFeRD-EXTENDED → EXTENDED,
 * ansonsten EN 16931.
 */
export function zugferdConformanceLevelFromXml(xml: string): string {
  const m = xml.match(
    /GuidelineSpecifiedDocumentContextParameter[\s\S]{0,300}?<(?:[\w.-]+:)?ID>([^<]+)</
  );
  const guideline = (m?.[1] ?? '').toLowerCase();
  if (guideline.includes('xrechnung')) return 'XRECHNUNG';
  if (guideline.includes('extended')) return 'EXTENDED';
  return 'EN 16931';
}

/**
 * XML in ein PDF einbetten und ZUGFeRD-2.x-Struktur vervollständigen.
 *
 * @param pdfBytes  Basis-PDF (z. B. von renderInvoicePdf)
 * @param xml       Rechnungs-XML (CII CrossIndustryInvoice)
 */
export async function embedZugferd(
  pdfBytes: Uint8Array | Buffer,
  xml: string,
  options: ZugferdEmbedOptions = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes);

  const opts: Required<ZugferdEmbedOptions> = {
    attachmentName: options.attachmentName ?? 'factur-x.xml',
    conformanceLevel: options.conformanceLevel ?? 'EN 16931',
    documentTitle: options.documentTitle ?? 'E-Rechnung',
    language: options.language ?? 'de-DE',
  };

  const now = new Date();
  doc.setProducer('E-Rechnung-Studio');
  doc.setCreator('E-Rechnung-Studio');
  doc.setCreationDate(now);
  doc.setModificationDate(now);
  doc.catalog.set(PDFName.of('Lang'), PDFString.of(opts.language));

  // 1) XML als Dateianhang (AFRelationship=/Data, wie ZUGFeRD 2.x es fordert)
  await doc.attach(Buffer.from(xml, 'utf8'), opts.attachmentName, {
    mimeType: 'text/xml',
    description: 'Rechnungsdaten (ZUGFeRD 2.x / Factur-X)',
    creationDate: now,
    modificationDate: now,
    afRelationship: AFRelationship.Data,
  });

  // 3) XMP-Metadaten (ersetzt ggf. von pdf-lib erzeugtes Standard-XMP)
  const xmp = buildZugferdXmp(opts, now);
  const xmpStream = doc.context.stream(xmp, {
    Type: 'Metadata',
    Subtype: 'XML',
  });
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(xmpStream));

  return doc.save();
}
