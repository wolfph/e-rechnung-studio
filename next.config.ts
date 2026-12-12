import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Beide Pakete sind native/CJS-Module und dürfen nicht gebündelt werden
  serverExternalPackages: ['saxon-js', 'xmllint-wasm'],
  // Schemas müssen in API-Routen zur Laufzeit lesbar sein (u. a. Vercel/standalone)
  outputFileTracingIncludes: {
    '/api/invoice': ['./schemas/xsd/**/*', './vendor/**/*'],
    '/api/validate': ['./schemas/xsd/**/*', './vendor/**/*'],
    '/api/view': ['./vendor/**/*'],
  },
};

export default nextConfig;
