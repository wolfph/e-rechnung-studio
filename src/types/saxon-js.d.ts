/** Minimale Typdeklaration für SaxonJS (nur der von uns genutzte Teil). */
declare module 'saxon-js' {
  interface TransformOptions {
    stylesheetInternal?: unknown;
    stylesheetLocation?: string;
    sourceText?: string;
    sourceLocation?: string;
    destination?: 'serialized' | 'document' | 'raw' | 'application';
    stylesheetParams?: Record<string, unknown>;
    stylesheetBaseURI?: string;
    [key: string]: unknown;
  }
  interface TransformResult {
    principalResult: unknown;
    [key: string]: unknown;
  }
  /**
   * Führt ein (SEF-)Stylesheet synchron aus. Der zweite Parameter 'sync'
   * liefert das Ergebnis direkt zurück.
   */
  export function transform(options: TransformOptions, mode: 'sync'): TransformResult;
  export function transform(options: TransformOptions, mode?: 'sync' | 'async'): Promise<TransformResult> | TransformResult;
}
