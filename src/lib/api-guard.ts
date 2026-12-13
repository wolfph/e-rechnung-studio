/**
 * Schutz für die öffentlichen API-Routen: Größenlimit für Nutzdaten und
 * ein einfaches In-Memory-Rate-Limit (Sliding Window) pro IP.
 *
 * Das Rate-Limit ist pro Serverinstanz (bei Serverless pro Warm-Container)
 * und dient als Hauptschutz gegen versehentliche Missbrauchsschleifen;
 * ein ernsthaftes Ratenlimit gehört an den Reverse-Proxy/CDN davor.
 */

const hits = new Map<string, number[]>();

/**
 * Liefert eine Fehlermeldung, wenn das Limit überschritten ist, sonst null.
 * @param key    logischer Name der Route (z. B. 'validate')
 * @param limit  maximale Anzahl Anfragen
 * @param windowMs Zeitfenster in Millisekunden
 */
export function rateLimit(
  request: Request,
  key: string,
  limit: number,
  windowMs = 60_000
): string | null {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'local';
  const bucket = `${key}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(bucket) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    return `Zu viele Anfragen — maximal ${limit} pro ${Math.round(windowMs / 1000)} Sekunden.`;
  }
  recent.push(now);
  hits.set(bucket, recent);

  // Gelegenheits-Aufräumen, damit die Map nicht unbegrenzt wächst
  if (hits.size > 5000) {
    for (const [k, v] of hits) {
      if (v.every((t) => now - t > windowMs)) hits.delete(k);
    }
  }
  return null;
}

/** Liefert eine Fehlermeldung, wenn Content-Length das Limit übersteigt. */
export function bodySizeLimit(request: Request, maxBytes: number): string | null {
  const len = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(len) && len > maxBytes) {
    return `Nutzdaten zu groß — maximal ${Math.round(maxBytes / 1024 / 1024)} MB erlaubt.`;
  }
  return null;
}
