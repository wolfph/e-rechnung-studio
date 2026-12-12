/** Vom Frontend genutzte Typen für das Validierungsergebnis. */

export interface SchemaIssue {
  message: string;
  line?: string;
}

export interface ValidationReport {
  xsdValid: boolean;
  xsdIssues: SchemaIssue[];
  schematronValid: boolean;
  schematronIssues: SchemaIssue[];
  valid: boolean;
}
