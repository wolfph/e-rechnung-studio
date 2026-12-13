'use client';

import { useMemo, useState } from 'react';
import { invoiceSchema, computeTotals, lineNetAmount, unitCodes, type Invoice } from '@/lib/model';
import { sampleInvoice, emptyInvoice } from '@/lib/sample';
import { createInvoice } from './actions';
import type { ValidationReport } from '@/lib/validation-types';
import ValidationPanel from '@/components/validation-panel';
import InvoicePreview from '@/components/invoice-preview';

type FormErrors = Record<string, string[]>;

export default function CreatePage() {
  const [invoice, setInvoice] = useState<Invoice>(() => sampleInvoice());
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverIssues, setServerIssues] = useState<FormErrors>({});
  const [loading, setLoading] = useState(false);
  const [validation, setValidation] = useState<ValidationReport | null>(null);
  const [xmlResult, setXmlResult] = useState<string | null>(null);
  const [filename, setFilename] = useState<string>('');
  const [preview, setPreview] = useState<string | null>(null);

  const totals = useMemo(() => {
    try {
      return computeTotals(invoiceSchema.parse(invoice));
    } catch {
      return null;
    }
  }, [invoice]);

  const set = <K extends keyof Invoice>(key: K, value: Invoice[K]) =>
    setInvoice((inv) => ({ ...inv, [key]: value }));

  async function submit() {
    setServerIssues({});
    setValidation(null);
    setXmlResult(null);
    setPreview(null);

    const parsed = invoiceSchema.safeParse(invoice);
    if (!parsed.success) {
      const errs: FormErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.');
        (errs[key] ??= []).push(issue.message);
      }
      setErrors(errs);
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      const res = await createInvoice(parsed.data);
      setXmlResult(res.xml);
      setFilename(res.filename);
      setValidation(res.validation);
      if (res.validation?.valid) {
        const viewRes = await fetch('/api/view', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ xml: res.xml }),
        });
        if (viewRes.ok) {
          const data = await viewRes.json();
          setPreview(data.html);
        }
      }
    } catch (e) {
      setServerIssues({ server: [e instanceof Error ? e.message : 'Unbekannter Fehler'] });
    } finally {
      setLoading(false);
    }
  }

  function downloadXml() {
    if (!xmlResult) return;
    const blob = new Blob([xmlResult], { type: 'application/xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'rechnung.xml';
    a.click();
    URL.revokeObjectURL(url);
  }

  const [pdfLoading, setPdfLoading] = useState(false);

  async function downloadZugferdPdf() {
    setServerIssues({});
    const parsed = invoiceSchema.safeParse(invoice);
    if (!parsed.success) {
      submit(); // zeigt die Formularfehler
      return;
    }
    setPdfLoading(true);
    try {
      const res = await fetch('/api/pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      if (!res.ok) {
        const data = await res.json();
        const detail =
          Array.isArray(data?.validation?.xsdIssues) || Array.isArray(data?.validation?.schematronIssues)
            ? data.validation?.schematronIssues?.[0]?.message ?? data.validation?.xsdIssues?.[0]?.message
            : undefined;
        throw new Error(detail || data?.error || `Serverfehler (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${invoice.number || 'Rechnung'}_zugferd.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setServerIssues({ server: [e instanceof Error ? e.message : 'Unbekannter Fehler'] });
    } finally {
      setPdfLoading(false);
    }
  }

  return (
    <div className="grid gap-8 lg:grid-cols-3">
      {/* Formular */}
      <div className="space-y-6 lg:col-span-2">
        <h1 className="text-2xl font-bold tracking-tight">Rechnung erstellen</h1>

        {/* Eckdaten */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">
            Eckdaten
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Rechnungsnummer" path="number" errors={errors} required>
              <input className={inputCls} value={invoice.number} onChange={(e) => set('number', e.target.value)} />
            </Field>
            <Field label="Rechnungsdatum" path="issueDate" errors={errors} required>
              <input type="date" className={inputCls} value={invoice.issueDate} onChange={(e) => set('issueDate', e.target.value)} />
            </Field>
            <Field label="Art" path="typeCode" errors={errors}>
              <select className={inputCls} value={invoice.typeCode} onChange={(e) => set('typeCode', e.target.value as Invoice['typeCode'])}>
                <option value="380">Rechnung (380)</option>
                <option value="381">Gutschrift (381)</option>
              </select>
            </Field>
            <Field label="Fälligkeitsdatum" path="dueDate" errors={errors}>
              <input type="date" className={inputCls} value={invoice.dueDate ?? ''} onChange={(e) => set('dueDate', e.target.value)} />
            </Field>
            <Field label="Liefer-/Leistungsdatum" path="deliveryDate" errors={errors}>
              <input type="date" className={inputCls} value={invoice.deliveryDate ?? ''} onChange={(e) => set('deliveryDate', e.target.value)} />
            </Field>
            <Field label="Lieferland" path="shipToCountryCode" errors={errors} hint="BT-80 · Pflicht bei Kategorie K">
              <input className={inputCls} maxLength={2} placeholder="z. B. DE" value={invoice.shipToCountryCode ?? ''} onChange={(e) => set('shipToCountryCode', e.target.value.toUpperCase() || undefined)} />
            </Field>
            {(invoice.shipToCountryCode) && (
              <>
                <Field label="Liefer-PLZ" path="shipToZip" errors={errors} hint="BT-78">
                  <input className={inputCls} value={invoice.shipToZip ?? ''} onChange={(e) => set('shipToZip', e.target.value || undefined)} />
                </Field>
                <Field label="Lieferort" path="shipToCity" errors={errors} hint="BT-77">
                  <input className={inputCls} value={invoice.shipToCity ?? ''} onChange={(e) => set('shipToCity', e.target.value || undefined)} />
                </Field>
              </>
            )}
            <Field label="Zielformat" path="format" errors={errors}>
              <select className={inputCls} value={invoice.format} onChange={(e) => set('format', e.target.value as Invoice['format'])}>
                <option value="ubl-xrechnung">XRechnung 3.0 (UBL)</option>
                <option value="cii-zugferd">ZUGFeRD-XML (CII)</option>
              </select>
            </Field>
            <Field label="Leitweg-ID (BT-10)" path="buyerReference" errors={errors} required hint="Pflicht in XRechnung">
              <input className={inputCls} value={invoice.buyerReference} onChange={(e) => set('buyerReference', e.target.value)} />
            </Field>
            <Field label="Bestellreferenz" path="orderReference" errors={errors}>
              <input className={inputCls} value={invoice.orderReference ?? ''} onChange={(e) => set('orderReference', e.target.value)} />
            </Field>
            <Field label="IBAN" path="iban" errors={errors} required hint="BT-84">
              <input
                className={inputCls}
                placeholder="DE02 1203 0000 0000 2020 51"
                value={invoice.iban ?? ''}
                onChange={(e) => set('iban', e.target.value)}
              />
            </Field>
            <div className="sm:col-span-3">
              <Field label="Bemerkung" path="note" errors={errors}>
                <textarea rows={2} className={inputCls} value={invoice.note ?? ''} onChange={(e) => set('note', e.target.value)} />
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field label="Zahlungsbedingungen" path="paymentTerms" errors={errors}>
                <input className={inputCls} value={invoice.paymentTerms ?? ''} onChange={(e) => set('paymentTerms', e.target.value)} />
              </Field>
            </div>
          </div>
        </section>

        {/* Verkäufer/Käufer */}
        <div className="grid gap-6 md:grid-cols-2">
          <PartyCard
            title="Rechnungssteller"
            subtitle="BG-4"
            party={invoice.seller}
            withContact
            errors={errors}
            prefix="seller"
            onChange={(p) => set('seller', p)}
          />
          <PartyCard
            title="Rechnungsempfänger"
            subtitle="BG-7"
            party={invoice.buyer}
            withContact={false}
            errors={errors}
            prefix="buyer"
            onChange={(p) => set('buyer', p)}
          />
        </div>

        {/* Positionen */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Rechnungspositionen (BG-25)
            </h2>
            <button
              type="button"
              onClick={() =>
                setInvoice((inv) => ({
                  ...inv,
                  lines: [
                    ...inv.lines,
                    {
                      lineId: String(inv.lines.length + 1),
                      name: '',
                      description: '',
                      quantity: 1,
                      unitCode: 'C62',
                      unitPrice: 0,
                      vatCategory: 'S',
                      vatRate: 19,
                    },
                  ],
                }))
              }
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-blue-700"
            >
              + Position
            </button>
          </div>
          {errors['lines'] && <ErrorText messages={errors['lines']} />}
          <div className="space-y-4">
            {invoice.lines.map((line, idx) => {
              const setLine = (patch: Partial<Invoice['lines'][number]>) =>
                setInvoice((inv) => ({
                  ...inv,
                  lines: inv.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)),
                }));
              return (
                <div key={idx} className="rounded-lg border border-slate-200 p-4">
                  <div className="grid gap-3 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <Field label="Bezeichnung" path={`lines.${idx}.name`} errors={errors} required>
                        <input className={inputCls} value={line.name} onChange={(e) => setLine({ name: e.target.value })} />
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field label="Menge" path={`lines.${idx}.quantity`} errors={errors} required>
                        <input type="number" step="0.0001" min="0" className={inputCls} value={line.quantity} onChange={(e) => setLine({ quantity: Number(e.target.value) })} />
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field label="Einheit" path={`lines.${idx}.unitCode`} errors={errors}>
                        <select className={inputCls} value={line.unitCode} onChange={(e) => setLine({ unitCode: e.target.value as Invoice['lines'][number]['unitCode'] })}>
                          {unitCodes.map((u) => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field label="Einzelpreis" path={`lines.${idx}.unitPrice`} errors={errors} required>
                        <input type="number" step="0.0001" min="0" className={inputCls} value={line.unitPrice} onChange={(e) => setLine({ unitPrice: Number(e.target.value) })} />
                      </Field>
                    </div>
                    <div className="sm:col-span-1 flex items-end">
                      <button
                        type="button"
                        onClick={() => setInvoice((inv) => ({ ...inv, lines: inv.lines.filter((_, i) => i !== idx) }))}
                        className="mb-0.5 h-9 w-full rounded-lg border border-slate-200 text-slate-400 transition hover:border-red-300 hover:text-red-500"
                        title="Position entfernen"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="sm:col-span-8">
                      <Field label="Beschreibung (optional)" path={`lines.${idx}.description`} errors={errors}>
                        <input className={inputCls} value={line.description ?? ''} onChange={(e) => setLine({ description: e.target.value })} />
                      </Field>
                    </div>
                    <div className="sm:col-span-4">
                      <Field label="USt" path={`lines.${idx}.vatRate`} errors={errors}>
                        <div className="flex gap-2">
                          <select className={inputCls} value={line.vatRate} onChange={(e) => setLine({ vatRate: Number(e.target.value) })}>
                            <option value="19">19 %</option>
                            <option value="7">7 %</option>
                            <option value="0">0 %</option>
                          </select>
                          <select
                            className={inputCls}
                            value={line.vatCategory}
                            onChange={(e) => {
                              const cat = e.target.value as Invoice['lines'][number]['vatCategory'];
                              // Nur S/L/M haben einen positiven Satz — alle anderen
                              // Kategorien (Z, E, AE, K, G, O) verlangen den Satz 0
                              setLine({
                                vatCategory: cat,
                                ...(cat === 'S' || cat === 'L' || cat === 'M'
                                  ? line.vatRate === 0
                                    ? { vatRate: 19 }
                                    : {}
                                  : { vatRate: 0 }),
                              });
                            }}
                          >
                            <option value="S">S (Normalsatz)</option>
                            <option value="AE">AE (Reverse Charge)</option>
                            <option value="Z">Z (Nullsatz)</option>
                            <option value="E">E (befreit)</option>
                            <option value="K">K (innergem.)</option>
                            <option value="G">G (Export)</option>
                            <option value="O">O (nicht steuerbar)</option>
                          </select>
                        </div>
                      </Field>
                    </div>
                    {['E', 'AE', 'K', 'G', 'O'].includes(line.vatCategory) && (
                      <>
                        <div className="sm:col-span-4">
                          <Field
                            label="Befreiungsgrund"
                            path={`lines.${idx}.vatExemptionReason`}
                            errors={errors}
                            hint="BT-121"
                            required
                          >
                            <input
                              className={inputCls}
                              placeholder="z. B. Steuerschuldnerschaft des Leistungsempfängers"
                              value={line.vatExemptionReason ?? ''}
                              onChange={(e) =>
                                setLine({ vatExemptionReason: e.target.value || undefined })
                              }
                            />
                          </Field>
                        </div>
                        <div className="sm:col-span-2">
                          <Field
                            label="Befreiungscode"
                            path={`lines.${idx}.vatExemptionReasonCode`}
                            errors={errors}
                            hint="BT-120"
                          >
                            <input
                              className={inputCls}
                              placeholder="optional, z. B. VATEX"
                              value={line.vatExemptionReasonCode ?? ''}
                              onChange={(e) =>
                                setLine({ vatExemptionReasonCode: e.target.value || undefined })
                              }
                            />
                          </Field>
                        </div>
                      </>
                    )}
                    {/* BG-20/BG-21: Positionsnachlass und -zuschlag */}
                    <div className="sm:col-span-2">
                      <Field label="Nachlass (netto)" path={`lines.${idx}.allowance.amount`} errors={errors}>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className={inputCls}
                          placeholder="0,00"
                          value={line.allowance?.amount ?? ''}
                          onChange={(e) =>
                            setLine({
                              allowance:
                                e.target.value === ''
                                  ? undefined
                                  : { amount: Number(e.target.value), reason: line.allowance?.reason },
                            })
                          }
                        />
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field label="Nachlass-Grund" path={`lines.${idx}.allowance.reason`} errors={errors}>
                        <input
                          className={inputCls}
                          placeholder="z. B. Treuerabatt"
                          value={line.allowance?.reason ?? ''}
                          onChange={(e) =>
                            setLine({
                              allowance: line.allowance
                                ? { ...line.allowance, reason: e.target.value || undefined }
                                : undefined,
                            })
                          }
                        />
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field label="Zuschlag (netto)" path={`lines.${idx}.charge.amount`} errors={errors}>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          className={inputCls}
                          placeholder="0,00"
                          value={line.charge?.amount ?? ''}
                          onChange={(e) =>
                            setLine({
                              charge:
                                e.target.value === ''
                                  ? undefined
                                  : { amount: Number(e.target.value), reason: line.charge?.reason },
                            })
                          }
                        />
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field label="Zuschlag-Grund" path={`lines.${idx}.charge.reason`} errors={errors}>
                        <input
                          className={inputCls}
                          placeholder="z. B. Express-Zuschlag"
                          value={line.charge?.reason ?? ''}
                          onChange={(e) =>
                            setLine({
                              charge: line.charge
                                ? { ...line.charge, reason: e.target.value || undefined }
                                : undefined,
                            })
                          }
                        />
                      </Field>
                    </div>
                  </div>
                  <p className="mt-2 text-right text-sm text-slate-500">
                    Positionsbetrag (netto): <span className="font-semibold text-slate-800">{fmt(lineNetAmount(line))} {invoice.currency}</span>
                    {(line.allowance || line.charge) && (
                      <span className="ml-2 text-slate-400">· Menge × Preis: {fmt(line.quantity * line.unitPrice)} {invoice.currency}</span>
                    )}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Seitenleiste */}
      <div className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-500">
            Zusammenfassung
          </h2>
          {totals ? (
            <table className="w-full text-sm">
              <tbody>
                <Row label="Nettosumme (BT-106)" value={`${fmt(totals.lineExtensionAmount)} ${invoice.currency}`} />
                <Row label="USt (BT-110)" value={`${fmt(totals.taxTotal)} ${invoice.currency}`} />
                {totals.taxBreakdown.map((t) => (
                  <Row key={`${t.category}@${t.rate}`} label={`↳ ${t.category} ${t.rate} %`} value={`${fmt(t.taxAmount)} ${invoice.currency}`} subtle />
                ))}
                <tr className="border-t border-slate-200">
                  <td className="py-2 font-semibold">Gesamt (BT-115)</td>
                  <td className="py-2 text-right font-bold">{fmt(totals.payableAmount)} {invoice.currency}</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-slate-400">Eingaben prüfen, um Summen zu berechnen.</p>
          )}

          <div className="mt-5 flex gap-2">
            <button
              onClick={submit}
              disabled={loading}
              className="flex-1 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
            >
              {loading ? 'Erzeuge …' : 'XML erzeugen & validieren'}
            </button>
            <button
              onClick={() => setInvoice(sampleInvoice())}
              className="rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50"
              title="Beispieldaten laden"
            >
              Beispiel
            </button>
            <button
              onClick={() => setInvoice(emptyInvoice())}
              className="rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-600 transition hover:bg-slate-50"
              title="Formular leeren"
            >
              Leeren
            </button>
          </div>
          {xmlResult && (
            <button
              onClick={downloadXml}
              className="mt-2 w-full rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100"
            >
              ⬇ {filename} herunterladen
            </button>
          )}
          <button
            onClick={downloadZugferdPdf}
            disabled={loading || pdfLoading}
            className="mt-2 w-full rounded-lg border border-indigo-300 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
            title="Rechnung als PDF mit eingebetteter ZUGFeRD-2.x-XML (Factur-X) erzeugen"
          >
            {pdfLoading ? 'PDF wird erzeugt …' : '📄 ZUGFeRD-PDF erzeugen (XML eingebettet)'}
          </button>
          {Object.entries(serverIssues).map(([k, msgs]) => (
            <ErrorText key={k} messages={msgs} />
          ))}
        </section>

        {validation && <ValidationPanel report={validation} />}

        {preview && (
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <h2 className="border-b border-slate-200 px-5 py-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
              Vorschau (offizieller XRechnung-Viewer)
            </h2>
            <InvoicePreview html={preview} />
          </section>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bausteine                                                           */
/* ------------------------------------------------------------------ */

const inputCls =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100';

function fmt(n: number): string {
  return n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function Row({ label, value, subtle }: { label: string; value: string; subtle?: boolean }) {
  return (
    <tr className={subtle ? 'text-xs text-slate-400' : ''}>
      <td className="py-1">{label}</td>
      <td className="py-1 text-right tabular-nums">{value}</td>
    </tr>
  );
}

function ErrorText({ messages }: { messages: string[] }) {
  return (
    <p className="mt-1 text-xs text-red-600">
      {messages.join(' · ')}
    </p>
  );
}

function Field({
  label,
  path,
  errors,
  required,
  hint,
  children,
}: {
  label: string;
  path: string;
  errors: FormErrors;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600">
        {label}
        {required && <span className="text-red-400"> *</span>}
        {hint && <span className="ml-1 text-slate-400">({hint})</span>}
      </span>
      {children}
      {errors[path] && <ErrorText messages={errors[path]} />}
    </label>
  );
}

function PartyCard({
  title,
  subtitle,
  party,
  withContact,
  errors,
  prefix,
  onChange,
}: {
  title: string;
  subtitle: string;
  party: Invoice['seller'];
  withContact: boolean;
  errors: FormErrors;
  prefix: string;
  onChange: (p: Invoice['seller']) => void;
}) {
  const set = (patch: Partial<Invoice['seller']>) => onChange({ ...party, ...patch });
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-500">
        {title} <span className="ml-1 font-normal normal-case text-slate-400">{subtitle}</span>
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Name" path={`${prefix}.name`} errors={errors} required hint="BT-27/44">
            <input className={inputCls} value={party.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Handelsname (optional)" path={`${prefix}.tradeName`} errors={errors} hint="BT-28/45">
            <input
              className={inputCls}
              placeholder="falls abweichend vom Namen"
              value={party.tradeName ?? ''}
              onChange={(e) => set({ tradeName: e.target.value || undefined })}
            />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Straße" path={`${prefix}.street`} errors={errors} required>
            <input className={inputCls} value={party.street} onChange={(e) => set({ street: e.target.value })} />
          </Field>
        </div>
        <Field label="PLZ" path={`${prefix}.zip`} errors={errors} required>
          <input className={inputCls} value={party.zip} onChange={(e) => set({ zip: e.target.value })} />
        </Field>
        <Field label="Ort" path={`${prefix}.city`} errors={errors} required>
          <input className={inputCls} value={party.city} onChange={(e) => set({ city: e.target.value })} />
        </Field>
        <Field label="Land" path={`${prefix}.countryCode`} errors={errors} required>
          <input className={inputCls} maxLength={2} value={party.countryCode} onChange={(e) => set({ countryCode: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="USt-IdNr." path={`${prefix}.vatId`} errors={errors} hint="BT-31/48">
          <input className={inputCls} value={party.vatId ?? ''} onChange={(e) => set({ vatId: e.target.value })} />
        </Field>
        <Field label="Steuernummer" path={`${prefix}.taxNumber`} errors={errors} hint="BT-32/50">
          <input className={inputCls} value={party.taxNumber ?? ''} onChange={(e) => set({ taxNumber: e.target.value || undefined })} />
        </Field>
        <Field
          label="Register-/Firmennummer"
          path={`${prefix}.companyId`}
          errors={errors}
          hint="BT-30/47"
        >
          <input
            className={inputCls}
            placeholder="Pflicht, wenn keine USt-IdNr."
            value={party.companyId ?? ''}
            onChange={(e) => set({ companyId: e.target.value || undefined })}
          />
        </Field>
        {withContact ? (
          <>
            <Field label="Telefon" path={`${prefix}.telephone`} errors={errors} hint="BT-42">
              <input className={inputCls} value={party.telephone ?? ''} onChange={(e) => set({ telephone: e.target.value })} />
            </Field>
            <Field label="Kontakt-E-Mail" path={`${prefix}.email`} errors={errors} hint="BT-43">
              <input className={inputCls} value={party.email ?? ''} onChange={(e) => set({ email: e.target.value })} />
            </Field>
          </>
        ) : null}
        <div className="sm:col-span-2">
          <Field label="Elektronische Adresse" path={`${prefix}.electronicAddress`} errors={errors} hint="BT-34/49">
            <input className={inputCls} value={party.electronicAddress ?? ''} onChange={(e) => set({ electronicAddress: e.target.value })} />
          </Field>
        </div>
      </div>
    </section>
  );
}
