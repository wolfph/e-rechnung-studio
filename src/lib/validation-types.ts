/** Vom Frontend genutzte Typen für das Validierungsergebnis. */

export interface SchemaIssue {
  message: string;
  line?: string;
  /** Nur Schematron: Warnungen („soll"-Regeln) machen die Rechnung nicht ungültig. */
  severity?: 'error' | 'warning';
}

export interface ValidationReport {
  xsdValid: boolean;
  xsdIssues: SchemaIssue[];
  schematronValid: boolean;
  schematronIssues: SchemaIssue[];
  valid: boolean;
}

/** Ergebnis einer Datei in der Stapelprüfung. */
export interface BatchResultItem {
  /** Original-Dateiname wie hochgeladen. */
  filename: string;
  /** Dateigröße in Bytes. */
  size: number;
  /** Woher das XML stammt: direkt oder aus einer PDF extrahiert. */
  source: 'xml' | 'pdf';
  /** Datei-Status: konform, Fehler gefunden oder nicht prüfbar. */
  status: 'valid' | 'invalid' | 'error';
  /** Erkanntes Format (nur wenn lesbar). */
  format?: string;
  /** Name des eingebetteten XML-Anhangs (nur bei PDF-Quelle). */
  pdfAttachment?: string;
  /** Vollständiger Validierungsbericht (nur bei prüfbaren Dateien). */
  validation?: ValidationReport;
  /** Fehlermeldung, wenn die Datei nicht geprüft werden konnte. */
  error?: string;
}

/** Zusammenfassung einer Stapelprüfung. */
export interface BatchSummary {
  total: number;
  valid: number;
  invalid: number;
  errors: number;
}
