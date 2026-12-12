/**
 * Extraktion der eingebetteten E-Rechnungs-XML (CII/UBL) aus einem PDF.
 *
 * ZUGFeRD 2.x / Factur-X / XRechnung als PDF/A-3 betten die Rechnungs-XML
 * als Dateianhang ein (Embedded File). Der Anhang heißt typischerweise
 * `factur-x.xml`, `zugferd-invoice.xml`, `xrechnung.xml` o. ä.
 *
 * Wir parsen die PDF-Objektstruktur bewusst selbst (statt pdf.js zu nutzen):
 *   - pdf.js' getAttachments() versagt bei mehreren gängigen Generator-Tools
 *     (WeasyPrint, ältere Mustang-Versionen), weil der Names-Tree
 *     uneinheitlich aufgebaut wird.
 *   - Die EmbeddedFile-Streams selbst sind immer Top-Level-Objekte
 *     (Streams dürfen nicht in ObjStm liegen) und daher zuverlässig findbar.
 *   - Die zugehörigen Dateinamen (Filespec) können in komprimierten
 *     Objekt-Streams (ObjStm) liegen — die dekomprimieren wir ebenfalls.
 */

import zlib from 'node:zlib';

export interface PdfAttachment {
  /** Dateiname aus der Filespec (ggf. geschätzt) */
  name: string;
  /** Rohbytes des Anhangs */
  data: Uint8Array;
}

export interface ExtractedInvoiceXml {
  /** Die als Text dekodierte Rechnungs-XML */
  xml: string;
  /** Name des Anhangs, aus dem sie stammt */
  attachmentName: string;
  /** Alle gefundenen Anhänge (Übersicht) */
  attachments: Array<{ name: string; size: number; looksLikeXml: boolean }>;
}

export class PdfExtractError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'INVALID_PDF'
      | 'NO_ATTACHMENTS'
      | 'NO_INVOICE_XML'
      | 'DECODE_FAILED'
  ) {
    super(message);
    this.name = 'PdfExtractError';
  }
}

/* ------------------------------------------------------------------ */
/* PDF-String-Literale                                                */
/* ------------------------------------------------------------------ */

/** String aus PDF-Literal/Hexstring: UTF-16BE erkennen und dekodieren. */
function decodeIfUtf16(rest: string): string {
  if (!/\x00/.test(rest)) return rest; // reine Einzelbytes (Latin-1)
  let out = '';
  for (let i = 0; i + 1 < rest.length; i += 2) {
    out += String.fromCharCode((rest.charCodeAt(i) << 8) | rest.charCodeAt(i + 1));
  }
  if (out.startsWith('\uFEFF')) out = out.slice(1);
  return out;
}

/** PDF-Literalstring "(...)" dekodieren (Escapes inkl. Oktal, UTF-16BE). */
function decodePdfLiteral(raw: string): string {
  const decoded: string[] = [];
  const push = (ch: string) => decoded.push(ch);
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      push(ch);
      continue;
    }
    const next = raw[++i];
    if (next === undefined) break;
    if (/[0-7]/.test(next)) {
      let oct = next;
      while (oct.length < 3 && /[0-7]/.test(raw[i + 1] ?? '')) oct += raw[++i];
      push(String.fromCharCode(parseInt(oct, 8)));
    } else {
      push({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[next] ?? next);
    }
  }
  return decodeIfUtf16(decoded.join(''));
}

/** PDF-Hexstring "<...>" dekodieren (UTF-16BE möglich). */
function decodePdfHex(raw: string): string {
  const hex = raw.replace(/[^0-9A-Fa-f]/g, '');
  const bytes: number[] = [];
  const pairs = hex.length % 2 === 1 ? hex.slice(0, -1) : hex; // ungerade Länge: Halbbyte auffüllen
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    bytes.push(parseInt(pairs.slice(i, i + 2), 16));
  }
  if (hex.length % 2 === 1) bytes.push(parseInt(hex.slice(-1) + '0', 16));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    // UTF-16BE: Paare → Codepoints
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  return bytes.map((b) => String.fromCharCode(b)).join('');
}

/** Dateinamen aus Filespec-Dict ziehen (/F, /UF; String oder Hexstring). */
function parseFilespecName(dict: string): string | undefined {
  for (const key of ['/UF', '/F']) {
    const m = dict.match(
      new RegExp(
        `${key}\\s*(?:\\((?:\\\\.|[^\\\\)])*\\)|<[^>]*>)`,
      ),
    );
    if (!m) continue;
    const token = m[0].slice(key.length).trim();
    if (token.startsWith('(')) return decodePdfLiteral(token.slice(1, -1));
    if (token.startsWith('<')) return decodePdfHex(token.slice(1, -1));
  }
  return undefined;
}

/** Alle im Dict referenzierten EmbeddedFile-Ziele (/EF-Dict oder /EF-Direktref). */
function embeddedFileRefs(dict: string): number[] {
  const targets: number[] = [];
  const ef = dict.match(/\/EF\s*(<<[\s\S]{0,200}?>>|\d+\s+\d+\s+R)/);
  if (!ef) return targets;
  if (ef[1].startsWith('<<')) {
    for (const ref of ef[1].matchAll(/\/\w+\s+(\d+)\s+\d+\s+R/g)) {
      targets.push(Number(ref[1]));
    }
  } else {
    // Direktreferenz: /EF 12 0 R — hier sind /F und /UF eigentlich nicht
    // erlaubt, kommt aber in der Praxis vor (mustangproject-Dikte).
    targets.push(Number(ef[1].match(/\d+/)![0]));
  }
  return targets;
}

/**
 * Filespec → EmbeddedFile-Objekt(n) zuordnen. Handle auch die
 * zweistufige Indirektion einiger Generatoren:
 *   Filespec --/EF N 0 R--> Zwischendict --/F M 0 R--> EmbeddedFile
 */
function registerFilespec(
  dict: string,
  filespecName: Map<number, string>,
  resolveDict?: (objNum: number) => string | undefined,
): void {
  const name = parseFilespecName(dict);
  if (!name) return;
  for (const target of embeddedFileRefs(dict)) {
    const targetDict = resolveDict?.(target);
    if (targetDict && targetDict.includes('/Filespec') === false) {
      // Zwischendict: Referenzen darin folgen (eine Ebene)
      for (const ref of targetDict.matchAll(/\/\w+\s+(\d+)\s+\d+\s+R/g)) {
        filespecName.set(Number(ref[1]), name);
      }
    }
    filespecName.set(target, name);
  }
}

/* ------------------------------------------------------------------ */
/* Objekt-Scan                                                        */
/* ------------------------------------------------------------------ */

function inflateTry(buf: Uint8Array): Buffer | null {
  try {
    return zlib.inflateSync(buf);
  } catch {}
  try {
    return zlib.inflateRawSync(buf);
  } catch {}
  return null;
}

interface StreamObj {
  objNum: number;
  dict: string;
  data: Uint8Array | null; // unkompriemt/entpackter Stream-Inhalt
}

/** Alle Top-Level-Streams extrahieren (FlateDecode entpackt). */
function collectStreams(buf: Buffer, s: string): Map<number, StreamObj> {
  const streams = new Map<number, StreamObj>();
  const re = /(\d+)\s+\d+\s+obj\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) {
    const objNum = Number(m[1]);
    const streamKw = s.indexOf('stream', m.index + m[0].length);
    const endObj = s.indexOf('endobj', m.index + m[0].length);
    if (endObj < 0) continue;
    const dictEnd =
      streamKw > 0 && streamKw < endObj ? streamKw : endObj;
    const dict = s.slice(m.index, dictEnd);
    if (!dict.includes('stream') && streamKw < 0) continue;
    if (streamKw < 0 || streamKw >= endObj) continue;

    // Stream-Daten: nach "stream" + EOL bis "endstream"
    const afterStream = streamKw + 6;
    const nlOffset = s.startsWith('\r\n', afterStream) ? 2 : s.startsWith('\n', afterStream) ? 1 : 0;
    const dataStart = afterStream + nlOffset;
    const remaining = buf.subarray(dataStart, endObj);
    let raw = remaining;
    const lastEnd = remaining.lastIndexOf('endstream');
    if (lastEnd > 0) raw = remaining.subarray(0, lastEnd);

    // /Length direkt auflösen, wenn möglich (exakter Zuschnitt);
    // indirekte Referenzen (/Length 20 0 R) ignorieren
    const lenMatch = dict.match(/\/Length\s+(\d+)\b(?!\s+\d+\s+R)/);
    if (lenMatch && Number(lenMatch[1]) <= raw.length) {
      raw = buf.subarray(dataStart, dataStart + Number(lenMatch[1]));
    }

    let data: Uint8Array = raw;
    if (dict.includes('/FlateDecode') || dict.includes('/Fl ')) {
      const inf = inflateTry(raw);
      if (inf) data = inf;
    }
    streams.set(objNum, { objNum, dict, data });
  }
  return streams;
}

/**
 * ObjStm-Streams dekomprimieren und die enthaltenen Objekt-"Dikte"
 * zurückgeben (Map objNum → Objekttext). Nötig, weil bei modernen PDFs
 * die Filespec-Dikte in komprimierten Objekt-Streams liegen.
 */
function expandObjStms(streams: Map<number, StreamObj>): Map<number, string> {
  const inline = new Map<number, string>();
  for (const st of streams.values()) {
    if (!/\/ObjStm/.test(st.dict) || !st.data) continue;
    const header = st.dict.match(/\/First\s+(\d+)/);
    const countMatch = st.dict.match(/\/N\s+(\d+)/);
    if (!header || !countMatch) continue;
    const first = Number(header[1]);
    const text = Buffer.from(st.data).toString('latin1');
    const pairs = [...text.matchAll(/(\d+)\s+\d+\s+(\d+)/g)];
    for (let i = 0; i < pairs.length; i++) {
      const objNum = Number(pairs[i][1]);
      const offset = Number(pairs[i][2]);
      const nextOffset = i + 1 < pairs.length ? Number(pairs[i + 1][2]) : null;
      const content = text.slice(
        first + offset,
        nextOffset !== null ? first + nextOffset : undefined,
      );
      inline.set(objNum, content);
    }
  }
  return inline;
}

/* ------------------------------------------------------------------ */
/* Heuristiken                                                        */
/* ------------------------------------------------------------------ */

const XML_ROOT_RE =
  /<\s*(?:[\w.-]+:)?(?:CrossIndustryInvoice|CrossIndustryDocument|Invoice|CreditNote)\b/i;
const RSM_RE = /rsm:CrossIndustryInvoice|<rsm:/i;

function utf8Decode(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function xmlScore(text: string): number {
  let score = 0;
  if (XML_ROOT_RE.test(text.slice(0, 2000))) score += 5;
  if (RSM_RE.test(text)) score += 3;
  if (/ubl:Invoice|<Invoice\b/i.test(text.slice(0, 2000))) score += 5;
  if (text.trimStart().startsWith('<')) score += 2;
  return score;
}

function nameScore(name: string): number {
  let score = 0;
  if (/factur.?x/i.test(name)) score += 4;
  if (/zugferd/i.test(name)) score += 4;
  if (/xrechnung/i.test(name)) score += 4;
  if (/invoice|rechnung/i.test(name)) score += 2;
  return score;
}

/* ------------------------------------------------------------------ */
/* Hauptfunktion                                                      */
/* ------------------------------------------------------------------ */

export function extractInvoiceXmlFromPdf(input: Uint8Array | Buffer): ExtractedInvoiceXml {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buf.length < 8 || !buf.subarray(0, 5).toString('latin1').startsWith('%PDF-')) {
    throw new PdfExtractError(
      'Die Datei ist kein PDF (falscher Dateianfang). Bitte eine PDF-Datei hochladen.',
      'INVALID_PDF',
    );
  }
  const s = buf.toString('latin1');

  // Alle Top-Level-Streams + komprimierte Objekt-Dikte einsammeln
  const streams = collectStreams(buf, s);
  const inlineDicts = expandObjStms(streams);

  // 1) Anhänge: EmbeddedFile-Streams
  const embedded = new Map<number, StreamObj>();
  for (const st of streams.values()) {
    if (st.data && /EmbeddedFile/.test(st.dict)) embedded.set(st.objNum, st);
  }

  // 2) Filespecs: Objektnummer → Dateiname (Top-Level und/oder in ObjStm)
  const filespecName = new Map<number, string>();
  // Dikte aller Top-Level-Objekte (für Direktreferenz-Auflösung)
  const topHeaders = new Map<number, string>();
  {
    const re = /(\d+)\s+\d+\s+obj\b/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s)) !== null) {
      const objNum = Number(m[1]);
      const streamKw = s.indexOf('stream', m.index + m[0].length);
      const endObj = s.indexOf('endobj', m.index + m[0].length);
      if (endObj < 0) continue;
      const dictEnd = streamKw > 0 && streamKw < endObj ? streamKw : endObj;
      topHeaders.set(objNum, s.slice(m.index, dictEnd));
    }
  }
  const resolveTopDict = (n: number): string | undefined => topHeaders.get(n);
  // Filespec-Objekte (Top-Level, Plaintext)
  for (const [, header] of topHeaders) {
    if (!header.includes('/Filespec')) continue;
    registerFilespec(header, filespecName, resolveTopDict);
  }
  // Filespecs in komprimierten Objekt-Streams
  for (const [, text] of inlineDicts) {
    if (!text.includes('/Filespec')) continue;
    registerFilespec(text, filespecName, resolveTopDict);
  }

  if (embedded.size === 0) {
    throw new PdfExtractError(
      'In diesem PDF wurde keine eingebettete Datei gefunden. ' +
        'Es handelt sich offenbar nicht um eine ZUGFeRD-/Factur-X-/XRechnung-PDF (PDF/A-3 mit XML-Beilage). ' +
        'Die Rechnung kann auch nicht aus dem sichtbaren Text zuverlässig rekonstruiert werden.',
      'NO_ATTACHMENTS',
    );
  }

  // 3) Zu Anhängen + Namen, XML-Kandidaten bewerten
  const candidates: Array<{ name: string; bytes: Uint8Array; score: number }> = [];
  for (const [objNum, st] of embedded) {
    const name = filespecName.get(objNum) ?? `embedded-${objNum}.xml`;
    const text = utf8Decode(st.data!);
    const score = xmlScore(text) + nameScore(name);
    candidates.push({ name, bytes: st.data!, score });
  }

  // Zusätzlich: Anhänge ohne /Type /EmbeddedFile-Kennzeichnung, die trotzdem XML sind
  // (einige Generatoren lassen die /Subtype weg) — nur wenn bislang nichts passt.
  if (candidates.every((c) => c.score < 5)) {
    for (const [objNum, st] of streams) {
      if (embedded.has(objNum) || !st.data) continue;
      const text = utf8Decode(st.data);
      if (!XML_ROOT_RE.test(text.slice(0, 2000)) && !RSM_RE.test(text)) continue;
      const name = filespecName.get(objNum) ?? `embedded-${objNum}.xml`;
      candidates.push({ name, bytes: st.data, score: xmlScore(text) + nameScore(name) });
    }
  }

  if (candidates.length === 0 || candidates.every((c) => c.score < 2)) {
    const names = candidates.map((c) => c.name).join(', ') || 'keine';
    throw new PdfExtractError(
      `Das PDF enthält zwar Anhänge (${names}), aber keine davon ist eine erkennbare ` +
        'E-Rechnungs-XML (CII CrossIndustryInvoice/CrossIndustryDocument oder UBL Invoice).',
      'NO_INVOICE_XML',
    );
  }

  candidates.sort((a, b) => b.score - a.score || b.bytes.length - a.bytes.length);
  const best = candidates[0];
  const xmlText = utf8Decode(best.bytes);
  if (!XML_ROOT_RE.test(xmlText.slice(0, 5000)) && !RSM_RE.test(xmlText)) {
    throw new PdfExtractError(
      'Der Anhänge im PDF konnte nicht als Rechnungs-XML dekodiert werden (nicht UTF-8/kein XML).',
      'DECODE_FAILED',
    );
  }

  return {
    xml: xmlText,
    attachmentName: best.name,
    attachments: candidates.map((c) => ({
      name: c.name,
      size: c.bytes.length,
      looksLikeXml: c.score >= 5,
    })),
  };
}
