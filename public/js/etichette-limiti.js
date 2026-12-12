// Etichette dei tempi limite: accanto a PB e SB, su ogni tempo che rispetta un set di tempi limite pubblicato a
// cui l'admin ha dato un'etichetta (per esempio "Italiani", "Criteria", "Regionali"). Si calcolano qui dai
// limiti pubblicati, quindi valgono anche per i tempi nuotati prima che l'etichetta ci fosse.
import {
  api, conCache, esc, eNascosto,
} from './nucleo.js';
import { codici, valePerLimite } from './formato.js';

let conEtichetta = [];
// Record (sezione Record): tempo → etichette, solo con un abbinamento sicuro (stesso atleta, tempo, gara, vasca e
// data, deciso dal controllore). I tempi da record non ancora nella lista ufficiale sono "in attesa".
let perTempo = new Map();

export const SIGLA_RECORD = { mondiale: 'WR', europeo: 'ER', italiano: 'RI' };
const NOMI_CAT_RECORD = {
  cadetti: 'Cadetti', juniores: 'Juniores', ragazzi: 'Ragazzi', 'ragazzi-14': 'Ragazzi 14 anni',
};
/** Nome intero di un record (Appendice 7): "Record mondiale", "Record italiano Ragazzi"… */
export function nomeRecord(r) {
  if (r.tipo === 'mondiale') return 'Record mondiale';
  if (r.tipo === 'europeo') return 'Record europeo';
  return NOMI_CAT_RECORD[r.cat] ? `Record italiano ${NOMI_CAT_RECORD[r.cat]}` : 'Record italiano';
}
export const TESTO_ATTESA = 'Tempo da record · in attesa di omologazione';
const ORDINE_RECORD = (r) => ['mondiale', 'europeo', 'italiano'].indexOf(r.tipo) * 10 + (r.cat === 'assoluti' ? 0 : 1);
const chiaveTempo = (k, c, v, t, d) => `${k}|${c}|${Number(v)}|${Number(t)}|${d}`;

/** Le etichette dei record dal documento dei record (per i tempi delle gare e delle schede). */
export function impostaRecord(doc) {
  perTempo = new Map();
  const aggiungi = (x, e) => {
    if (!x.k || eNascosto(x.k)) return;
    const chiave = chiaveTempo(x.k, x.c, x.v, x.t, x.d);
    if (!perTempo.has(chiave)) perTempo.set(chiave, []);
    perTempo.get(chiave).push(e);
  };
  const ordinati = (elenco) => [...(elenco ?? [])].sort((a, b) => ORDINE_RECORD(a) - ORDINE_RECORD(b));
  for (const r of ordinati(doc?.r)) {
    if (!r.nascosto && !r.st) aggiungi(r, { corta: SIGLA_RECORD[r.tipo], lunga: nomeRecord(r), record: true, o: ORDINE_RECORD(r) });
  }
  // Un tempo troppo più veloce del record (più del 4%) è un errore nei dati della gara: niente etichetta.
  const recordDi = new Map((doc?.r ?? []).map((r) => [r.id, r.t]));
  for (const a of ordinati(doc?.attesa)) {
    if (recordDi.has(a.id) && Number(a.t) < Number(recordDi.get(a.id)) * 0.96) continue;
    aggiungi(a, { corta: SIGLA_RECORD[a.tipo], lunga: TESTO_ATTESA, record: true, attesa: true, o: ORDINE_RECORD(a) });
  }
}

/** Il documento dei record (in memoria per 10 minuti, con la copia sul telefono). */
export const leggiRecord = () => conCache('record', () => api.leggiRecord(), { durata: 600_000 });

/** Carica i limiti pubblicati (gli stessi della sezione Tempi limite, in memoria per 5 minuti) e i record. */
export async function preparaEtichette() {
  await Promise.all([
    (async () => {
      try {
        const limiti = await conCache('limiti', () => api.leggiLimitiPubblicati(), { durata: 300_000 });
        conEtichetta = (limiti ?? []).filter((l) => String(l.etichetta ?? '').trim());
      } catch { /* senza etichette */ }
    })(),
    (async () => {
      try {
        impostaRecord(await leggiRecord());
      } catch { /* senza record */ }
    })(),
  ]);
}

/** Etichette dei record di un tempo (k = chiave dell'atleta, d = data del tempo). */
export function etichetteRecord({
  k, c, v, t, d,
}) {
  if (!k || !c || !(t > 0) || !d || !perTempo.size) return [];
  const elenco = perTempo.get(chiaveTempo(k, c, v, t, d)) ?? [];
  // Un tempo già entrato nella lista non è più "in attesa".
  const ufficiali = new Set(elenco.filter((e) => !e.attesa).map((e) => e.corta));
  const viste = new Set();
  return elenco.filter((e) => {
    if (e.attesa && ufficiali.has(e.corta)) return false;
    const chiave = `${e.lunga}|${e.corta}`;
    if (viste.has(chiave)) return false;
    viste.add(chiave);
    return true;
  });
}

/** Colori a scelta dell'admin (diversi da quelli di PB, SB e "da staffetta"). */
export const COLORI_ETICHETTA = [['arancio', 'Arancio'], ['viola', 'Viola'], ['rosa', 'Rosa'], ['blu', 'Blu']];
const colore = (c) => (COLORI_ETICHETTA.some(([x]) => x === c) ? c : 'arancio');

/**
 * Le etichette di un tempo: quelle dei set della sua stagione e della sua vasca in cui il tempo è uguale o
 * migliore del limite dell'atleta (il più preciso: anno, poi categoria, poi "tutti"). I passaggi non valgono.
 * `d` è la data del tempo (per la stagione), `y` l'anno di nascita, `sx` il sesso.
 */
export function etichetteLimiti({
  t, c, v, sx, y, d, tp, k,
}) {
  // Prima i record (se ci sono), poi i limiti.
  const record = tp === 'p' ? [] : etichetteRecord({
    k, c, v, t, d,
  });
  return [...record, ...soloLimiti({
    t, c, v, sx, y, d, tp,
  })];
}

function soloLimiti({
  t, c, v, sx, y, d, tp,
}) {
  if (!conEtichetta.length || !(t > 0) || !c || !y || !d || !['M', 'F'].includes(sx) || tp === 'p') return [];
  const viste = new Map();
  for (const l of conEtichetta) {
    // Solo i tempi del periodo per qualificarsi (o, se non c'è, della stagione del set): i più vecchi non hanno l'etichetta.
    if (!valePerLimite(l, d) || Number(l.vasca) !== Number(v)) continue;
    const cod = codici(y, sx, l.st);
    const lim = [...[...cod].reverse(), '*'].map((x) => l.t?.[`${c}|${sx}|${x}`]).find(Boolean);
    const corta = String(l.etichetta).trim();
    if (lim && t <= lim && !viste.has(corta)) {
      viste.set(corta, { corta, lunga: String(l.etichettaLunga ?? '').trim() || l.nome || corta, colore: colore(l.colore) });
    }
  }
  return [...viste.values()];
}

/** HTML di un'etichetta: corta negli elenchi (come PB), intera dentro la scheda del tempo (come PERSONALE). */
export const htmlEtichetta = (e, { lunga = false } = {}) => {
  const classe = e.record ? `badge badge-record${e.attesa ? ' badge-attesa' : ''}` : `badge badge-limite colore-${esc(colore(e.colore))}`;
  return `<span class="${classe}"${lunga ? '' : ` title="${esc(e.lunga ?? '')}"`}>${esc(lunga ? (e.lunga ?? e.corta) : e.corta)}</span>`;
};
/** Negli elenchi una sigla una volta sola (es. "RI" assoluto e di categoria); dentro la scheda tutti i nomi. */
export const htmlEtichette = (elenco, opzioni = {}) => {
  const viste = new Set();
  return (elenco ?? []).filter((e) => {
    const chiave = opzioni.lunga ? `${e.lunga}|${e.corta}` : `${e.record ? 'r' : 'l'}|${e.corta}`;
    if (viste.has(chiave)) return false;
    viste.add(chiave);
    return true;
  }).map((e) => htmlEtichetta(e, opzioni)).join('');
};
