import SaxonJS from 'saxon-js';
import { XMLParser } from 'fast-xml-parser';
import type { SchemaIssue } from './xsd';
import type { InvoiceFormat } from './xsd';

import sefUbl from '../../../vendor/sef/xrechnung-ubl-validation.sef.json';
import sefCii from '../../../vendor/sef/xrechnung-cii-validation.sef.json';

const SEFS: Record<InvoiceFormat, object> = {
  ubl: sefUbl as object,
  cii: sefCii as object,
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true, // svrl:failed-assert -> failed-assert
});

interface SvrlFailedAssert {
  '@id'?: string;
  '@flag'?: string;
  '@location'?: string;
  text?: string | { '#text'?: string };
}

/** Führt die offiziellen XRechnung-Schematron-Regeln aus und liefert alle Verletzungen. */
export async function validateAgainstSchematron(
  xml: string,
  format: InvoiceFormat
): Promise<{ valid: boolean; issues: SchemaIssue[] }> {
  let svrl: string;
  try {
    const res = SaxonJS.transform(
      {
        stylesheetInternal: SEFS[format],
        sourceText: xml,
        destination: 'serialized',
      },
      'sync'
    );
    svrl = res.principalResult as string;
  } catch (e) {
    return { valid: false, issues: [{ message: `Schematron-Fehler: ${e instanceof Error ? e.message : String(e)}` }] };
  }

  const parsed = parser.parse(svrl) as {
    'schematron-output'?: { 'failed-assert'?: SvrlFailedAssert | SvrlFailedAssert[] };
  };
  const raw = parsed['schematron-output']?.['failed-assert'];
  const failedAsserts = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];

  const issues: SchemaIssue[] = failedAsserts.map((fa) => ({
    message: textOf(fa),
    line: undefined,
  }));
  return { valid: failedAsserts.length === 0, issues };
}

function textOf(fa: SvrlFailedAssert): string {
  const id = fa['@id'] ? `${fa['@id']}: ` : '';
  const t = typeof fa.text === 'string' ? fa.text : fa.text?.['#text'];
  const body = (t ?? JSON.stringify(fa)).trim().replace(/\s+/g, ' ');
  return id + body;
}
