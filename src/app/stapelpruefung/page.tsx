'use client';

import { useRef, useState } from 'react';
import type { BatchResultItem, BatchSummary } from '@/lib/validation-types';

const FORMAT_LABEL: Record<string, string> = {
  ubl: 'UBL (XRechnung)',
  'ubl-creditnote': 'UBL (Gutschrift)',
  cii: 'CII (ZUGFeRD)',
};

const STATUS_META: Record<
  BatchResultItem['status'],
  { label: string; icon: string; badge: string; row: string }
> = {
  valid: {
    label: 'Konform',
    icon: '✓',
    badge: 'bg-emerald-100 text-emerald-700',
    row: 'bg-emerald-50/40',
  },
  invalid: {
    label: 'Fehler',
    icon: '!',
    badge: 'bg-red-100 text-red-700',
    row: 'bg-red-50/40',
  },
  error: {
    label: 'Nicht prüfbar',
    icon: '?',
    badge: 'bg-amber-100 text-amber-700',
    row: 'bg-amber-50/40',
  },
};

export default function BatchPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [results, setResults] = useState<BatchResultItem[] | null>(null);
  const [summary, setSummary] = useState<BatchSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function addFiles(incoming: FileList | File[]) {
    setServerError(null);
    setFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}:${f.size}:${f.lastModified}`));
      const next = [...prev];
      for (const f of incoming) {
        const key = `${f.name}:${f.size}:${f.lastModified}`;
        if (!seen.has(key)) {
          seen.add(key);
          next.push(f);
        }
      }
      return next;
    });
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  function reset() {
    setFiles([]);
    setResults(null);
    setSummary(null);
    setServerError(null);
    setExpanded(null);
  }

  async function run() {
    if (files.length === 0 || loading) return;
    setLoading(true);
    setServerError(null);
    setResults(null);
    setSummary(null);
    setExpanded(null);
    try {
      const form = new FormData();
      for (const f of files) form.append('files', f, f.name);
      const res = await fetch('/api/batch-validate', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error ?? `Serverfehler (${res.status})`);
      }
      setResults(data.results as BatchResultItem[]);
      setSummary(data.summary as BatchSummary);
    } catch (e) {
      setServerError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  function downloadCsv() {
    if (!results) return;
    // Maskierung: Anführungszeichen verdoppeln (RFC 4180) und Formel-Injection
    // entschärfen — Werte, die mit = + - @ beginnen, in Excel als Text erzwingen.
    const escape = (s: string) => {
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replaceAll('"', '""')}"`;
    };
    const rows: string[] = [
      ['Datei', 'Ergebnis', 'Format', 'Quelle', 'XSD', 'Schematron', 'Fehler', 'Warnungen']
        .map(escape)
        .join(';'),
    ];
    for (const r of results) {
      const meta = STATUS_META[r.status];
      const sev = (s?: 'error' | 'warning') => (s === 'warning' ? 'warning' : 'error');
      const errs = r.validation
        ? [...r.validation.xsdIssues, ...r.validation.schematronIssues]
            .filter((i) => sev(i.severity) === 'error')
            .slice(0, 5)
            .map((i) => i.message)
            .join(' | ')
        : (r.error ?? '');
      const warns = r.validation
        ? r.validation.schematronIssues
            .filter((i) => i.severity === 'warning')
            .slice(0, 5)
            .map((i) => i.message)
            .join(' | ')
        : '';
      rows.push(
        [
          r.filename,
          meta.label,
          r.format ? (FORMAT_LABEL[r.format] ?? r.format) : '',
          r.source === 'pdf' ? `PDF${r.pdfAttachment ? ` (${r.pdfAttachment})` : ''}` : 'XML',
          r.validation ? (r.validation.xsdValid ? 'OK' : 'Fehler') : '',
          r.validation ? (r.validation.schematronValid ? 'OK' : 'Fehler') : '',
          errs,
          warns,
        ]
          .map(escape)
          .join(';'),
      );
    }
    // BOM voranstellen, damit Excel UTF-8 korrekt erkennt
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pruefbericht.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Stapelprüfung</h1>
        <p className="mt-1 text-sm text-slate-500">
          Mehrere E-Rechnungen gleichzeitig prüfen: XRechnung/ZUGFeRD-XML und ZUGFeRD-PDF (das XML
          wird aus dem PDF-Anhang extrahiert). Jede Datei wird gegen XML-Schema (XSD) und
          Schematron-Regeln (EN&nbsp;16931 + XRechnung) geprüft.
        </p>
      </div>

      {/* Dropzone */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files);
        }}
        className={`rounded-xl border-2 border-dashed p-8 text-center transition ${
          dragOver ? 'border-blue-500 bg-blue-50' : 'border-slate-300 bg-white'
        }`}
      >
        <p className="text-sm text-slate-600">
          Dateien hierher ziehen oder{' '}
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="font-medium text-blue-600 underline underline-offset-2 hover:text-blue-700"
          >
            auswählen
          </button>
        </p>
        <p className="mt-1 text-xs text-slate-400">
          .xml und .pdf · maximal 50 Dateien à 20 MB pro Lauf
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".xml,.pdf,application/xml,text/xml,application/pdf"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </section>

      {/* Ausgewählte Dateien */}
      {files.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-700">
              Ausgewählt: {files.length} {files.length === 1 ? 'Datei' : 'Dateien'}
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={reset}
                disabled={loading}
                className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Zurücksetzen
              </button>
              <button
                type="button"
                onClick={run}
                disabled={loading}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {loading ? 'Prüfe …' : 'Prüfung starten'}
              </button>
            </div>
          </div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {files.map((f, i) => (
              <li
                key={`${f.name}:${f.size}:${f.lastModified}`}
                className="flex items-center gap-2 rounded-full bg-slate-100 py-1 pl-3 pr-1.5 text-xs text-slate-700"
              >
                <span className="max-w-64 truncate font-medium">{f.name}</span>
                <span className="text-slate-400">{(f.size / 1024).toFixed(0)} KB</span>
                <button
                  type="button"
                  onClick={() => removeFile(i)}
                  disabled={loading}
                  aria-label={`${f.name} entfernen`}
                  className="flex h-5 w-5 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-200 hover:text-slate-700 disabled:opacity-40"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {serverError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {serverError}
        </div>
      )}

      {/* Zusammenfassung */}
      {summary && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard label="Geprüft" value={summary.total} tone="slate" />
          <StatCard label="Konform" value={summary.valid} tone="emerald" />
          <StatCard label="Mit Fehlern" value={summary.invalid} tone="red" />
          <StatCard label="Nicht prüfbar" value={summary.errors} tone="amber" />
          {results && (
            <div className="col-span-2 flex items-center justify-end gap-2 sm:col-span-4">
              <button
                type="button"
                onClick={downloadCsv}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Prüfbericht als CSV
              </button>
            </div>
          )}
        </section>
      )}

      {/* Ergebnisliste */}
      {results && results.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Ergebnis</th>
                <th className="px-4 py-3">Datei</th>
                <th className="hidden px-4 py-3 sm:table-cell">Format</th>
                <th className="hidden px-4 py-3 md:table-cell">XSD</th>
                <th className="hidden px-4 py-3 md:table-cell">Schematron</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {results.map((r, idx) => {
                const meta = STATUS_META[r.status];
                const key = `${r.filename}#${idx}`;
                const open = expanded === key;
                const errorCount = r.validation
                  ? r.validation.xsdIssues.length +
                    r.validation.schematronIssues.filter((i) => i.severity !== 'warning').length
                  : 0;
                const warnCount = r.validation
                  ? r.validation.schematronIssues.filter((i) => i.severity === 'warning').length
                  : 0;
                return (
                  <FragmentRow
                    key={key}
                    open={open}
                    item={r}
                    onToggle={() => setExpanded(open ? null : key)}
                    hasDetails={errorCount > 0 || warnCount > 0}
                    warnCount={warnCount}
                    meta={meta}
                  />
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {results && results.length === 0 && (
        <p className="text-sm text-slate-500">Keine Ergebnisse.</p>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'slate' | 'emerald' | 'red' | 'amber';
}) {
  const tones: Record<string, string> = {
    slate: 'border-slate-200 bg-white text-slate-900',
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    red: 'border-red-200 bg-red-50 text-red-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-700',
  };
  return (
    <div className={`rounded-xl border p-4 shadow-sm ${tones[tone]}`}>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      <p className="text-xs font-medium uppercase tracking-wide opacity-70">{label}</p>
    </div>
  );
}

function FragmentRow({
  item,
  open,
  onToggle,
  hasDetails,
  warnCount,
  meta,
}: {
  item: BatchResultItem;
  open: boolean;
  onToggle: () => void;
  hasDetails: boolean;
  warnCount: number;
  meta: (typeof STATUS_META)[BatchResultItem['status']];
}) {
  const errors = item.validation
    ? [
        ...item.validation.xsdIssues,
        ...item.validation.schematronIssues.filter((i) => i.severity !== 'warning'),
      ]
    : [];
  const warnings = item.validation
    ? item.validation.schematronIssues.filter((i) => i.severity === 'warning')
    : [];
  return (
    <>
      <tr className={`border-b border-slate-100 ${meta.row}`}>
        <td className="px-4 py-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${meta.badge}`}
          >
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/70 text-[10px]">
              {meta.icon}
            </span>
            {meta.label}
          </span>
        </td>
        <td className="max-w-72 px-4 py-3">
          <p className="truncate font-medium text-slate-800" title={item.filename}>
            {item.filename}
          </p>
          <p className="text-xs text-slate-400">
            {(item.size / 1024).toFixed(0)} KB
            {item.source === 'pdf' && (
              <> · XML aus PDF{item.pdfAttachment ? `: ${item.pdfAttachment}` : ''}</>
            )}
          </p>
        </td>
        <td className="hidden px-4 py-3 text-slate-600 sm:table-cell">
          {item.format ? (FORMAT_LABEL[item.format] ?? item.format) : '—'}
        </td>
        <td className="hidden px-4 py-3 md:table-cell">
          {item.validation ? (
            <span className={item.validation.xsdValid ? 'text-emerald-600' : 'text-red-600'}>
              {item.validation.xsdValid ? 'OK' : `${item.validation.xsdIssues.length} Verstöße`}
            </span>
          ) : (
            '—'
          )}
        </td>
        <td className="hidden px-4 py-3 md:table-cell">
          {item.validation ? (
            <span className={item.validation.schematronValid ? 'text-emerald-600' : 'text-red-600'}>
              {item.validation.schematronValid
                ? 'OK'
                : `${item.validation.schematronIssues.filter((i) => i.severity !== 'warning').length} Verstöße`}
            </span>
          ) : (
            '—'
          )}
          {warnCount > 0 && (
            <span className="ml-2 text-xs text-amber-600" title="Warnungen (Rechnung bleibt gültig)">
              ⚠ {warnCount}
            </span>
          )}
        </td>
        <td className="px-4 py-3 text-right">
          {hasDetails && (
            <button
              type="button"
              onClick={onToggle}
              className="whitespace-nowrap rounded-lg px-2 py-1 text-xs font-medium text-blue-600 transition hover:bg-blue-50"
            >
              {open ? 'Details ausblenden' : 'Details'}
            </button>
          )}
        </td>
      </tr>
      {open && (
        <tr className={`border-b border-slate-100 ${meta.row}`}>
          <td colSpan={6} className="px-4 pb-4">
            {item.error && <p className="mb-2 text-sm font-medium text-amber-700">{item.error}</p>}
            {errors.length > 0 && (
              <ul className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg bg-white p-3 text-xs text-red-700">
                {item.validation?.xsdIssues.map((i, n) => (
                  <li key={`x${n}`} className="leading-snug">
                    <span className="font-semibold">
                      XSD{i.line ? ` (Zeile ${i.line})` : ''}:
                    </span>{' '}
                    {i.message}
                  </li>
                ))}
                {errors
                  .filter((i) => !item.validation?.xsdIssues.includes(i))
                  .map((i, n) => (
                    <li key={`s${n}`} className="leading-snug">
                      {i.message}
                    </li>
                  ))}
              </ul>
            )}
            {warnings.length > 0 && (
              <div className={errors.length > 0 ? 'mt-2' : ''}>
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-600">
                  Warnungen ({warnings.length}) — Rechnung bleibt gültig
                </p>
                <ul className="mt-1 max-h-40 space-y-1.5 overflow-y-auto rounded-lg bg-white p-3 text-xs text-amber-700">
                  {warnings.map((i, n) => (
                    <li key={`w${n}`} className="leading-snug">
                      {i.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
