// Copie sul telefono dei documenti di Firestore, tenute da noi (Cache Storage) accanto a quelle del Realtime Database.
// Servono all'apertura: la memoria interna di Firestore risponde solo dopo che Firebase ha confermato l'accesso in
// rete (e, se è passata più di un'ora, dopo il rinnovo dei gettoni): fino a 2 secondi e più in cui l'app si vedeva ma
// ogni pagina restava su "Un attimo…". Queste rispondono subito; la versione fresca arriva dopo, come prima.

// (il service worker non la cancella; uscendo dall'account si cancella tutta)
export const COPIE = 'cloro-rtdb';
const MASSIMO = 400;

const chiave = (percorso) => `/copie/${percorso.map(encodeURIComponent).join('/')}`;

/** Le date di Firestore (Timestamp) diventano { '§t': [secondi, nanosecondi] }: così la copia è testo semplice. */
function codifica(v) {
  if (typeof v?.toDate === 'function') return { '§t': [v.seconds, v.nanoseconds] };
  if (Array.isArray(v)) return v.map(codifica);
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, codifica(x)]));
  }
  return v;
}

/** Il contrario: una data della copia si usa come un Timestamp (toDate, toMillis, seconds). */
function ripristina(k, v) {
  if (!Array.isArray(v?.['§t'])) return v;
  const [seconds, nanoseconds] = v['§t'];
  const ms = seconds * 1000 + Math.floor(nanoseconds / 1e6);
  return {
    seconds, nanoseconds, toDate: () => new Date(ms), toMillis: () => ms,
  };
}

export const inTesto = (dati) => JSON.stringify(codifica(dati));
export const daTesto = (testo) => JSON.parse(testo, ripristina);

/** La copia di un documento (o di un elenco): null se l'ultima volta il documento non esisteva, undefined se non c'è copia. */
export async function leggiCopia(percorso) {
  try {
    const r = await (await caches.open(COPIE)).match(chiave(percorso));
    return r ? daTesto(await r.text()) : undefined;
  } catch {
    return undefined;
  }
}

/** Salva la copia (null: il documento non esiste, e quello che c'era prima sparisce). Non dà mai errore. */
export async function salvaCopia(percorso, dati) {
  try {
    const cache = await caches.open(COPIE);
    await cache.put(chiave(percorso), new Response(inTesto(dati ?? null)));
  } catch { /* spazio finito o memoria non disponibile: si va avanti senza copia */ }
}

/** Si tengono le ultime copie lette (ogni lettura rimette la sua in fondo): le più vecchie si tolgono. */
export async function sfoltisciCopie() {
  try {
    const cache = await caches.open(COPIE);
    const chiavi = await cache.keys();
    await Promise.all(chiavi.slice(0, Math.max(0, chiavi.length - MASSIMO)).map((k) => cache.delete(k)));
  } catch { /* la prossima volta */ }
}

export const cancellaCopie = () => ('caches' in window ? caches.delete(COPIE).catch(() => {}) : Promise.resolve());
