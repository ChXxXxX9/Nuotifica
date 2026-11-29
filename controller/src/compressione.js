// Classifiche su richiesta (Realtime Database, cl/{id}) compresse: il Realtime Database non comprime le
// risposte, e una classifica intera pesava fino a 600 KB. Si scrive { agg, z }: `agg` resta in chiaro (l'app
// lo legge da solo per sapere se la classifica è cambiata), `z` è il resto del documento (righe, b, bd, p,
// parziale) in JSON, compresso con gzip e scritto in base64. L'app lo apre con public/js/scomprimi.js.
// Le classifiche scritte prima (con `righe` in chiaro) si leggono come sempre.
import zlib from 'node:zlib';

// Si comprime da questo momento: prima tutti devono avere l'app che le sa aprire (pubblicata il 29/11/2026;
// i telefoni la prendono alla prima o seconda apertura). Fino ad allora si scrivono come prima.
export const COMPRESSE_DAL = '2026-12-02T09:00:00+01:00';

/**
 * Documento della classifica da scrivere: { agg, z }. Gli errori ({ errore, agg }) restano come sono, e prima
 * di COMPRESSE_DAL tutto resta come prima.
 */
export function comprimiClassifica(doc, adesso = new Date().toISOString()) {
  if (!doc || doc.errore || Date.parse(adesso) < Date.parse(COMPRESSE_DAL)) return doc;
  const { agg, ...resto } = doc;
  const z = zlib.gzipSync(Buffer.from(JSON.stringify(resto), 'utf8'), { level: 9 }).toString('base64');
  return { agg, z };
}

/** Documento letto dal Realtime Database (compresso o no) → { agg, righe: "…~…", b, bd, p, parziale, errore }. */
export function apriClassifica(doc) {
  if (!doc || typeof doc.z !== 'string') return doc;
  const { z, ...resto } = doc;
  return { ...JSON.parse(zlib.gunzipSync(Buffer.from(z, 'base64')).toString('utf8')), ...resto };
}
