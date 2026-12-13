'use client';

import { useEffect, useRef, useState } from 'react';
import type { ValidationReport } from '@/lib/validation-types';

interface PdfExtractResponse {
  xml: string;
  attachmentName: string;
  attachments: Array<{ name: string; size: number; looksLikeXml: boolean }>;
}

/**
 * Print-Stylesheet für den PDF-Export der gerenderten Rechnung: A4 mit
 * schmalen Rändern, Navigationsmenü der Visualisierung ausblenden,
 * Tabellenzeilen und Boxen nicht über Seitenumbrüche reißen.
 */
const PRINT_CSS = `
  @media print {
    @page { size: A4; margin: 12mm; }
    html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
    .menue, .haftungausschluss, .noscript { display: none !important; }
    .box, .boxtabelle, .boxzeile, tr { break-inside: avoid; page-break-inside: avoid; }
    .box { box-shadow: none !important; }
  }
`;

/** Datei → Base64 (chunked, kein Stack-Overflow bei großen Dateien). */
function fileToBase64(file: File): Promise<string> {
  return file
    .arrayBuffer()
    .then((buffer) => {
      const bytes = new Uint8Array(buffer);
      const chunks: string[] = [];
      for (let i = 0; i < bytes.length; i += 0x8000) {
        chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
      }
      return btoa(chunks.join(''));
    });
}

export default function ViewerPage() {
  const [xmlInput, setXmlInput] = useState('');
  const [loading, setLoading] = useState<'validate' | 'view' | 'extract' | 'pdf' | null>(null);
  const [validation, setValidation] = useState<ValidationReport | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // PDF-Zustand
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfName, setPdfName] = useState<string | null>(null);
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [tab, setTab] = useState<'render' | 'pdf'>('render');
  const [printing, setPrinting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const pdfUrlRef = useRef<string | null>(null);

  function setPdf(url: string | null, name: string | null) {
    if (pdfUrlRef.current && pdfUrlRef.current !== url) URL.revokeObjectURL(pdfUrlRef.current);
    pdfUrlRef.current = url;
    setPdfUrl(url);
    setPdfName(name);
    if (!url) setAttachmentName(null);
  }

  // Objekt-URL beim Verlassen freigeben
  useEffect(() => {
    return () => {
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
    };
  }, []);

  async function readAndUse(file: File) {
    const text = await file.text();
    setXmlInput(text);
    setPdf(null, null);
    setTab('render');
    setError(null);
  }

  async function loadPdf(file: File) {
    setError(null);
    setLoading('extract');
    setValidation(null);
    setHtml(null);
    setPdf(URL.createObjectURL(file), file.name);
    setTab('pdf');
    try {
      const data = await fileToBase64(file);
      const res = await fetch('/api/pdf-extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data, filename: file.name }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.error || `Serverfehler (${res.status})`);
      const extracted = body as PdfExtractResponse;
      setXmlInput(extracted.xml);
      setAttachmentName(extracted.attachmentName);
      // Rechnung direkt rendern
      const viewRes = await fetch('/api/view', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ xml: extracted.xml }),
      });
      const viewBody = await viewRes.json();
      if (!viewRes.ok) throw new Error(viewBody?.error || `Anzeige fehlgeschlagen (${viewRes.status})`);
      setHtml(viewBody.html);
      setTab('render');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unbekannter Fehler');
    } finally {
      setLoading(null);
    }
  }

  async function handleFile(file: File) {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      await loadPdf(file);
    } else {
      await readAndUse(file);
    }
  }

  const isCii = /<\s*(?:[\w.-]+:)?CrossIndustryInvoice[\s>]/.test(xmlInput);

  function downloadXml() {
    const text = xmlInput.trim();
    if (!text) return;
    const blob = new Blob([text], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${guessNumber(text)}.xml`;
    a.click();
    URL.revokeObjectURL(url);
  }

  /** Rechnungsnummer heuristisch für Dateinamen ziehen. */
  function guessNumber(xml: string): string {
    const cii = xml.match(/ExchangedDocument[\s\S]{0,200}?<(?:[\w.-]+:)?ID>([^<]+)<\//);
    if (cii?.[1]) return cii[1].trim();
    const ubl = xml.match(/<(?:[\w.-]+:)?ID>([^<]+)<\/(?:[\w.-]+:)?ID>/);
    return ubl?.[1]?.trim() ?? 'Rechnung';
  }

  async function saveZugferdPdf() {
    const text = xmlInput.trim();
    if (!text || !isCii) return;
    setError(null);
    setLoading('pdf');
    try {
      const res = await fetch('/api/zugferd-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ xml: text }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || `Serverfehler (${res.status})`);
      }
      const blob = await res.blob();
      // Dateinamen aus Content-Disposition übernehmen, falls gesetzt
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = disposition.match(/filename="([^"]+)"/);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = match?.[1] ?? 'Rechnung_zugferd.pdf';
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unbekannter Fehler');
    } finally {
      setLoading(null);
    }
  }

  /**
   * PDF-Export der angezeigten Rechnung: Das gerenderte HTML landet in einem
   * versteckten Iframe, erhält ein Print-Stylesheet und öffnet den Druckdialog
   * des Browsers — dort „Als PDF speichern“ wählen. Funktioniert für alle
   * Formate (UBL, UBL-Gutschrift, CII) und läuft komplett im Browser.
   */
  function printInvoice() {
    if (!html || printing) return;
    setPrinting(true);
    // Skripte der Visualisierung haben im Druck nichts zu suchen
    const printable = html.replace(/<script[\s\S]*?<\/script>/gi, '');
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    Object.assign(iframe.style, {
      position: 'fixed',
      right: '0',
      bottom: '0',
      width: '0',
      height: '0',
      border: '0',
      visibility: 'hidden',
    } satisfies Partial<CSSStyleDeclaration>);
    iframe.onload = () => {
      const win = iframe.contentWindow;
      const doc = win?.document;
      if (!win || !doc) {
        iframe.remove();
        setPrinting(false);
        return;
      }
      doc.title = `Rechnung ${guessNumber(xmlInput)}`;
      const style = doc.createElement('style');
      style.textContent = PRINT_CSS;
      doc.head.appendChild(style);
      // Iframe erst nach dem Druckdialog entfernen
      win.addEventListener('afterprint', () => {
        iframe.remove();
        setPrinting(false);
      });
      // Fallback, falls afterprint nicht feuert (z. B. Abbruch des Dialogs)
      setTimeout(() => {
        if (iframe.isConnected) {
          iframe.remove();
          setPrinting(false);
        }
      }, 120_000);
      win.focus();
      win.print();
    };
    iframe.srcdoc = printable;
    document.body.appendChild(iframe);
  }

  async function post<T>(url: string, body: object): Promise<T> {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || `Serverfehler (${res.status})`);
    return data as T;
  }

  async function run(target: 'validate' | 'view') {
    setError(null);
    setLoading(target);
    setValidation(null);
    if (target === 'view') setHtml(null);
    try {
      if (target === 'validate') {
        const data = await post<{ validation: ValidationReport }>('/api/validate', { xml: xmlInput });
        setValidation(data.validation);
      } else {
        const data = await post<{ html: string }>('/api/view', { xml: xmlInput });
        setHtml(data.html);
        const v = await fetch('/api/validate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ xml: xmlInput }),
        }).then((r) => r.json());
        setValidation(v.validation ?? null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unbekannter Fehler');
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-1">
        <h1 className="text-2xl font-bold tracking-tight">Rechnung ansehen</h1>
        <p className="text-sm text-slate-500">
          XML einfügen/hochladen — oder ein <strong>ZUGFeRD-/Factur-X-PDF</strong>: Die eingebettete
          XML-Beilage wird automatisch extrahiert und als lesbares Dokument (offizieller
          XRechnung-Visualisierer) dargestellt. Das PDF selbst lässt sich daneben direkt ansehen.
        </p>

        <input
          ref={fileRef}
          type="file"
          accept=".xml,.pdf,text/xml,application/xml,application/pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFile(f);
          }}
        />
        <button
          onClick={() => fileRef.current?.click()}
          className="w-full rounded-xl border-2 border-dashed border-slate-300 bg-white px-4 py-8 text-sm font-medium text-slate-500 transition hover:border-blue-400 hover:text-blue-600"
        >
          XML- oder PDF-Datei auswählen …
        </button>
        {pdfName && (
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            PDF geladen: <span className="font-medium">{pdfName}</span>
            {attachmentName && (
              <> • XML-Beilage: <span className="font-mono">{attachmentName}</span></>
            )}
            <br />
            Hinweis: Die Validierung prüft gegen XRechnung — ZUGFeRD EXTENDED/EN-16931-Rechnungen
            können abweichende Regelbefunde haben.
          </p>
        )}

        <textarea
          rows={10}
          placeholder={
            pdfUrl
              ? 'Die extrahierte Rechnungs-XML steht hier zur Prüfung/Bearbeitung.'
              : '… oder XML hier einfügen: <Invoice xmlns="urn:oasis:names:…"> …'
          }
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
          value={xmlInput}
          onChange={(e) => setXmlInput(e.target.value)}
        />

        <div className="flex gap-2">
          <button
            onClick={() => run('view')}
            disabled={!xmlInput.trim() || loading !== null}
            className="flex-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
          >
            {loading === 'view' ? 'Lade …' : 'Anzeigen'}
          </button>
          <button
            onClick={() => run('validate')}
            disabled={!xmlInput.trim() || loading !== null}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            {loading === 'validate' ? 'Prüfe …' : 'Nur validieren'}
          </button>
        </div>

        {/* Export: XML-Download, PDF-Druck und ZUGFeRD-PDF aus der aktuellen XML */}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={downloadXml}
            disabled={!xmlInput.trim() || loading !== null}
            className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
            title="Die aktuelle XML (auch die aus einem PDF extrahierte) als Datei speichern"
          >
            ⬇ XML herunterladen
          </button>
          <button
            onClick={printInvoice}
            disabled={!html || loading !== null || printing}
            className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 transition hover:bg-sky-100 disabled:opacity-50 disabled:cursor-not-allowed"
            title={
              html
                ? 'Die angezeigte Rechnung über den Druckdialog als PDF sichern („Als PDF speichern“) — für alle Formate (UBL + CII)'
                : 'Erst eine Rechnung laden und rendern'
            }
          >
            {printing ? 'Druckdialog offen …' : '🖨️ PDF exportieren'}
          </button>
          <button
            onClick={saveZugferdPdf}
            disabled={!xmlInput.trim() || loading !== null || !isCii}
            className="col-span-2 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50 disabled:cursor-not-allowed"
            title={
              isCii
                ? 'Rechnung als PDF/A-3-artiges PDF mit dieser XML als eingebetteter Beilage erzeugen (ZUGFeRD)'
                : 'Nur für CII (ZUGFeRD/Factur-X/XRechnung-CII) verfügbar — UBL kann nicht als ZUGFeRD-PDF gespeichert werden'
            }
          >
            {loading === 'pdf' ? 'PDF wird erzeugt …' : '📎 Als ZUGFeRD-PDF speichern (XML eingebettet)'}
          </button>
        </div>
        {xmlInput.trim() && !isCii && (
          <p className="text-xs text-slate-400">
            Hinweis: „Als ZUGFeRD-PDF speichern“ benötigt eine CII-Rechnung (ZUGFeRD/Factur-X). UBL-XRechnungen
            können über „PDF exportieren“ (Druckdialog) gedruckt werden.
          </p>
        )}

        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>
        )}
      </div>

      <div className="space-y-4 lg:col-span-2">
        {validation && <ValidationInline report={validation} />}

        {pdfUrl && (
          <div className="flex gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 text-sm font-medium">
            <button
              onClick={() => setTab('render')}
              className={`flex-1 rounded-md px-3 py-1.5 transition ${
                tab === 'render' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Rechnung (gerendert)
            </button>
            <button
              onClick={() => setTab('pdf')}
              className={`flex-1 rounded-md px-3 py-1.5 transition ${
                tab === 'pdf' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              PDF (Original)
            </button>
          </div>
        )}

        {tab === 'pdf' && pdfUrl ? (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <iframe
              title="PDF-Ansicht"
              src={pdfUrl}
              className="h-[80vh] w-full"
            />
          </section>
        ) : html ? (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <iframe
              title="Rechnungsansicht"
              srcDoc={html}
              sandbox="allow-same-origin"
              className="h-[80vh] w-full"
            />
          </section>
        ) : (
          <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-slate-300 text-sm text-slate-400">
            {loading === 'extract'
              ? 'PDF wird analysiert, XML-Beilage wird extrahiert …'
              : 'Hier erscheint die gerenderte Rechnung.'}
          </div>
        )}
      </div>
    </div>
  );
}

function ValidationInline({ report }: { report: ValidationReport }) {
  const ok = report.valid;
  return (
    <div
      className={`rounded-xl border p-4 text-sm ${
        ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'
      }`}
    >
      <p className="font-semibold">
        {ok ? '✓ Konformitätsprüfung bestanden (XSD + Schematron)' : '✗ Prüfung gefunden Verstöße'}
      </p>
      {(report.xsdIssues.length > 0 || report.schematronIssues.length > 0) && (
        <ul className="mt-2 max-h-40 list-inside list-disc space-y-1 overflow-y-auto text-xs">
          {report.xsdIssues.map((i, n) => (
            <li key={`x${n}`}>
              XSD: {i.message}
              {i.line ? ` (Zeile ${i.line})` : ''}
            </li>
          ))}
          {report.schematronIssues.map((i, n) => (
            <li key={`s${n}`}>{i.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
