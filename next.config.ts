import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Beide Pakete sind native/CJS-Module und dürfen nicht gebündelt werden
  serverExternalPackages: ['saxon-js', 'xmllint-wasm'],
  // Schemas und Stylesheets müssen in API-Routen zur Laufzeit lesbar sein
  // (u. a. Vercel/standalone). Alle Routen, die schemas/ oder vendor/ lesen.
  outputFileTracingIncludes: {
    '/api/invoice': ['./schemas/xsd/**/*', './vendor/**/*'],
    '/api/validate': ['./schemas/xsd/**/*', './vendor/**/*'],
    '/api/batch-validate': ['./schemas/xsd/**/*', './vendor/**/*'],
    '/api/view': ['./vendor/**/*'],
    '/api/pdf': ['./vendor/**/*'],
    '/api/pdf-extract': ['./vendor/**/*'],
    '/api/zugferd-pdf': ['./vendor/**/*'],
    '/viewer': ['./vendor/**/*'],
  },
};

export default nextConfig;
