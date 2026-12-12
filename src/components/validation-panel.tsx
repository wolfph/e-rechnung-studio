'use client';

import type { ValidationReport } from '@/lib/validation-types';

export default function ValidationPanel({ report }: { report: ValidationReport }) {
  return (
    <section
      className={`rounded-xl border p-5 shadow-sm ${
        report.valid ? 'border-emerald-200 bg-emerald-50/50' : 'border-red-200 bg-red-50/50'
      }`}
    >
      <div className="mb-3 flex items-center gap-2">
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold text-white ${
            report.valid ? 'bg-emerald-500' : 'bg-red-500'
          }`}
        >
          {report.valid ? '✓' : '!'}
        </span>
        <h2 className={`font-semibold ${report.valid ? 'text-emerald-700' : 'text-red-700'}`}>
          {report.valid ? 'Konformitätsprüfung bestanden' : 'Fehler gefunden'}
        </h2>
      </div>
      <ul className="space-y-1 text-sm">
        <Check label="XML-Schema (XSD)" ok={report.xsdValid} count={report.xsdIssues.length} />
        <Check label="Schematron (EN 16931 + XRechnung)" ok={report.schematronValid} count={report.schematronIssues.length} />
      </ul>
      {(report.xsdIssues.length > 0 || report.schematronIssues.length > 0) && (
        <ul className="mt-3 max-h-56 space-y-1.5 overflow-y-auto rounded-lg bg-white p-3 text-xs text-red-700">
          {report.xsdIssues.map((i, n) => (
            <li key={`x${n}`} className="leading-snug">
              <span className="font-semibold">XSD{i.line ? ` (Zeile ${i.line})` : ''}:</span> {i.message}
            </li>
          ))}
          {report.schematronIssues.map((i, n) => (
            <li key={`s${n}`} className="leading-snug">
              {i.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Check({ label, ok, count }: { label: string; ok: boolean; count: number }) {
  return (
    <li className="flex items-center justify-between rounded-lg bg-white px-3 py-2">
      <span className="text-slate-700">{label}</span>
      <span className={ok ? 'font-medium text-emerald-600' : 'font-medium text-red-600'}>
        {ok ? 'bestanden' : `${count} Verstöße`}
      </span>
    </li>
  );
}
