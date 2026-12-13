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

export interface CreateResponse {
  xml: string;
  filename: string;
  validation: ValidationReport;
}

export async function createInvoice(invoice: unknown): Promise<CreateResponse> {
  const res = await fetch('/api/invoice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(invoice),
  });
  const data = await res.json();
  if (!res.ok) {
    const detail =
      Array.isArray(data?.issues) && data.issues.length > 0
        ? data.issues.map((i: { path: string; message: string }) => `${i.path}: ${i.message}`).join('; ')
        : data?.error;
    throw new Error(detail || `Serverfehler (${res.status})`);
  }
  return data as CreateResponse;
}
