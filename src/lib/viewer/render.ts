import SaxonJS from 'saxon-js';
import type { InvoiceFormat } from '../validation/xsd';
import path from 'path';
import { pathToFileURL } from 'url';

import sefUblInvoiceXr from '../../../vendor/sef/ubl-invoice-xr.sef.json';
import sefUblCreditXr from '../../../vendor/sef/ubl-creditnote-xr.sef.json';
import sefCiiXr from '../../../vendor/sef/cii-xr.sef.json';
import sefHtml from '../../../vendor/sef/xrechnung-html.sef.json';

type SyncTransformArgs = {
  stylesheetInternal: object;
  sourceText: string;
  destination: 'serialized';
  stylesheetBaseURI?: string;
};

function vendorXslBaseUri(): string {
  return pathToFileURL(path.join(process.cwd(), 'vendor', 'xsl') + path.sep).href;
}

function runXslt(sef: object, sourceText: string): string {
  const args: SyncTransformArgs = { stylesheetInternal: sef, sourceText, destination: 'serialized' };
  const res = SaxonJS.transform(args, 'sync');
  return res.principalResult as string;
}
export type SourceFormat = InvoiceFormat | 'ubl-creditnote';

/** Erkennt UBL Invoice / UBL CreditNote / CII CrossIndustryInvoice am Wurzelelement. */
export function detectFormat(xml: string): SourceFormat {
  // Wichtig: das Wurzelelement kann weit hinten stehen (vorangestellte
  // Kommentarbloecke in ZUGFeRD-Referenz-XMLs), daher im ganzen Dokument suchen.
  if (/<(?:\w+:)?CreditNote[\s>]/.test(xml)) return 'ubl-creditnote';
  if (/<(?:\w+:)?Invoice[\s>]/.test(xml)) return 'ubl';
  if (/<(?:\w+:)?CrossIndustryInvoice[\s>]/.test(xml)) return 'cii';
  if (/<(?:\w+:)?CrossIndustryDocument[\s>]/.test(xml)) {
    throw new Error(
      'ZUGFeRD 1.0 (CrossIndustryDocument) wird nicht unterstützt. ' +
        'Bitte eine ZUGFeRD 2.x-/Factur-X- (CrossIndustryInvoice) oder XRechnung-Datei verwenden.'
    );
  }
  throw new Error(
    'Unbekanntes Format: Erwartet wird eine UBL Invoice, UBL CreditNote oder CII CrossIndustryInvoice (XRechnung/ZUGFeRD).'
  );
}

const NORMALIZER: Record<SourceFormat, object> = {
  ubl: sefUblInvoiceXr as object,
  'ubl-creditnote': sefUblCreditXr as object,
  cii: sefCiiXr as object,
};

/**
 * Vollständige Viewer-Pipeline: XML → (Normalisierung auf das
 * XRechnung-Semantikmodell) → HTML gemäß offizieller XSLT-Visualisierung.
 */
export function renderInvoiceHtml(xml: string): { html: string; format: SourceFormat } {
  const format = detectFormat(xml);
  const xr = runXslt(NORMALIZER[format], xml);
  const html = SaxonJS.transform(
    {
      stylesheetInternal: sefHtml as object,
      sourceText: xr,
      destination: 'serialized',
      // Relative Ressourcen (CSS/JS) zur Laufzeit auflösen
      stylesheetBaseURI: vendorXslBaseUri(),
    },
    'sync'
  ).principalResult as string;
  return { html, format };
}
