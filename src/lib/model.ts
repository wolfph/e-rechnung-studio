import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* ISO-Codelisten (komplett, aktiv, Stand 2024)                        */
/* ------------------------------------------------------------------ */

/** ISO 4217 (aktive Codes, ohne Fonds-/Metall-Codes wie XAU) */
export const iso4217 = new Set(
  ('AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BOV BRL BSD BTN BWP BYN BZD '
    + 'CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL '
    + 'GHS GIP GMD GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW '
    + 'KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN '
    + 'NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL '
    + 'SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD USN UYI UYU UYW UZS VED VES '
    + 'VND VUV WST XAF XCD XOF XPF XSU XTS YER ZAR ZMW ZWL').split(/\s+/)
);

/** ISO 3166-1 alpha-2 (offiziell zugewiesene Codes) */
export const iso3166alpha2 = new Set(
  ('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW '
    + 'BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI '
    + 'FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN '
    + 'IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME '
    + 'MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF '
    + 'PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV '
    + 'SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE '
    + 'YT ZA ZM ZW').split(/\s+/)
);

/**
 * IBAN nach ISO 13616: Struktur + Mod-97-Prüfsumme. Leerzeichen werden
 * entfernt, Eingabe wird uppercased.
 */
export function normalizeIban(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  // Prüfziffer: die ersten vier Zeichen ans Ende, Buchstaben → Zahlen, mod 97 = 1
  const reordered = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of reordered) {
    const value = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const digit of value) {
      remainder = (remainder * 10 + Number(digit)) % 97;
    }
  }
  return remainder === 1;
}

/** Prüft ein ISO-Datum (YYYY-MM-DD) auf reale Gültigkeit (z. B. kein 2026-13-45). */
export function isValidIsoDate(raw: string): boolean {
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const [, y, mo, d] = m.map(Number) as unknown as number[];
  if (mo < 1 || mo > 12 || d < 1) return false;
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return d <= daysInMonth;
}

/* ------------------------------------------------------------------ */
/* Rechteinhaber-/Teilnehmerdaten                                      */
/* ------------------------------------------------------------------ */

/** ISO-3166-1 alpha-2, gemeinsam für BT-40/BT-55 und BT-80 (Lieferland) */
export const countryCodeSchema = z
  .string()
  .length(2, 'ISO-Code, z. B. DE')
  .transform((v) => v.toUpperCase())
  .refine((v) => iso3166alpha2.has(v), 'Kein gültiger ISO-3166-Ländercode');

export const partySchema = z.object({
  /** BT-27/BT-44 Name (juristischer Name) */
  name: z.string().min(1, 'Pflichtfeld'),
  /** BT-28/BT-45 Handelsname, falls abweichend vom juristischen Namen */
  tradeName: z.string().optional(),
  /** BT-35/BT-50 Straße */
  street: z.string().min(1, 'Pflichtfeld'),
  /** BT-38/BT-54 PLZ */
  zip: z.string().min(1, 'Pflichtfeld'),
  /** BT-37/BT-53 Ort */
  city: z.string().min(1, 'Pflichtfeld'),
  /** BT-40/BT-55 ISO-3166-1 alpha-2 */
  countryCode: countryCodeSchema
    .default('DE'),
  /** BT-31/BT-48 USt-IdNr. */
  vatId: z.string().min(1).optional(),
  /** BT-32/BT-50 Steuernummer (nur UBL/CII lokal) */
  taxNumber: z.string().optional(),
  /** BT-30/BT-47 Register-/Identifikationsnummer (PartyLegalEntity/CompanyID) */
  companyId: z.string().optional(),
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
export const lineAdjustmentSchema = z
  .object({
    /** Betrag netto (BT-136 / BT-141), nie negativ */
    amount: z
      .number()
      .min(0, 'Betrag darf nicht negativ sein (Nachlass/Zuschlag über den Typ unterscheiden)'),
    /** Grund als Freitext (BT-139 / BT-144) */
    reason: z.string().optional(),
    /** Grund als Code (BT-139 / BT-144, UNTDID 5189) */
    reasonCode: z.string().optional(),
  })
  .refine((a) => a.amount <= 0 || !!(a.reason?.trim() || a.reasonCode?.trim()), {
    message: 'Begründung (Text oder Code) ist Pflicht, sobald ein Betrag gesetzt ist',
    path: ['reason'],
  });

export type LineAdjustment = z.infer<typeof lineAdjustmentSchema>;

/** Bis zu 4 Nachkommastellen (EN 16931), mehr schlägt die Rundungsregeln. */
const max4Decimals = (label: string) =>
  z
    .number()
    .refine((v) => Math.abs(v * 10000 - Math.round(v * 10000)) < 1e-6, {
      message: `${label}: maximal 4 Nachkommastellen`,
    });

export const lineItemSchema = z
  .object({
    /** BT-126 Positionsnummer */
    lineId: z.string().default(''),
    /** BT-153 Bezeichnung */
    name: z.string().min(1, 'Pflichtfeld'),
    /** BT-154 Beschreibung */
    description: z.string().optional(),
    /** BT-129/BT-130 Menge */
    quantity: max4Decimals('Menge'),
    /** BT-130 Einheit */
    unitCode: z.enum(unitCodes).default('C62'),
    /** BT-146 Einzelpreis (nett) */
    unitPrice: max4Decimals('Einzelpreis'),
    /** BG-20 Positionsnachlass (wird von Menge × Einzelpreis abgezogen) */
    allowance: lineAdjustmentSchema.optional(),
    /** BG-21 Positionszuschlag (wird auf Menge × Einzelpreis aufgeschlagen) */
    charge: lineAdjustmentSchema.optional(),
    /** BT-151/BT-102 USt-Kategorie (UN/ECE 5305) */
    vatCategory: z.enum(['S', 'Z', 'E', 'AE', 'K', 'G', 'O', 'L', 'M']).default('S'),
    /** BT-152/BT-119 USt-Satz in % */
    vatRate: z.number().min(0).max(100).default(19),
    /** BT-121/BT-123 Befreiungsgrund (Text) — Pflicht bei E, AE, K, G, O */
    vatExemptionReason: z.string().optional(),
    /** BT-120/BT-122 Befreiungsgrund (Code) — Pflicht bei E, AE, K, G, O */
    vatExemptionReasonCode: z.string().optional(),
  })
  .superRefine((line, ctx) => {
    const cat = line.vatCategory;
    const rate = line.vatRate;
    const hasExemption = !!(
      line.vatExemptionReason?.trim() || line.vatExemptionReasonCode?.trim()
    );

    if ((cat === 'S' || cat === 'L' || cat === 'M') && rate <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['vatRate'],
        message: `Kategorie ${cat} erfordert einen Steuersatz größer 0`,
      });
    }
    if (cat === 'Z' && rate !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['vatRate'],
        message: 'Kategorie Z (Nullsteuersatz) erfordert den Satz 0',
      });
    }
    if ((cat === 'E' || cat === 'AE' || cat === 'K' || cat === 'G' || cat === 'O') && rate !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['vatRate'],
        message: `Kategorie ${cat} erfordert den Satz 0`,
      });
    }
    if ((cat === 'E' || cat === 'AE' || cat === 'K' || cat === 'G' || cat === 'O') && !hasExemption) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['vatExemptionReason'],
        message: `Kategorie ${cat} erfordert einen Befreiungsgrund (Text oder Code)`,
      });
    }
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

export const invoiceSchema = z
  .object({
    /** BT-1 Rechnungsnummer */
    number: z.string().min(1, 'Pflichtfeld'),
    /** BT-2 Rechnungsdatum YYYY-MM-DD */
    issueDate: z
      .string()
      .refine(isValidIsoDate, 'Datum im Format YYYY-MM-DD (real gültig)'),
    /** BT-3 Rechungsart 380 Rechnung, 381 Gutschrift … */
    typeCode: z.enum(invoiceTypeCodes).default('380'),
    /** BT-5 Währung (ISO 4217) */
    currency: z
      .string()
      .length(3, 'ISO-4217-Code, z. B. EUR')
      .transform((v) => v.toUpperCase())
      .refine((v) => iso4217.has(v), 'Keine gültige ISO-4217-Währung')
      .default('EUR'),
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
      .refine((v) => !v || isValidIsoDate(v), 'Datum im Format YYYY-MM-DD (real gültig)')
      .optional(),
    /** BT-72 Liefer-/Leistungsdatum */
    deliveryDate: z
      .string()
      .refine((v) => !v || isValidIsoDate(v), 'Datum im Format YYYY-MM-DD (real gültig)')
      .optional(),
    /** BT-80 Lieferland (Pflicht bei Kategorie K, BR-IC-12) */
    shipToCountryCode: countryCodeSchema.optional(),
    /** BT-78 Liefer-PLZ (Pflicht, wenn die Lieferadresse übermittelt wird, BR-DE-11) */
    shipToZip: z.string().optional(),
    /** BT-77 Lieferort (Pflicht, wenn die Lieferadresse übermittelt wird, BR-DE-10) */
    shipToCity: z.string().optional(),
    /** BT-84 IBAN des Zahlungsziels (Pflicht: Zahlungsangaben sind BR-DE-1/BR-DE-23-ah) */
    iban: z
      .string()
      .min(1, 'IBAN ist Pflicht (Zahlungsangaben BR-DE-1)')
      .refine((v) => isValidIban(v), 'Ungültige IBAN (Format oder Prüfziffer)'),
    /** Ziel­format der XML */
    format: z.enum(['ubl-xrechnung', 'cii-zugferd']).default('ubl-xrechnung'),
    seller: partySchema,
    buyer: partySchema,
    lines: z.array(lineItemSchema).min(1, 'Mindestens eine Rechnungsposition'),
  })
  .superRefine((inv, ctx) => {
    const hasCategoryO = inv.lines.some((l) => l.vatCategory === 'O');
    // Umkehrung der Steuerschuldnerschaft (AE): USt-IdNr. des Käufers (BT-48) ist Pflicht
    for (const line of inv.lines) {
      if (line.vatCategory === 'AE' && !inv.buyer.vatId?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['buyer', 'vatId'],
          message:
            'Kategorie AE (Steuerschuldnerschaft des Leistungsempfängers) erfordert die USt-IdNr. des Käufers (BT-48)',
        });
      }
      // Innergemeinschaftliche Lieferung (K): Lieferdatum (BT-72) und
      // Lieferland (BT-80, BR-IC-12) sind Pflicht
      if (line.vatCategory === 'K') {
        if (!inv.deliveryDate) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['deliveryDate'],
            message:
              'Kategorie K (innergemeinschaftliche Lieferung) erfordert ein Lieferdatum (BT-72)',
          });
        }
        if (!inv.shipToCountryCode?.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['shipToCountryCode'],
            message:
              'Kategorie K (innergemeinschaftliche Lieferung) erfordert ein Lieferland (BT-80)',
          });
        }
        if (!inv.shipToZip?.trim() || !inv.shipToCity?.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['shipToCity'],
            message:
              'Bei übermittelter Lieferadresse sind PLZ (BT-78) und Ort (BT-77) Pflicht (BR-DE-10/11)',
          });
        }
      }
    }
    // Fälligkeitsdatum nicht vor Rechnungsdatum
    if (inv.dueDate && inv.dueDate < inv.issueDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dueDate'],
        message: 'Das Fälligkeitsdatum liegt vor dem Rechnungsdatum',
      });
    }
    // BR-CO-26: Der Verkäufer braucht mindestens eine Steuerkennung —
    // USt-IdNr. (BT-31) oder Register-/Identifikationsnummer (BT-30)
    if (!inv.seller.vatId?.trim() && !inv.seller.companyId?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['seller', 'companyId'],
        message:
          'Ohne USt-IdNr. bitte eine Register- bzw. Identifikationsnummer (BT-30) angeben',
      });
    }
    // Nicht steuerbare Umsätze (O): keine USt-IdNr. von Verkäufer oder Käufer
    // (BR-O-02: BT-31/BT-63/BT-48 dürfen nicht vorhanden sein)
    if (hasCategoryO) {
      if (inv.seller.vatId?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['seller', 'vatId'],
          message:
            'Kategorie O (nicht steuerbarer Umsatz) darf keine USt-IdNr. des Verkäufers enthalten (BR-O-02)',
        });
      }
      if (inv.buyer.vatId?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['buyer', 'vatId'],
          message:
            'Kategorie O (nicht steuerbarer Umsatz) darf keine USt-IdNr. des Käufers enthalten (BR-O-02)',
        });
      }
    }
  });

export type Invoice = z.infer<typeof invoiceSchema>;

/* ------------------------------------------------------------------ */
/* Berechnungen (eine Quelle der Wahrheit für Generator + UI)          */
/* ------------------------------------------------------------------ */

export function round2(n: number): number {
  // Kaufmännisch (weg von Null) mit Toleranz gegen Float-Fehler:
  // 3 × 3.335 = 10.005 liegt als 1000.49999…¢ vor und muss zu 10.01 werden;
  // −0.125 → −12.5¢ → −13¢ = −0.13.
  const scaled = n * 100;
  return Math.round(scaled + Math.sign(scaled) * 1e-6) / 100;
}

export interface Totals {
  lineExtensionAmount: number; // BT-106 Basis
  taxExclusiveAmount: number; // BT-109
  taxBasisTotal: number; // = taxExclusive
  taxTotal: number; // BT-110
  grandTotal: number; // BT-112 TaxInclusive
  payableAmount: number; // BT-115
  taxBreakdown: {
    category: string;
    rate: number;
    taxableAmount: number;
    taxAmount: number;
    exemptionReason?: string;
    exemptionReasonCode?: string;
  }[];
}

export function computeTotals(invoice: Invoice): Totals {
  // BT-106 = Σ BT-131 (Positionen netto, jeweils inkl. Nachlass/Zuschlag)
  const lineExtensionAmount = round2(
    invoice.lines.reduce((s, l) => s + lineNetAmount(l), 0)
  );

  const grouped = new Map<
    string,
    {
      category: string;
      rate: number;
      taxableAmount: number;
      exemptionReason?: string;
      exemptionReasonCode?: string;
    }
  >();
  for (const line of invoice.lines) {
    // Nachlass/Zuschlag erbt den USt-Satz der Position
    const base = lineNetAmount(line);
    // Nicht nur nach Kategorie+Satz gruppieren, sondern auch nach Befreiungsgrund:
    // Zwei steuerfreie Positionen mit unterschiedlichen Gründen (z. B. § 4 Nr. 8
    // vs. § 19 UStG) erzeugen getrennte Breakdowns, damit kein Grund verloren geht.
    const key = `${line.vatCategory}@${line.vatRate}@${line.vatExemptionReasonCode ?? ''}@${line.vatExemptionReason ?? ''}`;
    const entry = grouped.get(key);
    if (entry) {
      entry.taxableAmount = round2(entry.taxableAmount + base);
    } else {
      grouped.set(key, {
        category: line.vatCategory,
        rate: line.vatRate,
        taxableAmount: base,
        exemptionReason: line.vatExemptionReason,
        exemptionReasonCode: line.vatExemptionReasonCode,
      });
    }
  }

  const taxBreakdown = [...grouped.values()].map((g) => ({
    category: g.category,
    rate: g.rate,
    taxableAmount: g.taxableAmount,
    taxAmount: round2((g.taxableAmount * g.rate) / 100),
    exemptionReason: g.exemptionReason,
    exemptionReasonCode: g.exemptionReasonCode,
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
