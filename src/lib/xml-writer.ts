/** Minimaler XML-Schreiber mit sauberer Einrückung und Escaping. */

/**
 * Entfernt Zeichen, die in XML 1.0 nicht erlaubt sind (z. B. Steuerzeichen
 * wie \x0B beim Kopieren aus PDFs/Word) — sonst „PCDATA invalid Char value 11“.
 * Erlaubt: \t \n \r, U+0020–U+D7FF, U+E000–U+FFFD, U+10000–U+10FFFF.
 */
export function stripInvalidXmlChars(value: string): string {
  return value.replace(
    /[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,
    ''
  );
}

export function esc(value: string): string {
  return stripInvalidXmlChars(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function fmt2(n: number): string {
  return n.toFixed(2);
}

/**
 * Menge und Einzelpreis: bis zu 4 Nachkommastellen, mindestens 2,
 * überflüssige Nullen werden entfernt (0.0125 → „0.0125", 8 → „8.00").
 * Verhindert PEPPOL-EN16931-R120 (Positionssumme ≠ Menge × Preis).
 */
export function fmtQty(n: number): string {
  const fixed = n.toFixed(4).replace(/(\.\d\d[1-9]?[1-9]?)0+$/, '$1');
  // garantiert mind. 2 Nachkommastellen behalten
  return fixed;
}

export class XmlWriter {
  private parts: string[] = [];
  private depth = 0;

  constructor(private indentSize = 2) {}

  declaration(encoding = 'UTF-8'): this {
    this.parts.push(`<?xml version="1.0" encoding="${encoding}"?>`);
    return this;
  }

  open(tag: string, attrs: Record<string, string> = {}): this {
    const a = Object.entries(attrs)
      .map(([k, v]) => ` ${k}="${esc(v)}"`)
      .join('');
    this.parts.push(`${this.pad()}<${tag}${a}>`);
    this.depth++;
    return this;
  }

  close(tag: string): this {
    this.depth--;
    this.parts.push(`${this.pad()}</${tag}>`);
    return this;
  }

  /** Element mit Textinhalt (leer: wird weggelassen, wenn undefined/null/'') */
  el(tag: string, value: string | number | undefined | null, attrs: Record<string, string> = {}): this {
    if (value === undefined || value === null || value === '') return this;
    const a = Object.entries(attrs)
      .map(([k, v]) => ` ${k}="${esc(v)}"`)
      .join('');
    this.parts.push(`${this.pad()}<${tag}${a}>${esc(String(value))}</${tag}>`);
    return this;
  }

  raw(text: string): this {
    this.parts.push(text);
    return this;
  }

  newline(): this {
    this.parts.push('\n');
    return this;
  }

  private pad(): string {
    return '\n' + ' '.repeat(this.depth * this.indentSize);
  }

  toString(): string {
    return this.parts.join('');
  }
}
