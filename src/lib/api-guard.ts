/**
 * Schutz für die öffentlichen API-Routen: Größenlimit für Nutzdaten und
 * ein einfaches In-Memory-Rate-Limit (Sliding Window) pro IP.
 *
 * Das Rate-Limit ist pro Serverinstanz (bei Serverless pro Warm-Container)
 * und dient als Hauptschutz gegen versehentliche Missbrauchsschleifen; ein
 * ernsthaftes Ratenlimit gehört an den Reverse-Proxy/CDN davor.
 *
 * Die Client-IP wird aus X-Forwarded-For übernommen und ist nur dann
 * fälschungssicher, wenn die Plattform/der Proxy davor den Header überschreibt
 * (Vercel/Netlify/Cloudflare tun das). Hängt die App direkt im Internet,
 * kann ein Client den Header selbst setzen — dann gilt das Limit pro
 * angeblichem Absender, nicht pro echter IP.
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

/**
 * Liest den Request-Body als Bytes und bricht mit Fehler ab, sobald das Limit
 * überschritten wird — auch bei Chunked-Transfer ohne Content-Length, wo
 * bodySizeLimit() nicht greifen kann. So kann kein Request beliebig viel
 * Speicher belegen.
 */
export async function readBytesWithLimit(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; data: Uint8Array } | { ok: false; error: string }> {
  const preCheck = bodySizeLimit(request, maxBytes);
  if (preCheck) return { ok: false, error: preCheck };

  if (!request.body) return { ok: true, data: new Uint8Array(0) };

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      return {
        ok: false,
        error: `Nutzdaten zu groß — maximal ${Math.round(maxBytes / 1024 / 1024)} MB erlaubt.`,
      };
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(received);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return { ok: true, data: merged };
}

/** Liest den Request-Body als UTF-8-Text (mit Größenlimit, gestreamt). */
export async function readBodyWithLimit(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; data: string } | { ok: false; error: string }> {
  const bytes = await readBytesWithLimit(request, maxBytes);
  if (!bytes.ok) return bytes;
  return { ok: true, data: new TextDecoder().decode(bytes.data) };
}

/** readBodyWithLimit + JSON.parse, mit 400/413-Behandlung. */
export async function readJsonWithLimit<T>(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; data: T } | { ok: false; error: string; status: number }> {
  const body = await readBodyWithLimit(request, maxBytes);
  if (!body.ok) return { ok: false, error: body.error, status: 413 };
  try {
    return { ok: true, data: JSON.parse(body.data) as T };
  } catch {
    return { ok: false, error: 'Ungültiges JSON im Request-Body.', status: 400 };
  }
}
