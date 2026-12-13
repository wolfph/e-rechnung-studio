# E-Rechnung Studio

Webbasiertes Tool zum **Erstellen** und **Anzeigen** elektronischer Rechnungen:

- **XRechnung 3.0** als UBL 2.1 (`Invoice` / `CreditNote`)
- **ZUGFeRD-kompatibles CII** (`CrossIndustryInvoice`, EN 16931)
- **ZUGFeRD-PDF erzeugen**: Rechnung als PDF mit eingebetteter CII-XML-Beilage (`factur-x.xml`, AFRelationship `/Data`, ZUGFeRD-XMP)
- Konformitätsprüfung: **XML-Schema (XSD)** gegen UBL 2.1 / CII D16B und **zweistufiges Schematron** wie der KoSIT-Validator: zuerst die EN-16931-Kernregeln (CEN: BR-xx, BR-CO-xx, BR-S-xx …), dann die offiziellen KO-SIT-Regeln (XRechnung-CIUS + PEPPOL). „Soll"-Regeln und Hinweise werden als Warnungen ausgewiesen und machen die Rechnung nicht ungültig
- **Viewer**: rendert eine beliebige UBL-/CII-Rechnung mit dem offiziellen XRechnung-Visualisierer als lesbares HTML
- **PDF-Export der angezeigten Rechnung**: die gerenderte Ansicht öffnet den Druckdialog des Browsers („Als PDF speichern“) mit aufbereitetem Print-Layout (A4, ohne Navigationsmenü, keine zerrissenen Zeilen) — funktioniert für alle Formate, komplett im Browser
- **PDF-Viewer**: ZUGFeRD-/Factur-X-PDFs (PDF/A-3 mit eingebetteter XML-Beilage) hochladen — die Rechnungs-XML wird automatisch extrahiert; das PDF selbst lässt sich daneben in der Originalansicht ansehen
- **Stapelprüfung**: beliebig viele XML- und ZUGFeRD-PDF-Dateien gleichzeitig prüfen (Drag & Drop), mit Zusammenfassung, Detailfehlern pro Datei und CSV-Prüfbericht

## Quickstart

```bash
npm install
npm run dev        # http://localhost:3000
```

- **`/`** — Formular mit Live-Berechnung der Beträge; erzeugt XML, validiert (XSD + Schematron) und zeigt eine Vorschau
- **Steuerkategorien** S, Z, E, AE, K, G, O, L, M mit Zusatzpflichten-Prüfung im Modell: Befreiungsgrund (BT-120/121)
  bei E/AE/K/G/O, USt-IdNr. des Käufers bei AE (BT-48), Lieferdatum + Lieferadresse bei K (BT-72/77/78/80),
  keine USt-IdNr. bei O (BR-O-02); Mengen und Einzelpreise mit bis zu 4 Nachkommastellen
- **Positionsnachlässe/-zuschläge** (BG-20/BG-21): je Position optional Betrag + Grund; fließen in BT-131 (Position),
  BT-106 (Summe) und die USt-Aufschlüsselung ein — in UBL, CII, PDF-Druck und Rückparser
- **`/viewer`** — XML- oder PDF-Datei hochladen/einfügen → gerenderte Rechnung + Prüfbericht (+ PDF-Originalansicht)
- **Viewer-Export** — XML herunterladen; CII-Rechnungen als ZUGFeRD-PDF speichern (die Original-XML wird **unverändert**
  als Beilage eingebettet, kein Regenerieren — so lassen sich auch fremde ZUGFeRD-/Factur-X-Rechnungen zu einem
  PDF mit Beilage machen; UBL wird mit Hinweis abgelehnt)

Beim PDF-Upload werden die PDF-Objekte serverseitig geparst (`src/lib/pdf/extract.ts`):
EmbeddedFile-Streams und Filespec-Namen werden dekodiert (inkl. komprimierter Objekt-Streams
und indirekter `/EF`-Referenzen) und die Rechnungs-XML nach Dateiname/Format bevorzugt
(`factur-x.xml`, `zugferd-invoice.xml`, `xrechnung.xml`, …). ZUGFeRD 1.0 wird erkannt,
aber nicht gerendert (klare Fehlermeldung).

## Architektur

```
Formular (React, zod) ──JSON──▶ /api/invoice ──▶ Generator (UBL oder CII)
                                   │
                                   ├── XSD-Validierung  (xmllint-wasm, libxml2)
                                   └── Schematron       (SaxonJS + offizielle KO-SIT-SEFs)

XML hochladen ─▶ /api/view   ─▶ Format-Erkennung ─▶ Normalisierung (ubl/cii → XR-Modell)
                                                   └─▶ offizielles xrechnung-html.xsl → HTML (iframe)

ZUGFeRD-PDF ─▶ /api/pdf-extract ─▶ EmbeddedFile parsen (src/lib/pdf/extract.ts)
                                   └─▶ Rechnungs-XML → /api/view wie oben

Viewer-XML ─▶ /api/zugferd-pdf ─▶ CII-Rückparser ─▶ renderInvoicePdf ─▶ embedZugferd (Original-XML!) → Download

Formular ───▶ /api/pdf ─▶ CII-Generator ─┬─ renderInvoicePdf (Rechnungsdruck, pdf-lib)
                                          └─▶ embedZugferd (Anhang + AFRelationship + XMP) → PDF-Download
```

| Baustein | Ort |
|---|---|
| Datenmodell + Summenberechnung | `src/lib/model.ts` (zod) |
| UBL-Generator | `src/lib/generators/ubl.ts` |
| CII-Generator (ZUGFeRD-XML) | `src/lib/generators/cii.ts` |
| XSD-Validierung | `src/lib/validation/xsd.ts` |
| Schematron-Validierung (zweistufig) | `src/lib/validation/schematron.ts` |
| Viewer-Pipeline | `src/lib/viewer/render.ts` |
| PDF-XML-Extraktion | `src/lib/pdf/extract.ts` |
| CII-Rückparsen (XML → Modell) | `src/lib/parse/cii-parse.ts` |
| ZUGFeRD-PDF-Erzeugung | `src/lib/pdf/invoice-pdf.ts` (Rechnungsdruck, pdf-lib) + `src/lib/pdf/embed.ts` (XML-Beilage, AFRelationship, XMP) |
| API-Routen | `src/app/api/invoice · validate · batch-validate · view · pdf-extract · pdf · zugferd-pdf/route.ts` |
| Schema-Dateien | `schemas/xsd/ubl` (OASIS UBL 2.1), `schemas/xsd/cii` (CEFDigital D16B-Subset) |
| Vorkompilierte Stylesheets | `vendor/sef/*.sef.json` (relocatable), Quellen in `vendor/xsl` + `vendor/schematron` |

## Tests

```bash
npm run test:e2e        # Beispielrechnung → UBL+CII → XSD+Schematron → Viewer
npm run test:negative   # Verstöße werden erkannt, offizielle Testinstanz im Viewer
npm run test:ciiparse   # CII generieren → zurückparsen → alle Felder + Summen vergleichen
npm run test:model      # Modell-Validierungen: kaufmännische Rundung, IBAN (Mod-97), Daten, ISO-4217/3166
npm run test:zugferd    # ZUGFeRD-PDF erzeugen (CII + Rechnungsdruck) und per Extraktor zurücklesen
npm run test:pdf <pfad> # XML-Beilage aus einem ZUGFeRD-PDF extrahieren, z. B. aus den
                        # Test-PDFs des Mustangproject (github.com/ZUGFeRD/mustangproject)
```

Erwartet: `XSD OK | Schematron OK` für beide Formate.

## Datenqualität & Schutz

- **Eingabeprüfungen** (`src/lib/model.ts`): IBAN-Prüfziffer (Mod-97, Leerzeichen werden normalisiert),
  echte Kalenderdaten (statt nur Format-Regex), ISO-4217-Währungen und ISO-3166-Ländercodes
  (Eingaben werden auf Großschreibung normalisiert).
- **Pflichtangaben**: IBAN (BT-84) ist Pflicht (Zahlungsangaben BR-DE-1); der Verkäufer braucht
  mindestens USt-IdNr. (BT-31) oder Register-/Identifikationsnummer (BT-30, BR-CO-26); das
  Fälligkeitsdatum darf nicht vor dem Rechnungsdatum liegen.
- **Fälligkeitsdatum**: In UBL-Gutschriften (kein `DueDate`-Element) via
  `cac:PaymentMeans/cbc:PaymentDueDate`, in CII via `SpecifiedTradePaymentTerms` — auch ohne
  Zahlungsbedingungen-Freitext.
- **Rundung**: Kaufmännisch (weg von Null) mit Float-Toleranz; Summen aus den gerundeten
  Positionsbeträgen, Beträge mit 2, Mengen/Preise mit bis zu 4 Nachkommastellen.
- **API-Schutz** (`src/lib/api-guard.ts`): Body-Größenlimits (1–25 MB je Route), die auch bei
  Chunked-Transfer ohne Content-Length beim Streamen greifen, und In-Memory-Rate-Limits pro IP
  (z. B. 30 Req/Min für validate/view/invoice, 6/Min für die Stapelprüfung); die Stapelprüfung
  begrenzt außerdem Dateianzahl (50), Dateigröße (20 MB) und Gesamtgröße (100 MB) pro Lauf.
  Das Rate-Limit ist pro Serverinstanz; für ernsthafte Abwehr gehört es an den Reverse-Proxy/CDN.
- **CI**: GitHub Actions (`.github/workflows/ci.yml`) — `npm ci`, `tsc --noEmit`, ESLint, Build
  (alles mit Standard-Heap) und alle Testskripte bei jedem Push auf `main` und jedem PR.

## XRechnung-Version aktualisieren

1. Neues Bundle von <https://xeinkauf.de/xrechnung/versionen-und-bundles/> laden
2. `vendor/schematron/*.xsl` durch die vorkompilierten Schematron-Stylesheets ersetzen
   (EN-16931-Kernregeln: [ConnectingEurope/eInvoicing-EN16931](https://github.com/ConnectingEurope/eInvoicing-EN16931), XRechnung: KO-SIT)
3. `vendor/xsl` durch die aktuelle Visualisierung ersetzen (aus dem `xrechnung-visualization`-Repo)
4. `npm run sef` (kompiliert alle XSLTs mit `xslt3` zu relocatable-SEFs) und `CustomizationID` in
   `src/lib/generators/ubl.ts` / `cii.ts` anpassen

## Deployment

- **Docker**: `docker build -t e-rechnung-studio .` & `docker run -p 3000:3000 e-rechnung-studio`
- **Vercel/Netlify**: Repository direkt deployen; `outputFileTracingIncludes` in
  `next.config.ts` sorgt dafür, dass Schemas und SEFs mit in die Serverless-Funktion gepackt werden.
  Die XML-Generierung läuft serverseitig (Node-Runtime), es sind keine nativen Abhängigkeiten nötig
  (libxml2 als WASM, Saxon in JavaScript).

## Roadmap

- Vollständige **PDF/A-3-Konformität** der erzeugten ZUGFeRD-PDFs (OutputIntent mit ICC-Profil, getaggte Inhalte) + veraPDF-Prüfung — die Anhangstruktur (AF/Names/AFRelationship/XMP) ist bereits standardkonform
- Echter serverseitiger PDF-Export der angezeigten Rechnung als Dateidownload (statt Druckdialog), z. B. mit Puppeteer — der Browser-Export im Viewer ist bereits verfügbar

## Lizenz & Drittinhalte

Eigener Code: MIT (siehe [LICENSE](LICENSE)). Enthaltene Standardisierungs-Assets stammen aus
öffentlichen offiziellen Quellen und unterliegen deren Bedingungen:

- **Schematron/XSD-Referenzen & offizielle XSLT-Visualisierung**: [XRechnung-Leitfaden / xeinkauf.de](https://xeinkauf.de/) (KO-SIT-Bundle) bzw. [xrechnung-visualization](https://github.com/itplr-kosit/xrechnung-visualization)
- **EN-16931-Schematron-Kernregeln** (`vendor/schematron/EN16931-*.xslt`): [ConnectingEurope/eInvoicing-EN16931](https://github.com/ConnectingEurope/eInvoicing-EN16931) (Europäische Kommission)
- **ZUGFeRD-/Factur-X-Test-PDFs** (nur für lokale Tests, nicht im Repo): [mustangproject](https://github.com/ZUGFeRD/mustangproject)
