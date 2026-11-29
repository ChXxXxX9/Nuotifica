// Tutta Italia, tutte le stagioni, nel Realtime Database (nessun limite di scritture al giorno).
// Per ogni stagione, vasca, sesso e gara si legge prima la graduatoria nazionale (una richiesta);
// solo se arriva al limite di righe si legge regione per regione. La regione di chi compare solo
// nella nazionale si ricava dalla sua società.
import { chiaveAtleta, oggiRoma } from './tempi.js';
import { stagione } from './gare.js';
import { indiceUnaVolta } from './indice-dati.js';
import { eNascosto, fuoriRicerca } from './nascosti.js';
import { punti } from './punti.js';
import { comeData } from './firestore.js';
import { chiaveSquadra } from './ricerca.js';
import {
  CODICI, TUTTE_LE_REGIONI, leggiGraduatoria, dividiNome, tempoValido, tipoTempo,
} from './graduatorie.js';
import {
  rigaInfo, rigaStagione, chiaviRicerca, rigaRicerca, rigaSquadra, riassuntoSquadra,
} from './dati-italia.js';

const LIMITE = 5000;
// Se la nazionale arriva quasi al limite potrebbe essere tagliata: allora si legge per regione.
const QUASI_PIENA = 4_900;
export const VASCHE = [[25, '1'], [50, '2']];

// Gare della federazione: numero interno -> nostro codice, imparato dalle righe individuali
// (ogni gara ha il suo numero: serve a dire da quale gara viene un passaggio).
export const ID_GARE = new Map();

/** Da quale gara viene un tempo preso a metà: per la prima frazione la staffetta, per il passaggio la gara lunga (se nota). */
export function origine(voce) {
  if (voce.tp === 'f') {
    const m = String(voce.c).match(/^(\d+)([A-Z]{2})$/);
    // La prima frazione di una mista è a dorso.
    return m ? `4x${m[1]}${m[2] === 'DO' ? 'MI' : m[2]}` : '';
  }
  return ID_GARE.get(voce.idg) ?? '';
}

/** Alla fine della lettura di una stagione: per ogni passaggio e frazione la gara di origine. */
export function risolviOrigini(atleti) {
  for (const a of atleti.values()) {
    for (const v of a.risultati) {
      if (!v.tp) continue;
      v.og = origine(v);
      if (!v.og) delete v.og;
      delete v.idg;
    }
  }
}

/**
 * Un passaggio (i 100 dentro un 200…) non vale come tempo: non entra nei risultati, ma si ricorda
 * (atleti.passaggi: chiave -> ["gara|vasca|tempo|data"]) per toglierlo dallo storico gara per gara,
 * dove la federazione non dice quali tempi sono passaggi.
 */
function ricordaPassaggio(atleti, r, { vasca, codice }) {
  const { cognome, nome } = dividiNome(r.nome);
  const k = chiaveAtleta(cognome, nome, r.anno);
  if (!k || eNascosto(k)) return;
  if (!atleti.passaggi) Object.defineProperty(atleti, 'passaggi', { value: new Map(), enumerable: false });
  if (!atleti.passaggi.has(k)) atleti.passaggi.set(k, new Set());
  atleti.passaggi.get(k).add(`${codice}|${vasca}|${r.ms}|${r.data ?? ''}`);
}

/** Aggiunge una riga di graduatoria agli atleti della stagione (stessa forma per Lazio e Italia). */
export function aggiungiRiga(atleti, r, {
  sesso, vasca, codice, st, reg = null,
}) {
  const tp = tipoTempo(r.turno);
  if (tp === 'p') {
    ricordaPassaggio(atleti, r, { vasca, codice });
    return;
  }
  if (!tempoValido(r.turno)) return;
  if (!tp && r.idGara) ID_GARE.set(r.idGara, codice);
  const { cognome, nome } = dividiNome(r.nome);
  const k = chiaveAtleta(cognome, nome, r.anno);
  // Chi ha chiesto di non comparire non si carica più.
  if (!k || eNascosto(k)) return;
  if (!atleti.has(k)) {
    atleti.set(k, {
      n: `${nome} ${cognome}`.trim(), y: r.anno, sx: sesso, societa: new Set(), fin: r.idAtleta, reg, risultati: [],
    });
  }
  const a = atleti.get(k);
  if (!a.reg && reg) a.reg = reg;
  r.societa.forEach((s) => a.societa.add(s));
  const voce = {
    i: `fg${r.idEvento ?? ''}-${codice}-${r.idTurno ?? ''}`,
    gn: r.luogo || 'Gara FIN',
    l: r.luogo,
    d: r.data ?? `${st}-12-31`,
    c: codice,
    v: vasca,
    t: r.ms,
    f: 1,
  };
  if (r.idEvento) voce.g = `n${r.idEvento}`;
  if (tp) {
    voce.tp = tp;
    if (r.idGara) voce.idg = r.idGara;
  }
  // La stessa riga letta due volte (nazionale e regione): una sola.
  if (a.risultati.some((x) => x.i === voce.i && x.t === voce.t && x.c === voce.c && x.v === voce.v)) return;
  const pt = punti(r.ms, codice, sesso, vasca, voce.d);
  if (pt) voce.pt = pt;
  a.risultati.push(voce);
}

const campi = (st, sesso, idVasca, codFin, reg, anni = null) => ({
  'solr[sesso]': sesso,
  'solr[id_lunghezza_vasca]': idVasca,
  'solr[kindtime]': '3',
  'solr[stagione]': String(st),
  'solr[codice_gara]': codFin.padStart(2, '0'),
  'solr[id_comitato]': reg,
  'solr[limit]': String(LIMITE),
  ...(anni ? { 'solr[dalyob]': String(anni.dal), 'solr[alyob]': String(anni.al) } : {}),
});

/** Anni di nascita, uno per uno dai più giovani (6 anni) ai 24 anni, poi tutti i più grandi insieme. */
export function fasceAnni(st) {
  const fasce = [];
  for (let y = Number(st) - 5; y >= Number(st) - 24; y--) fasce.push({ dal: y, al: y });
  fasce.push({ dal: 1900, al: Number(st) - 25 });
  return fasce;
}

/** Annate da rileggere nella nazionale: una per una fino ai 24 anni, i più grandi tutti insieme. */
export function fasceFuoriRegione(anni, st) {
  const limite = Number(st) - 25;
  const fasce = [...anni].filter((y) => y > limite).sort((a, b) => b - a).map((y) => ({ dal: y, al: y }));
  if ([...anni].some((y) => y <= limite)) fasce.push({ dal: 1900, al: limite });
  return fasce;
}

/**
 * Una stagione di tutta Italia. `regioniSquadre`: id squadra -> regione già nota (dalle stagioni lette prima).
 * Restituisce { atleti, richieste, errori }.
 */
export async function scaricaItalia({
  chiedi, st, log = console.log, regioniSquadre = {},
}) {
  const atleti = new Map();
  let richieste = 0;
  let errori = 0;
  const leggi = async (sesso, idVasca, codFin, reg, anni = null) => {
    try {
      const righe = leggiGraduatoria(await chiedi(campi(st, sesso, idVasca, codFin, reg, anni)));
      richieste++;
      return righe;
    } catch (e) {
      errori++;
      log(`Graduatoria ${st} ${CODICI[codFin]} ${sesso} (vasca ${idVasca}, regione ${reg || 'Italia'}${anni ? `, nati ${anni.dal}-${anni.al}` : ''}) non letta: ${e.message}`);
      return null;
    }
  };
  /** Una regione; se anche lei arriva al limite, anno di nascita per anno di nascita. */
  const leggiRegione = async (sesso, idVasca, codFin, reg) => {
    const righe = await leggi(sesso, idVasca, codFin, reg);
    if (!righe || righe.length < QUASI_PIENA) return righe ?? [];
    const tutte = [];
    for (const anni of fasceAnni(st)) tutte.push(...((await leggi(sesso, idVasca, codFin, reg, anni)) ?? []));
    return tutte;
  };
  // Gare con la nazionale piena e atleti visti nelle nazionali piene (chiave -> anno di nascita).
  const piene = [];
  const visteNazionali = new Map();
  for (const [vasca, idVasca] of VASCHE) {
    for (const sesso of ['M', 'F']) {
      for (const [codFin, codice] of Object.entries(CODICI)) {
        const nazionale = await leggi(sesso, idVasca, codFin, '');
        if (nazionale && nazionale.length < QUASI_PIENA) {
          for (const r of nazionale) {
            aggiungiRiga(atleti, r, {
              sesso, vasca, codice, st,
            });
          }
          continue;
        }
        // Troppe righe (o nazionale non letta): regione per regione. Le righe della nazionale (i primi 5000)
        // si tengono lo stesso: ci sono anche gli atleti di società che non stanno in nessun comitato
        // regionale (gruppi sportivi nazionali), che regione per regione non comparirebbero.
        for (const r of nazionale ?? []) {
          aggiungiRiga(atleti, r, {
            sesso, vasca, codice, st,
          });
          const { cognome, nome } = dividiNome(r.nome);
          const k = chiaveAtleta(cognome, nome, r.anno);
          if (k && r.anno) visteNazionali.set(k, Number(r.anno));
        }
        if (nazionale) piene.push({
          sesso, idVasca, codFin, codice, vasca,
        });
        for (const reg of TUTTE_LE_REGIONI) {
          for (const r of await leggiRegione(sesso, idVasca, codFin, reg)) {
            aggiungiRiga(atleti, r, {
              sesso, vasca, codice, st, reg,
            });
          }
        }
      }
    }
  }
  // Società che non stanno in nessun comitato regionale (gruppi sportivi nazionali): regione per regione
  // non compaiono, e nella nazionale piena ci sono solo i primi 5000. Per le gare piene si rilegge la
  // nazionale anno di nascita per anno di nascita, nelle annate dove ci sono atleti di queste società
  // (quelli delle nazionali piene rimasti senza regione). Chi c'è già non si raddoppia.
  const anniFuori = new Set([...visteNazionali].filter(([k]) => atleti.has(k) && !atleti.get(k).reg).map(([, anno]) => anno));
  const fasce = fasceFuoriRegione(anniFuori, st);
  for (const g of piene) {
    for (const anni of fasce) {
      const righe = await leggi(g.sesso, g.idVasca, g.codFin, '', anni);
      if (righe && righe.length >= QUASI_PIENA) log(`Graduatoria ${st} ${g.codice} ${g.sesso} vasca ${g.vasca}, nati ${anni.dal}-${anni.al}: ancora piena.`);
      for (const r of righe ?? []) {
        aggiungiRiga(atleti, r, {
          sesso: g.sesso, vasca: g.vasca, codice: g.codice, st,
        });
      }
    }
  }
  if (piene.length && fasce.length) log(`Italia ${st}: ${piene.length} gare piene rilette per ${fasce.length} annate (società fuori dai comitati regionali).`);
  completaRegioni(atleti, regioniSquadre);
  risolviOrigini(atleti);
  return { atleti, richieste, errori };
}

/** Chi non ha la regione la prende dalla società (regione della maggior parte dei suoi atleti). */
export function completaRegioni(atleti, regioniSquadre = {}) {
  const conti = new Map();
  for (const a of atleti.values()) {
    if (!a.reg) continue;
    for (const s of a.societa) {
      const id = chiaveSquadra(s);
      if (!conti.has(id)) conti.set(id, new Map());
      conti.get(id).set(a.reg, (conti.get(id).get(a.reg) ?? 0) + 1);
    }
  }
  const regioneDi = (id) => [...(conti.get(id) ?? [])].sort((x, y) => y[1] - x[1])[0]?.[0] ?? regioniSquadre[id] ?? null;
  for (const a of atleti.values()) {
    if (a.reg) continue;
    for (const s of a.societa) {
      const r = regioneDi(chiaveSquadra(s));
      if (r) {
        a.reg = r;
        break;
      }
    }
  }
}

/** Squadre della stagione: componenti e, per ogni gara, il miglior tempo di ognuno. */
export function squadreDellaStagione(atleti) {
  const perSquadra = new Map();
  for (const [k, a] of atleti) {
    for (const nome of a.societa) {
      const id = chiaveSquadra(nome);
      if (!perSquadra.has(id)) perSquadra.set(id, { n: nome, membri: new Map(), t: new Map(), regioni: new Map() });
      const sq = perSquadra.get(id);
      sq.membri.set(k, a);
      if (a.reg) sq.regioni.set(a.reg, (sq.regioni.get(a.reg) ?? 0) + 1);
      for (const v of a.risultati) {
        const kt = `${v.v}|${v.c}|${a.sx}`;
        if (!sq.t.has(kt)) sq.t.set(kt, new Map());
        const prima = sq.t.get(kt).get(k);
        if (!prima || v.t < prima.t) sq.t.get(kt).set(k, v);
      }
    }
  }
  for (const sq of perSquadra.values()) sq.reg = [...sq.regioni].sort((x, y) => y[1] - x[1])[0]?.[0] ?? '';
  return perSquadra;
}

/**
 * Le scritture per il Realtime Database di una stagione. `indice`: 'tutti' (stagione più recente: si
 * riscrive la voce di ricerca di tutti) oppure un Set di chiavi già presenti (si aggiungono solo le altre).
 */
export function vociStagione(atleti, st, { indice = 'tutti', squadre = squadreDellaStagione(atleti) } = {}) {
  const voci = {};
  for (const [k, a] of atleti) {
    const s = [...a.societa][0] ?? '';
    voci[`a/${k}/i`] = rigaInfo(a);
    if (a.fin) voci[`a/${k}/f`] = String(a.fin);
    voci[`a/${k}/s${st}`] = rigaStagione({ ...a, s });
    // (chi è in attesa di verifica di una richiesta privacy resta fuori dalla ricerca)
    if ((indice === 'tutti' || !indice.has(k)) && !fuoriRicerca(k)) {
      for (const chiave of chiaviRicerca(a.n)) voci[`c/${chiave}~${k}`] = rigaRicerca(k, { ...a, s });
    }
  }
  for (const [id, sq] of squadre) {
    voci[`sqs/${id}/s${st}`] = rigaSquadra(sq);
  }
  // Passaggi della stagione (non validi): si ricordano a parte; chi ha solo passaggi non ha tempi validi.
  for (const [k, lista] of atleti.passaggi ?? []) {
    voci[`a/${k}/x${st}`] = [...lista].join('~');
    if (!atleti.has(k)) voci[`a/${k}/s${st}`] = null;
  }
  return voci;
}

/**
 * Indice annata: per ogni vasca, gara, sesso e anno di nascita, la media dei 10 migliori d'Italia della stagione.
 * { "vasca|gara|sesso|anno": "media in ms|quanti" } (solo con almeno 3 atleti).
 */
export function annateStagione(atleti) {
  const gruppi = new Map();
  for (const a of atleti.values()) {
    if (!a.y) continue;
    const migliori = new Map();
    for (const v of a.risultati) {
      const k = `${v.v}|${v.c}`;
      if (!migliori.has(k) || v.t < migliori.get(k)) migliori.set(k, v.t);
    }
    for (const [k, t] of migliori) {
      const g = `${k}|${a.sx}|${a.y}`;
      if (!gruppi.has(g)) gruppi.set(g, []);
      gruppi.get(g).push(t);
    }
  }
  const annate = {};
  for (const [g, tempi] of gruppi) {
    if (tempi.length < 3) continue;
    const primi = tempi.sort((x, y) => x - y).slice(0, 10);
    annate[g] = `${Math.round(primi.reduce((x, t) => x + t, 0) / primi.length)}|${primi.length}`;
  }
  return annate;
}

/** Aggiorna l'elenco delle squadre per l'app (un documento Firestore): "nome|atleti|massimo|ultima stagione|regione". */
export function aggiornaElenco(elenco, squadre, st) {
  for (const [id, sq] of squadre) {
    const [n0, att0, tot0, ult0, reg0] = String(elenco[id] ?? '').split('|');
    const ultima = Number(ult0) || 0;
    const quanti = sq.membri.size;
    if (Number(st) >= ultima) {
      elenco[id] = `${sq.n}|${quanti}|${Math.max(quanti, Number(tot0) || 0)}|${st}|${sq.reg || reg0 || ''}`;
    } else {
      elenco[id] = `${n0}|${att0}|${Math.max(quanti, Number(tot0) || 0)}|${ultima}|${reg0 || sq.reg || ''}`;
    }
  }
  return elenco;
}

/** Scrive una stagione nel Realtime Database e aggiorna l'elenco delle squadre. */
export async function scriviStagione({
  db, rtdb, atleti, st, adesso, indice = 'tutti', annate = false,
}) {
  const squadre = squadreDellaStagione(atleti);
  const voci = vociStagione(atleti, st, { indice, squadre });
  if (annate) voci[`ann/s${st}`] = annateStagione(atleti);
  await rtdb.aggiorna(voci);
  const elenco = (await db.leggi('meta/squadre'))?.squadre ?? {};
  await db.scrivi('meta/squadre', { squadre: aggiornaElenco(elenco, squadre, st), aggiornato: comeData(adesso) });
  return { voci: Object.keys(voci).length, squadre: squadre.size, ids: [...squadre.keys()] };
}

/**
 * Riassunto di ogni squadra (sqx/{squadra}): si rilegge tutta la squadra (tutte le stagioni) e si
 * riscrive il riassunto che l'app scarica. Qualche lettura in parallelo.
 */
export async function aggiornaRiassunti({ rtdb, ids, log = console.log }) {
  const coda = [...ids];
  let voci = {};
  // Indice Cloro di sempre con la squadra (isq): con i riferimenti del Realtime Database, se ci sono.
  const ind = await indiceUnaVolta(rtdb);
  const indice = ind ? { ...ind, conclusa: Number(stagione(oggiRoma(new Date()))) - 1 } : null;
  let fatti = 0;
  const svuota = async () => {
    const pezzo = voci;
    voci = {};
    if (Object.keys(pezzo).length) await rtdb.aggiorna(pezzo);
  };
  const lavora = async () => {
    while (coda.length) {
      const id = coda.shift();
      try {
        const r = riassuntoSquadra(await rtdb.leggi(`sqs/${id}`), indice);
        if (r) {
          voci[`sqx/${id}`] = r;
          fatti++;
        }
      } catch (e) {
        log(`Riassunto ${id} non preparato: ${e.message}`);
      }
      if (Object.keys(voci).length >= 150) await svuota();
    }
  };
  await Promise.all(Array.from({ length: 6 }, lavora));
  await svuota();
  return fatti;
}
