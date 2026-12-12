'use client';

import { useMemo } from 'react';

/**
 * Zeigt das vom offiziellen XRechnung-Viewer (XSLT) erzeugte HTML
 * sicher in einem isolierten iframe an.
 */
export default function InvoicePreview({ html }: { html: string }) {
  const srcDoc = useMemo(() => html, [html]);
  return (
    <iframe
      title="Rechnungsansicht"
      srcDoc={srcDoc}
      sandbox="allow-same-origin"
      className="h-[600px] w-full bg-white"
    />
  );
}
