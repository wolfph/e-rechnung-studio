/**
 * Kompiliert die XSLT-Stylesheets (offizielle XRechnung-Visualisierung und
 * Schematron-Regeln) zu SEF-Dateien für SaxonJS.
 *
 * Aufruf: npx xslt3 -xsl:… -export:… (siehe Array unten) oder `npm run sef`
 * Neue XRechnung-Versionen: vendor/xsl & vendor/schematron ersetzen, dann dieses Skript laufen lassen.
 */
import { execSync } from 'child_process';

const targets = [
  ['vendor/xsl/ubl-invoice-xr.xsl', 'vendor/sef/ubl-invoice-xr.sef.json'],
  ['vendor/xsl/ubl-creditnote-xr.xsl', 'vendor/sef/ubl-creditnote-xr.sef.json'],
  ['vendor/xsl/cii-xr.xsl', 'vendor/sef/cii-xr.sef.json'],
  ['vendor/xsl/xrechnung-html.xsl', 'vendor/sef/xrechnung-html.sef.json'],
  ['vendor/schematron/XRechnung-UBL-validation.xsl', 'vendor/sef/xrechnung-ubl-validation.sef.json'],
  ['vendor/schematron/XRechnung-CII-validation.xsl', 'vendor/sef/xrechnung-cii-validation.sef.json'],
  // EN-16931-Kernregeln (Stufe 1), Quelle: ConnectingEurope/eInvoicing-EN16931
  ['vendor/schematron/EN16931-UBL-validation.xslt', 'vendor/sef/en16931-ubl-validation.sef.json'],
  ['vendor/schematron/EN16931-CII-validation.xslt', 'vendor/sef/en16931-cii-validation.sef.json'],
];

for (const [xsl, out] of targets) {
  console.log('compiling', xsl, '->', out);
  execSync(`npx xslt3 -xsl:${xsl} -export:${out} -relocate:on -nogo`, { stdio: 'inherit' });
}
