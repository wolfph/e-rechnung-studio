/* Test: Modell-Validierungen (Rundung, IBAN, Daten, ISO-Codelisten) */
import {
  round2,
  isValidIban,
  isValidIsoDate,
  iso4217,
  iso3166alpha2,
  invoiceSchema,
  normalizeIban,
} from '../src/lib/model';

let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (!ok) failed++;
  console.log(`${ok ? 'OK ' : 'FAIL'} ${name}${ok ? '' : ` — ${detail ?? ''}`}`);
}

/* round2: kaufmännisch, weg von Null, ohne Float-Falle */
check('round2(3 × 3.335) = 10.01', round2(3 * 3.335) === 10.01, `got ${round2(3 * 3.335)}`);
check('round2(-0.125) = -0.13', round2(-0.125) === -0.13, `got ${round2(-0.125)}`);
check('round2(0.005) = 0.01', round2(0.005) === 0.01, `got ${round2(0.005)}`);
check('round2(1.005) = 1.01', round2(1.005) === 1.01, `got ${round2(1.005)}`);
check('round2(2.674) = 2.67', round2(2.674) === 2.67, `got ${round2(2.674)}`);
check('round2(10.004) = 10.00', round2(10.004) === 10, `got ${round2(10.004)}`);

/* IBAN */
check('IBAN mit Leerzeichen gültig', isValidIban('DE02 1203 0000 0000 2020 51'));
check('IBAN-Prüfziffer falsch', !isValidIban('DE02120300000000202052'));
check('IBAN zu kurz', !isValidIban('DE02'));
check('IBAN normalisieren', normalizeIban(' de02 1203 0000 0000 2020 51 ') === 'DE02120300000000202051');

/* Daten */
check('2024-02-29 existiert (Schaltjahr)', isValidIsoDate('2024-02-29'));
check('2026-13-45 unzulässig', !isValidIsoDate('2026-13-45'));
check('2026-02-30 unzulässig', !isValidIsoDate('2026-02-30'));
check('2025-04-31 unzulässig', !isValidIsoDate('2025-04-31'));
check('2026-01-15 zulässig', isValidIsoDate('2026-01-15'));

/* Schema-Level: Datum, Währung, Land, IBAN */
function issuesOf(data: Record<string, unknown>): string[] {
  const r = invoiceSchema.safeParse(data);
  return r.success ? [] : r.error.issues.map((i) => i.message);
}
const base = {
  number: 'RE-T',
  issueDate: '2026-01-15',
  typeCode: '380',
  currency: 'EUR',
  buyerReference: '04011000-12345-67',
  iban: 'DE02120300000000202051',
  seller: { name: 'V GmbH', street: 'W 1', zip: '80331', city: 'München', countryCode: 'DE' },
  buyer: { name: 'K AG', street: 'W 2', zip: '10115', city: 'Berlin', countryCode: 'DE' },
  lines: [{ name: 'Pos', quantity: 1, unitCode: 'C62', unitPrice: 10, vatCategory: 'S', vatRate: 19 }],
};

check('kleingeschriebene Währung wird normalisiert', (() => {
  const r = invoiceSchema.safeParse({ ...base, currency: 'eur' });
  return r.success && r.data.currency === 'EUR';
})());
check('unbekannte Währung abgelehnt', issuesOf({ ...base, currency: 'XYZ' }).some((m) => m.includes('ISO-4217')));
check('unbekanntes Land abgelehnt', issuesOf({ ...base, seller: { ...base.seller, countryCode: 'ZZ' } }).some((m) => m.includes('ISO-3166')));
check('kleingeschriebenes Land wird normalisiert', (() => {
  const r = invoiceSchema.safeParse({ ...base, seller: { ...base.seller, countryCode: 'de' } });
  return r.success && r.data.seller.countryCode === 'DE';
})());
check('IBAN mit falscher Prüfziffer abgelehnt', issuesOf({ ...base, iban: 'DE02120300000000202052' }).some((m) => m.includes('IBAN')));
check('IBAN mit Leerzeichen akzeptiert', (() => {
  const r = invoiceSchema.safeParse({ ...base, iban: 'DE02 1203 0000 0000 2020 51' });
  return r.success;
})());
check('unrealistisches Rechnungsdatum abgelehnt', issuesOf({ ...base, issueDate: '2026-02-30' }).length > 0);
check('unrealistisches Fälligkeitsdatum abgelehnt', issuesOf({ ...base, dueDate: '2026-13-01' }).length > 0);

/* Codelisten in sich: Stichproben */
check('ISO-4217 enthält EUR/USD/CHF', iso4217.has('EUR') && iso4217.has('USD') && iso4217.has('CHF'));
check('ISO-4217 ohne XYZ', !iso4217.has('XYZ'));
check('ISO-3166 enthält DE/FR/US', iso3166alpha2.has('DE') && iso3166alpha2.has('FR') && iso3166alpha2.has('US'));
check('ISO-3166 ohne ZZ', !iso3166alpha2.has('ZZ'));

if (failed > 0) {
  console.log(`\n${failed} Prüfungen fehlgeschlagen`);
  process.exit(1);
}
console.log('\nALL OK');
