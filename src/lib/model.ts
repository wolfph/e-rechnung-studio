import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Rechteinhaber-/Teilnehmerdaten                                      */
/* ------------------------------------------------------------------ */

export const partySchema = z.object({
  /** BT-27/BT-44 Name */
  name: z.string().min(1, 'Pflichtfeld'),
  /** BT-35/BT-50 Straße */
  street: z.string().min(1, 'Pflichtfeld'),
  /** BT-38/BT-54 PLZ */
  zip: z.string().min(1, 'Pflichtfeld'),
  /** BT-37/BT-53 Ort */
  city: z.string().min(1, 'Pflichtfeld'),
  /** BT-40/BT-55 ISO-3166-1 alpha-2 */
  countryCode: z
    .string()
    .length(2, 'ISO-Code, z. B. DE')
    .default('DE'),
  /** BT-31/BT-48 USt-IdNr. */
  vatId: z.string().min(1).optional(),
  /** BT-32/BT-50 Steuernummer (nur UBL/CII lokal) */
  taxNumber: z.string().optional(),
  /** BT-34/BT-49 ElectronicAddress, z. B. E-Mail */
  electronicAddress: z.string().optional(),
  /** BG-6 Telefon (Verkäufer) */
  telephone: z.string().optional(),
  /** BG-6 E-Mail (Kontakt) */
  email: z.string().optional(),
});

export type Party = z.infer<typeof partySchema>;

/* ------------------------------------------------------------------ */
/* Positionen                                                          */
/* ------------------------------------------------------------------ */

/** UN/ECE Recommendation 20, im EN-16931-Umfang üblich */
export const unitCodes = ['C62', 'HUR', 'DAY', 'KGM', 'LTR', 'MTR', 'MON', 'PCE', 'TNE'] as const;

/**
 * Positionsnachlass (BG-20, BT-136/139) oder Positionszuschlag (BG-21, BT-141/144).
 * Wird mit dem USt-Satz der Position verchnet.
 */
export const lineAdjustmentSchema = z.object({
  /** Betrag netto (BT-136 / BT-141) */
  amount: z.number(),
  /** Grund als Freitext (BT-139 / BT-144), optional */
  reason: z.string().optional(),
});

export type LineAdjustment = z.infer<typeof lineAdjustmentSchema>;

export const lineItemSchema = z.object({
  /** BT-154 Positionsnummer */
  lineId: z.string().default(''),
  /** BT-153 Bezeichnung */
  name: z.string().min(1, 'Pflichtfeld'),
  /** BT-154 Beschreibung */
  description: z.string().optional(),
  /** BT-129/BT-130 Menge */
  quantity: z.number(),
  /** BT-130 Einheit */
  unitCode: z.enum(unitCodes).default('C62'),
  /** BT-146 Einzelpreis (nett) */
  unitPrice: z.number(),
  /** BG-20 Positionsnachlass (wird von Menge × Einzelpreis abgezogen) */
  allowance: lineAdjustmentSchema.optional(),
  /** BG-21 Positionszuschlag (wird auf Menge × Einzelpreis aufgeschlagen) */
  charge: lineAdjustmentSchema.optional(),
  /** BT-151/BT-102 USt-Kategorie (UN/ECE 5305) */
  vatCategory: z.enum(['S', 'Z', 'E', 'AE', 'K', 'G', 'O', 'L', 'M']).default('S'),
  /** BT-152/BT-119 USt-Satz in % */
  vatRate: z.number().min(0).max(100).default(19),
});

export type LineItem = z.infer<typeof lineItemSchema>;

/** Positions-Nettobetrag (BT-131) = Menge × Einzelpreis − Nachlass + Zuschlag. */
export function lineNetAmount(line: LineItem): number {
  const base = round2(line.quantity * line.unitPrice);
  return round2(base - (line.allowance?.amount ?? 0) + (line.charge?.amount ?? 0));
}

/* ------------------------------------------------------------------ */
/* Rechnung                                                            */
/* ------------------------------------------------------------------ */

export const invoiceTypeCodes = ['380', '381', '384', '386'] as const;

export const invoiceSchema = z.object({
  /** BT-1 Rechnungsnummer */
  number: z.string().min(1, 'Pflichtfeld'),
  /** BT-2 Rechnungsdatum YYYY-MM-DD */
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Datum im Format YYYY-MM-DD'),
  /** BT-3 Rechungsart 380 Rechnung, 381 Gutschrift … */
  typeCode: z.enum(invoiceTypeCodes).default('380'),
  /** BT-5 Währung (ISO 4217) */
  currency: z.string().length(3).default('EUR'),
  /** BT-10 Leitweg-ID (XRechnung BR-DE-21, Pflicht) */
  buyerReference: z.string().min(1, 'Pflichtfeld (Leitweg-ID)'),
  /** BT-13 Bestellreferenz */
  orderReference: z.string().optional(),
  /** BT-22 Rechnungstext */
  note: z.string().optional(),
  /** BT-20 Zahlungsbedingungen (Text) */
  paymentTerms: z.string().optional(),
  /** BT-9 Fälligkeitsdatum */
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /** BT-72 Liefer-/Leistungsdatum */
  deliveryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  /** BT-84 IBAN des Zahlungsziels */
  iban: z.string().optional(),
  /** Ziel­format der XML */
  format: z.enum(['ubl-xrechnung', 'cii-zugferd']).default('ubl-xrechnung'),
  seller: partySchema,
  buyer: partySchema,
  lines: z.array(lineItemSchema).min(1, 'Mindestens eine Rechnungsposition'),
});

export type Invoice = z.infer<typeof invoiceSchema>;

/* ------------------------------------------------------------------ */
/* Berechnungen (eine Quelle der Wahrheit für Generator + UI)          */
/* ------------------------------------------------------------------ */

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface Totals {
  lineExtensionAmount: number; // BT-106 Basis
  taxExclusiveAmount: number; // BT-109
  taxBasisTotal: number; // = taxExclusive
  taxTotal: number; // BT-110
  grandTotal: number; // BT-112 TaxInclusive
  payableAmount: number; // BT-115
  taxBreakdown: { category: string; rate: number; taxableAmount: number; taxAmount: number }[];
}

export function computeTotals(invoice: Invoice): Totals {
  // BT-106 = Σ BT-131 (Positionen netto, jeweils inkl. Nachlass/Zuschlag)
  const lineExtensionAmount = round2(
    invoice.lines.reduce((s, l) => s + lineNetAmount(l), 0)
  );

  const grouped = new Map<string, { category: string; rate: number; taxableAmount: number }>();
  for (const line of invoice.lines) {
    // Nachlass/Zuschlag erbt den USt-Satz der Position
    const base = lineNetAmount(line);
    const key = `${line.vatCategory}@${line.vatRate}`;
    const entry = grouped.get(key);
    if (entry) entry.taxableAmount = round2(entry.taxableAmount + base);
    else grouped.set(key, { category: line.vatCategory, rate: line.vatRate, taxableAmount: base });
  }

  const taxBreakdown = [...grouped.values()].map((g) => ({
    category: g.category,
    rate: g.rate,
    taxableAmount: g.taxableAmount,
    taxAmount: round2((g.taxableAmount * g.rate) / 100),
  }));
  taxBreakdown.sort((a, b) => b.rate - a.rate);

  const taxTotal = round2(taxBreakdown.reduce((s, t) => s + t.taxAmount, 0));

  return {
    lineExtensionAmount,
    taxExclusiveAmount: lineExtensionAmount,
    taxBasisTotal: lineExtensionAmount,
    taxTotal,
    grandTotal: round2(lineExtensionAmount + taxTotal),
    payableAmount: round2(lineExtensionAmount + taxTotal),
    taxBreakdown,
  };
}
