import SaxonJS from 'saxon-js';
import { XMLParser } from 'fast-xml-parser';
import type { SchemaIssue } from './xsd';
import type { InvoiceFormat } from './xsd';

// Stufe 1: CEN-Kernregeln (BR-xx, BR-CO-xx, BR-S-xx, …) — offizielle
// EN-16931-Schematron-Regeln aus ConnectingEurope/eInvoicing-EN16931
import sefEnUbl from '../../../vendor/sef/en16931-ubl-validation.sef.json';
import sefEnCii from '../../../vendor/sef/en16931-cii-validation.sef.json';
// Stufe 2: XRechnung-CIUS (BR-DE-*, PEPPOL-EN16931-R*) — offizielle KO-SIT-Regeln
import sefXrUbl from '../../../vendor/sef/xrechnung-ubl-validation.sef.json';
import sefXrCii from '../../../vendor/sef/xrechnung-cii-validation.sef.json';

interface Stage {
  sef: object;
  label: string;
}

const STAGES: Record<InvoiceFormat, Stage[]> = {
  ubl: [
    { sef: sefEnUbl as object, label: 'EN 16931' },
    { sef: sefXrUbl as object, label: 'XRechnung' },
  ],
  cii: [
    { sef: sefEnCii as object, label: 'EN 16931' },
    { sef: sefXrCii as object, label: 'XRechnung' },
  ],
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

/**
 * Führt die Schematron-Regeln zweistufig aus wie der offizielle KoSIT-Validator:
 * zuerst die EN-16931-Kernregeln (CEN), dann die XRechnung-CIUS-Regeln.
 * `flag="warning"` (XRechnung-„soll"-Regeln) wird als Warnung eingestuft und
 * lässt `valid` unverändert true; nur Fehler (fatal) machen die Rechnung ungültig.
 */
export async function validateAgainstSchematron(
  xml: string,
  format: InvoiceFormat
): Promise<{ valid: boolean; issues: SchemaIssue[] }> {
  const issues: SchemaIssue[] = [];

  for (const stage of STAGES[format]) {
    let svrl: string;
    try {
      const res = SaxonJS.transform(
        {
          stylesheetInternal: stage.sef,
          sourceText: xml,
          destination: 'serialized',
        },
        'sync'
      );
      svrl = res.principalResult as string;
    } catch (e) {
      return {
        valid: false,
        issues: [
          ...issues,
          {
            message: `${stage.label}-Schematron-Fehler: ${e instanceof Error ? e.message : String(e)}`,
            severity: 'error',
          },
        ],
      };
    }

    const parsed = parser.parse(svrl) as {
      'schematron-output'?: { 'failed-assert'?: SvrlFailedAssert | SvrlFailedAssert[] };
    };
    const raw = parsed['schematron-output']?.['failed-assert'];
    const failedAsserts = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];

    for (const fa of failedAsserts) {
      // XRechnung kennt drei Stufen: fatal (Verstoß), warning („soll") und
      // information (Hinweis) — nur fatal macht die Rechnung ungültig
      issues.push({
        message: textOf(fa),
        line: undefined,
        severity: fa['@flag'] === 'fatal' || !fa['@flag'] ? 'error' : 'warning',
      });
    }
  }

  return { valid: issues.every((i) => i.severity === 'warning'), issues };
}

function textOf(fa: SvrlFailedAssert): string {
  const id = fa['@id'] ? `${fa['@id']}: ` : '';
  const t = typeof fa.text === 'string' ? fa.text : fa.text?.['#text'];
  const body = (t ?? JSON.stringify(fa)).trim().replace(/\s+/g, ' ');
  return id + body;
}
