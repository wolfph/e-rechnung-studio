import SaxonJS from 'saxon-js';
import { XMLParser } from 'fast-xml-parser';
import { readFileSync } from 'fs';
import path from 'path';
import type { SchemaIssue } from './xsd';
import type { InvoiceFormat } from './xsd';

// SEF-Dateien zur Laufzeit lesen und cachen statt als JSON-Module zu importieren:
// TypeScript würde sonst den gesamten JSON-Inhalt (bis zu ~7 MB pro Datei) typisieren,
// was tsc/next build unter Standard-Heap in Out-of-Memory treibt.
const sefCache = new Map<string, object>();

function loadSef(name: string): object {
  let sef = sefCache.get(name);
  if (!sef) {
    sef = JSON.parse(
      readFileSync(path.join(process.cwd(), 'vendor', 'sef', name), 'utf8')
    ) as object;
    sefCache.set(name, sef);
  }
  return sef;
}

interface Stage {
  sef: string; // Dateiname in vendor/sef
  label: string;
}

// Stufe 1: CEN-Kernregeln (BR-xx, BR-CO-xx, BR-S-xx, …) — offizielle
// EN-16931-Schematron-Regeln aus ConnectingEurope/eInvoicing-EN16931
// Stufe 2: XRechnung-CIUS (BR-DE-*, PEPPOL-EN16931-R*) — offizielle KO-SIT-Regeln
const STAGES: Record<InvoiceFormat, Stage[]> = {
  ubl: [
    { sef: 'en16931-ubl-validation.sef.json', label: 'EN 16931' },
    { sef: 'xrechnung-ubl-validation.sef.json', label: 'XRechnung' },
  ],
  cii: [
    { sef: 'en16931-cii-validation.sef.json', label: 'EN 16931' },
    { sef: 'xrechnung-cii-validation.sef.json', label: 'XRechnung' },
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
          stylesheetInternal: loadSef(stage.sef),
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
