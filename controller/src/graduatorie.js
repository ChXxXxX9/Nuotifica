// Graduatorie nazionali: per ogni stagione, vasca, sesso e gara, il miglior tempo di ogni atleta.
//   - Lazio, stagione in corso (ogni notte): una scheda per atleta in Firestore (atleti/{chiave}),
//     primati per i badge PB/SB e classifiche del Lazio per l'app.
//   - Tutta Italia, tutte le stagioni: nel Realtime Database (vedi italia.js e dati-italia.js),
//     dove non c'è un limite di scritture al giorno: atleti, ricerca e squadre.
//
// Documenti Firestore scritti:
//   atleti/{chiave}, ricerca/{xx}, noti/{x}   (Lazio, stagione in corso)
//   primati/{vasca}-{gara}-{sesso}            personale e stagionale aggiornati
//   classifiche/{stagione}-…                  classifiche del Lazio
//   meta/squadre                              elenco delle squadre per l'app
//   meta/graduatorie                          stagioni già lette
import {
  inMs, nomeProprio, oggiRoma,
} from './tempi.js';
import { comeData } from './firestore.js';
import { stagione, leggiPrimato } from './gare.js';
import {
  scrittureRicerca, scrittureNoti, leggiNotiTutti, chiaveSquadra,
} from './ricerca.js';
import {
  aggiungiRiga, risolviOrigini, scaricaItalia, scriviStagione, aggiornaRiassunti,
} from './italia.js';
import { indiceStagione, eCategoriaIndice, etaStagione, ordinaClassifica } from './indice-cloro.js';
import { bonusDi, indiceUnaVolta } from './indice-dati.js';
import { eNascosto } from './nascosti.js';

export const CODICI = {
  '00': '50SL', '01': '100SL', '02': '200SL', '04': '400SL', '08': '800SL', 15: '1500SL',
  20: '50DO', 21: '100DO', 22: '200DO', 30: '50RA', 31: '100RA', 32: '200RA',
  40: '50FA', 41: '100FA', 42: '200FA', 51: '100MI', 52: '200MI', 54: '400MI',
};
export const PRIMA_STAGIONE = 2018;
// Le stagioni di tutta Italia si leggono andando indietro finché ci sono tempi (al massimo fino a questa).
export const STAGIONE_PIU_VECCHIA = 1970;
const COMITATO = '12'; // Lazio
const VASCHE = [[25, '1'], [50, '2']];
const TOP_SEMPRE = 30;
const PAUSA = 400;
const PAUSA_ITALIA = 600;
// Versione della lettura di tutta Italia: le stagioni lette con una versione più vecchia si rileggono.
// 2 = regioni grandi divise per anno di nascita, Indice annata.
// 3 = anche i passaggi e le prime frazioni di staffetta (prima mancavano).
// 6 = passaggi tolti (non valgono come tempo).
// 7 = gare piene rilette anno per anno nella nazionale, per le società fuori dai comitati regionali.
export const VERSIONE_ITALIA = 7;
// Primati del Lazio: si rifanno da zero solo quando cambiano le regole sui tempi validi (non per la v7, che
// aggiunge solo atleti di società fuori dai comitati regionali).
export const VERSIONE_PRIMATI = 6;
const MESI = {
  gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6,
  luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12,
};
const PARTICELLE = new Set(['de', 'di', 'da', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'dal', 'dalla', 'dall', 'la', 'lo', 'le', 'li', 'van', 'von', 'mc', 'mac', 'san', 'santa', 'st']);
const pausa = (ms) => new Promise((r) => { setTimeout(r, ms); });

const testo = (h = '') => h.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const maiuscolo = (t) => t && t === t.toUpperCase() && /[A-Z]/.test(t);

/** "12 Aprile 2026" -> "2026-04-12". */
export function dataIso(t = '') {
  const m = String(t).trim().toLowerCase().match(/^(\d{1,2})\s+([a-zà-ù]+)\s+(\d{4})$/);
  if (!m || !MESI[m[2]]) return null;
  return `${m[3]}-${String(MESI[m[2]]).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/** "DE ROSSI MARIA CHIARA" -> cognome "De Rossi", nome "Maria Chiara" (il cognome viene prima). */
export function dividiNome(completo = '') {
  const parole = completo.trim().split(/\s+/).filter(Boolean);
  let n = 1;
  while (n < parole.length - 1 && PARTICELLE.has(parole[n - 1].toLowerCase().replace(/['’]/g, ''))) n++;
  return { cognome: nomeProprio(parole.slice(0, n).join(' ')), nome: nomeProprio(parole.slice(n).join(' ')) };
}

/**
 * Una riga di graduatoria vale come tempo dell'atleta? Sì per tutto quello che la federazione mette in
 * graduatoria: gara individuale, passaggio dentro una gara più lunga ("Passaggio gara") e prima frazione
 * di una staffetta. Sono tempi ufficiali: contano nelle graduatorie e nei personali. (Fino al 16/11/2026
 * si tenevano solo le gare individuali, e chi aveva il migliore tempo in un passaggio o in una prima
 * frazione spariva da quella gara.) Si scarta solo un'eventuale riga di staffetta intera.
 */
// Tempi validi: gare individuali e prima frazione di staffetta. I passaggi di una gara più lunga (es. i 100
// dentro un 200) da regolamento non valgono come tempo: si scartano (si ricordano solo per pulire lo storico).
export const tempoValido = (turno = '') => !/passaggio/i.test(turno) && (!/staffetta/i.test(turno) || /prima frazione/i.test(turno));
/** Che tempo è: '' gara individuale, 'p' passaggio di una gara più lunga, 'f' prima frazione di una staffetta. */
export const tipoTempo = (turno = '') => (/prima frazione/i.test(turno) ? 'f' : /passaggio/i.test(turno) ? 'p' : '');

/** Una graduatoria (HTML dentro il JSON) -> righe. */
export function leggiGraduatoria(json) {
  const d = typeof json === 'string' ? JSON.parse(json) : json;
  const html = d?.content ?? '';
  const righe = [];
  for (const blocco of html.split(/<div class="row"[^>]*>/).slice(1)) {
    const ms = inMs(blocco.match(/class="tempo">\s*(?:<span>)?\s*([0-9:.,']+)/)?.[1]);
    const dati = blocco.match(/data-id-evento="(\d*)"[^>]*data-id-gara="(\d*)"[^>]*data-id-atleta="(\d*)"[^>]*data-id-turno="(\d*)"/);
    const nome = testo(blocco.match(/data-view="gratleta"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? '');
    if (!ms || !nome) continue;
    const societa = [...(blocco.match(/class="societa">([\s\S]*?)<\/div>/)?.[1] ?? '').matchAll(/<span>([\s\S]*?)<\/span>/g)]
      .map((m) => testo(m[1])).filter(Boolean).map((s) => (maiuscolo(s) ? nomeProprio(s) : s));
    const turno = blocco.match(/class="turno"><span title="([^"]*)"/)?.[1] ?? '';
    righe.push({
      ms,
      nome,
      anno: Number(blocco.match(/class="nascita"><span>(\d{4})/)?.[1]) || null,
      societa,
      data: dataIso(testo(blocco.match(/class="data"><span>([^<]*)/)?.[1] ?? '')),
      luogo: nomeProprio(testo(blocco.match(/data-view="grevento"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? '')),
      idEvento: dati?.[1] || null,
      idGara: dati?.[2] || null,
      idAtleta: dati?.[3] || null,
      idTurno: dati?.[4] || null,
      turno,
    });
  }
  return righe;
}

/** Quale stagione leggere in questo giro: prima quella in corso, poi indietro fino al 2018/19. */
export function scegliStagione(stato, adesso) {
  const corrente = Number(stagione(oggiRoma(adesso)));
  const ore = (s) => (stato.fatte?.[s] ? (Date.parse(adesso) - Date.parse(stato.fatte[s])) / 3_600_000 : Infinity);
  if (ore(corrente) > 20) return corrente;
  if (ore(corrente - 1) > 24 * 7) return corrente - 1; // ritardatari della stagione scorsa
  return null;
}

/**
 * Prossima stagione di tutta Italia per il Realtime Database: la corrente ogni settimana, la scorsa ogni
 * mese, poi tutte le altre andando indietro fino alla prima senza tempi.
 */
export function scegliItalia(stato, adesso, saltate = new Set()) {
  const corrente = Number(stagione(oggiRoma(adesso)));
  const fatte = Object.fromEntries(Object.entries(stato.rtdb ?? {}).filter(([s]) => (stato.rtdbV?.[s] ?? 1) >= VERSIONE_ITALIA));
  const giorni = (s) => (fatte[s] ? (Date.parse(adesso) - Date.parse(fatte[s])) / 86_400_000 : Infinity);
  const libera = (s) => !saltate.has(s);
  // La stagione in corso ogni giorno (i tempi nuovi arrivano nelle graduatorie uno o due giorni dopo la gara).
  // Soglia bassa: il giro programmato della notte a volte parte una sola volta al giorno.
  if (giorni(corrente) > 0.4 && libera(corrente)) return corrente;
  if (giorni(corrente - 1) > 30 && libera(corrente - 1)) return corrente - 1;
  const fine = Number(stato.rtdbFine) || STAGIONE_PIU_VECCHIA - 1;
  for (let s = corrente - 2; s > fine; s--) if (!fatte[s] && libera(s)) return s;
  return null;
}

/** Tutti i comitati regionali (per leggere tutta Italia una regione alla volta: ognuna sta sotto le 5000 righe). */
export const TUTTE_LE_REGIONI = ['12', '1', '3', '5', '6', '7', '8', '9', '10', '11', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22'];

/**
 * Una stagione del Lazio con una scheda per atleta in Firestore (la stagione in corso, ogni notte):
 * schede, primati, classifiche del Lazio; atleti e squadre anche nel Realtime Database (se c'è `rtdb`).
 */
export async function leggiStagione({
  db, rtdb = null, chiedi, st, adesso, log = console.log,
}) {
  const atleti = new Map();
  let richieste = 0;
  for (const [vasca, idVasca] of VASCHE) {
    for (const sesso of ['M', 'F']) {
      for (const [codFin, codice] of Object.entries(CODICI)) {
        let righe;
        try {
          righe = leggiGraduatoria(await chiedi({
            'solr[sesso]': sesso,
            'solr[id_lunghezza_vasca]': idVasca,
            'solr[kindtime]': '3',
            'solr[stagione]': String(st),
            'solr[codice_gara]': codFin.padStart(2, '0'),
            'solr[id_comitato]': COMITATO,
            'solr[limit]': '5000',
          }));
          richieste++;
        } catch (e) {
          log(`Graduatoria ${st} ${codice} ${sesso} ${vasca}m non letta: ${e.message}`);
          continue;
        }
        for (const r of righe) {
          aggiungiRiga(atleti, r, {
            sesso, vasca, codice, st, reg: COMITATO,
          });
        }
      }
    }
  }
  risolviOrigini(atleti);
  if (!atleti.size) {
    log(`Graduatorie ${st}: nessun tempo letto (${richieste} richieste).`);
    return { atleti: 0, richieste };
  }

  // 1. Schede degli atleti: per quelli già conosciuti si aggiungono solo i tempi (nome e società restano).
  const noti = await leggiNotiTutti(db);
  const operazioni = [];
  const nuovi = new Map();
  for (const [k, a] of atleti) {
    const s = [...a.societa][0] ?? '';
    const dati = noti.has(k) ? {} : { n: a.n, s, sx: a.sx, ...(a.y ? { y: a.y } : {}) };
    operazioni.push({
      percorso: `atleti/${k}`,
      dati,
      maschera: Object.keys(dati),
      aggiungi: { r: a.risultati, ...(a.fin ? { fin: [a.fin] } : {}) },
      oraServer: ['agg'],
    });
    if (!noti.has(k)) nuovi.set(k, { n: a.n, y: a.y, s });
  }
  if (operazioni.length) {
    operazioni.push(...scrittureRicerca(nuovi), ...scrittureNoti(nuovi.keys()));
    await db.commit(operazioni);
  }
  const lazio = new Map([...atleti].filter(([, a]) => a.reg === COMITATO));

  // 2. Primati (badge PB/SB nelle gare in diretta).
  const primati = await aggiornaPrimati({
    db, lazio, st, adesso,
  });

  // 3. Atleti e squadre nel Realtime Database (le squadre si leggono da lì); senza, come prima in Firestore.
  let squadre;
  if (rtdb) {
    const scritto = await scriviStagione({
      db, rtdb, atleti, st, adesso, indice: 'tutti',
    });
    squadre = scritto.squadre;
    await aggiornaRiassunti({ rtdb, ids: scritto.ids, log });
  } else {
    squadre = await aggiornaSquadre({
      db, atleti, st, adesso,
    });
  }
  // 4. Classifiche del Lazio per l'app (gara per gara e Indice Cloro), con i movimenti per la stagione in corso.
  const classifiche = lazio.size ? await scriviClassifiche({
    db, atleti: lazio, st, adesso, indice: rtdb ? await indiceUnaVolta(rtdb) : null,
  }) : 0;
  log(`Graduatorie ${st}: ${richieste} richieste, ${atleti.size} atleti (${nuovi.size} nuovi), ${primati} primati, ${squadre} squadre, ${classifiche} classifiche.`);
  return {
    atleti: atleti.size, nuovi: nuovi.size, richieste, squadre, classifiche,
  };
}

/** Primati del Lazio (PB e, per la stagione in corso, SB): solo le tabelle che cambiano. */
export async function aggiornaPrimati({
  db, lazio, st, adesso,
}) {
  const corrente = stagione(oggiRoma(adesso));
  const percorsi = [];
  for (const [vasca] of VASCHE) for (const sx of ['M', 'F']) for (const c of Object.values(CODICI)) percorsi.push(`primati/${vasca}-${c}-${sx}`);
  const letti = await db.leggiTanti(percorsi);
  const cambiati = new Map();
  for (const [k, a] of lazio) {
    for (const v of a.risultati) {
      const p = `primati/${v.v}-${v.c}-${a.sx}`;
      const tabella = cambiati.get(p) ?? letti.get(p)?.atleti ?? {};
      const prima = leggiPrimato(tabella[k]);
      const pb = Math.min(v.t, prima?.p ?? Infinity);
      let sb = prima?.s ?? null;
      let sst = prima?.st ?? null;
      if (String(st) === corrente) {
        sb = sst === corrente ? Math.min(v.t, sb ?? Infinity) : v.t;
        sst = corrente;
      }
      const nuovo = [pb, sb ?? '', sst ?? ''].join('|');
      if (nuovo !== tabella[k]) {
        tabella[k] = nuovo;
        cambiati.set(p, tabella);
      }
    }
  }
  await db.scriviTanti([...cambiati].map(([p, tabella]) => ({ percorso: p, dati: { atleti: tabella, aggiornato: comeData(adesso) } })));
  return cambiati.size;
}

const PESI_INDICE = [0.5, 0.3, 0.2];
const GIORNI_BASE = 6.5;

/**
 * Movimenti stile Spotify per la stagione in corso: b = posizioni della settimana scorsa (bd = da quando),
 * p = posizione migliore raggiunta. `righe` in ordine, con la chiave k.
 */
export function aggiungiMovimenti(dati, righe, vecchio, adesso) {
  const posizioni = Object.fromEntries(righe.map((r, i) => [r.k, i + 1]));
  const vecchiePosizioni = vecchio ? Object.fromEntries((vecchio.righe ?? []).map((riga, i) => [riga.split('|')[0], i + 1])) : null;
  if (!vecchio) {
    dati.b = posizioni;
    dati.bd = adesso;
  } else if (!vecchio.bd || Date.parse(adesso) - Date.parse(vecchio.bd) > GIORNI_BASE * 86_400_000) {
    dati.b = vecchiePosizioni;
    dati.bd = adesso;
  } else {
    dati.b = vecchio.b ?? vecchiePosizioni;
    dati.bd = vecchio.bd;
  }
  const picco = { ...(vecchio?.p ?? {}) };
  for (const [k, pos] of Object.entries(posizioni)) picco[k] = Math.min(picco[k] ?? pos, pos);
  dati.p = picco;
  return dati;
}

/** Indice Cloro: media pesata dei punti delle 3 gare migliori (una per specialità, la vasca migliore). */
export function indiceCloro(risultati = []) {
  const perGara = new Map();
  for (const v of risultati) if (v.pt && (!perGara.has(v.c) || v.pt > perGara.get(v.c).pt)) perGara.set(v.c, v);
  const migliori = [...perGara.values()].sort((a, b) => b.pt - a.pt).slice(0, 3);
  if (!migliori.length) return null;
  const pesi = PESI_INDICE.slice(0, migliori.length);
  const totale = pesi.reduce((a, b) => a + b, 0);
  return { valore: Math.round(migliori.reduce((x, v, i) => x + v.pt * pesi[i], 0) / totale), gare: migliori.map((v) => v.c) };
}

/**
 * Classifica del nuovo Indice Cloro (classifiche/{stagione}-indice3-{sesso}): solo atleti di Categoria, righe
 * "chiave|nome|anno|società|valore|gare[|i]". Prima chi ha 3 gare diverse, in ordine; poi, con "i", chi ne ha
 * meno: va in fondo, senza posizione. `voci`: [{ k, n, y, s, valore, completo, gare }].
 * Per la stagione in corso i movimenti (b, bd, p) contano solo le righe con la posizione.
 */
export function datiClassificaIndice(voci, vecchio, adesso, corrente) {
  // A pari valore, in ordine di nome (come le altre classifiche).
  const ord = ordinaClassifica(voci.filter((v) => !eNascosto(v.k)).sort((a, b) => String(a.n ?? '').localeCompare(String(b.n ?? ''))));
  const dati = {
    righe: ord.map((r) => [r.k, r.n ?? '', r.y ?? '', r.s ?? '', r.valore, (r.gare ?? []).join(','), ...(r.completo ? [] : ['i'])].join('|')),
    agg: comeData(adesso),
  };
  if (corrente) {
    const prima = vecchio ? { ...vecchio, righe: (vecchio.righe ?? []).filter((r) => !String(r).endsWith('|i')) } : null;
    aggiungiMovimenti(dati, ord.filter((r) => r.completo), prima, adesso);
  }
  return dati;
}

/** Voce della classifica dell'Indice per un atleta di una stagione (null se non è di Categoria o non ha tempi). */
export function voceIndice({
  k, n, y, s, sx, risultati,
}, st, indice) {
  const anno = Number(y);
  if (!indice || !anno || !['M', 'F'].includes(sx) || !eCategoriaIndice(sx, etaStagione(anno, st))) return null;
  const validi = (risultati ?? []).filter((v) => v.tp !== 'p').map((v) => ({ c: v.c, v: Number(v.v), t: Number(v.t) }));
  const x = indiceStagione(validi, { sx, y: anno }, st, indice.rif, bonusDi(indice, st));
  return x ? {
    k, n, y: anno, s, sx, ...x,
  } : null;
}

/**
 * classifiche/{stagione}-{vasca}-{gara}-{sesso} e classifiche/{stagione}-indice-{sesso}:
 * righe "chiave|nome|anno|società|valore|data" in ordine. Per la stagione in corso anche
 * b (posizioni della settimana scorsa, per ▲▼ e NUOVO), bd (quando) e p (posizione migliore).
 * Con `indice` (riferimenti del nuovo Indice Cloro) anche classifiche/{stagione}-indice3-{sesso}.
 */
export async function scriviClassifiche({
  db, atleti, st, adesso, indice = null,
}) {
  const nuovo = { M: [], F: [] };
  const tabelle = new Map();
  const aggiungi = (chiave, riga) => {
    if (!tabelle.has(chiave)) tabelle.set(chiave, []);
    tabelle.get(chiave).push(riga);
  };
  for (const [k, a] of atleti) {
    const s = [...a.societa][0] ?? '';
    for (const v of a.risultati) {
      aggiungi(`${v.v}-${v.c}-${a.sx}`, {
        k, n: a.n, y: a.y, s, valore: v.t, d: v.d, tp: v.tp,
      });
    }
    const vecchio = indiceCloro(a.risultati);
    if (vecchio) {
      aggiungi(`indice-${a.sx}`, {
        k, n: a.n, y: a.y, s, valore: vecchio.valore, d: vecchio.gare.join(','),
      });
    }
    const v3 = voceIndice({
      k, n: a.n, y: a.y, s, sx: a.sx, risultati: a.risultati,
    }, st, indice);
    if (v3) nuovo[a.sx]?.push(v3);
  }
  const corrente = String(st) === stagione(oggiRoma(adesso));
  const percorsi = [...tabelle.keys()].map((x) => `classifiche/${st}-${x}`);
  const percorsi3 = indice ? ['M', 'F'].map((sx) => `classifiche/${st}-indice3-${sx}`) : [];
  const prima = corrente ? await db.leggiTanti([...percorsi, ...percorsi3]) : new Map();
  const scritture = [];
  for (const [chiave, righe] of tabelle) {
    const percorso = `classifiche/${st}-${chiave}`;
    const indice = chiave.startsWith('indice');
    righe.sort((x, y) => (indice ? y.valore - x.valore : x.valore - y.valore) || x.n.localeCompare(y.n));
    const dati = {
      righe: righe.map((r) => [r.k, r.n, r.y ?? '', r.s, r.valore, r.d ?? '', ...(r.tp ? [r.tp] : [])].join('|')),
      agg: comeData(adesso),
    };
    if (corrente) aggiungiMovimenti(dati, righe, prima.get(percorso), adesso);
    scritture.push({ percorso, dati });
  }
  for (const [sx, voci] of Object.entries(nuovo)) {
    if (!indice || !voci.length) continue;
    const percorso = `classifiche/${st}-indice3-${sx}`;
    scritture.push({ percorso, dati: datiClassificaIndice(voci, prima.get(percorso), adesso, corrente) });
  }
  await db.scriviTanti(scritture);
  return scritture.length;
}

const chiaveTabella = (v, c, sx) => `${v}|${c}|${sx}`;

/** Componenti e migliori tempi delle squadre, a partire dagli atleti di una stagione. */
export async function aggiornaSquadre({
  db, atleti, st, adesso,
}) {
  // Atleti e tempi di ogni squadra in questa stagione.
  const perSquadra = new Map();
  for (const [k, a] of atleti) {
    for (const nome of a.societa) {
      const id = chiaveSquadra(nome);
      if (!perSquadra.has(id)) perSquadra.set(id, { n: nome, membri: new Map(), t: new Map(), regioni: new Map() });
      const sq = perSquadra.get(id);
      sq.membri.set(k, a);
      if (a.reg) sq.regioni.set(a.reg, (sq.regioni.get(a.reg) ?? 0) + 1);
      for (const v of a.risultati) {
        const kt = chiaveTabella(v.v, v.c, a.sx);
        if (!sq.t.has(kt)) sq.t.set(kt, new Map());
        const prima = sq.t.get(kt).get(k);
        if (!prima || v.t < prima.t) sq.t.get(kt).set(k, v);
      }
    }
  }
  const ids = [...perSquadra.keys()];
  const esistenti = await db.leggiTanti(ids.map((id) => `squadre/${id}`));
  const scritture = [];
  const operazioni = [];
  const elenco = (await db.leggi('meta/squadre'))?.squadre ?? {};
  for (const [id, sq] of perSquadra) {
    const prima = esistenti.get(`squadre/${id}`) ?? {};
    // Stagione: tutti i migliori tempi, in ordine.
    const tabelle = {};
    for (const [kt, perAtleta] of sq.t) {
      tabelle[kt] = [...perAtleta].sort((x, y) => x[1].t - y[1].t).map(([k, v]) => `${k}|${v.t}|${v.d}`);
    }
    scritture.push({ percorso: `squadre/${id}/stagioni/${st}`, dati: { t: tabelle, m: sq.membri.size, aggiornato: comeData(adesso) } });

    // Componenti di sempre: "chiave|nome|anno|sesso|prima stagione|ultima stagione".
    const membri = new Map((prima.m ?? []).map((riga) => [riga.split('|')[0], riga.split('|')]));
    for (const [k, a] of sq.membri) {
      const vecchio = membri.get(k);
      const da = Math.min(Number(vecchio?.[4] ?? st), st);
      const a2 = Math.max(Number(vecchio?.[5] ?? st), st);
      membri.set(k, [k, vecchio?.[1] || a.n, a.y ?? '', a.sx, da, a2]);
    }
    // Migliori di sempre: per gara, il miglior tempo di ogni atleta (i primi 30).
    const sempre = { ...(prima.t ?? {}) };
    for (const [kt, perAtleta] of sq.t) {
      const migliori = new Map((sempre[kt] ?? []).map((riga) => {
        const [k, t, d, s] = riga.split('|');
        return [k, { t: Number(t), d, s }];
      }));
      for (const [k, v] of perAtleta) {
        const x = migliori.get(k);
        if (!x || v.t < x.t) migliori.set(k, { t: v.t, d: v.d, s: String(st) });
      }
      sempre[kt] = [...migliori].sort((x, y) => x[1].t - y[1].t).slice(0, TOP_SEMPRE).map(([k, x]) => `${k}|${x.t}|${x.d}|${x.s}`);
    }
    const stagioni = [...new Set([...(prima.st ?? []), String(st)])].sort().reverse();
    const nome = prima.n ?? sq.n;
    const dati = {
      n: nome, m: [...membri.values()].map((x) => x.join('|')), t: sempre, st: stagioni,
    };
    operazioni.push({ percorso: `squadre/${id}`, dati, maschera: Object.keys(dati), oraServer: ['agg'] });
    const ultima = Math.max(...[...membri.values()].map((x) => Number(x[5])));
    const attivi = [...membri.values()].filter((x) => Number(x[5]) === ultima).length;
    // Regione della squadra: quella della maggior parte dei suoi atleti (se non si sa, quella di prima).
    const regione = [...sq.regioni].sort((x, y) => y[1] - x[1])[0]?.[0] ?? String(elenco[id] ?? '').split('|')[4] ?? '';
    elenco[id] = `${nome}|${attivi}|${membri.size}|${ultima}|${regione}`;
  }
  scritture.push({ percorso: 'meta/squadre', dati: { squadre: elenco, aggiornato: comeData(adesso) } });
  await db.commit(operazioni);
  await db.scriviTanti(scritture);
  return perSquadra.size;
}

/**
 * Un giro delle graduatorie.
 *   lavoro "notte": la stagione in corso del Lazio (schede in Firestore, se c'è spazio nel tetto di oggi),
 *                   poi stagioni di tutta Italia nel Realtime Database finché c'è tempo;
 *   lavoro "tutto": solo tutta Italia, stagione dopo stagione, finché c'è tempo (poi si rilancia da solo);
 *   lavoro "italia" con `forza`: quella stagione di tutta Italia; `forza` da solo: quella stagione del Lazio.
 * `firestoreLibero(stima)`: se nel tetto di scritture Firestore di oggi c'è ancora quello spazio.
 * `scadenza`: dopo quest'ora (ms) non si comincia un'altra stagione.
 */
export async function giroGraduatorie({
  db, rtdb = null, fonti, scarica, adesso = new Date().toISOString(), log = console.log, forza = null, lavoro = 'notte',
  firestoreLibero = async () => true, scadenza = Infinity, ora = () => Date.now(),
}) {
  if (!fonti?.naz) return { saltato: 'fonte' };
  const stato = (await db.leggi('meta/graduatorie')) ?? {};
  stato.fatte ??= {};
  stato.rtdb ??= {};
  const salva = () => db.scrivi('meta/graduatorie', stato);
  const chiedi = (attesa) => async (campi) => {
    await pausa(attesa);
    return scarica(`${fonti.naz}&currentpage=1&format=json&view=grricerca`, {
      metodo: 'POST',
      timeout: 120,
      modulo: { 'solr[settore]': 'NUO', ...campi },
    });
  };
  const corrente = stagione(oggiRoma(adesso));

  /** Stagione del Lazio con una scheda per atleta (quella in corso, o una scelta a mano). */
  const schede = async (st) => {
    const esito = await leggiStagione({
      db, rtdb, chiedi: chiedi(PAUSA), st, adesso, log,
    });
    if (esito.atleti) {
      stato.fatte[st] = adesso;
      await salva();
      // Con la stagione in corso si mettono in coda anche le classifiche nazionali della vasca del periodo
      // (il controllore le prepara poche per volta): così sono già pronte quando qualcuno le apre.
      if (String(st) === corrente) {
        const mese = Number(oggiRoma(adesso).slice(5, 7));
        const v = mese >= 5 && mese <= 8 ? 50 : 25;
        await db.scriviTanti(Object.values(CODICI).flatMap((c) => ['M', 'F'].map((sx) => ({
          percorso: `richieste/${st}-${v}-${c}-${sx}-it-tutte`,
          dati: {
            st: String(st), v, c, sx, reg: 'it', cat: 'tutte', creato: adesso,
          },
        }))));
      }
    }
    return { stagione: st, ...esito };
  };

  // Chiavi degli atleti già nel Realtime Database: per le stagioni vecchie si aggiunge alla ricerca solo chi manca
  // (la voce di ricerca di chi c'è già viene da una stagione più recente, con la società di adesso).
  let presenti = null;
  /** Una stagione di tutta Italia nel Realtime Database. */
  const italia = async (st) => {
    const inizio = ora();
    const regioniSquadre = Object.fromEntries(Object.entries((await db.leggi('meta/squadre'))?.squadre ?? {})
      .map(([id, riga]) => [id, String(riga).split('|')[4]]).filter(([, r]) => r));
    const { atleti, richieste, errori } = await scaricaItalia({
      chiedi: chiedi(PAUSA_ITALIA), st, log, regioniSquadre,
    });
    if (!atleti.size) {
      log(`Italia ${st}: nessun tempo (${richieste} richieste, ${errori} errori).`);
      // Nessun tempo con le richieste andate a buon fine: da qui indietro non c'è più niente.
      if (richieste > 0 && errori === 0 && Number(st) < Number(corrente) - 1) {
        stato.rtdbFine = Number(st);
        await salva();
      }
      return {
        stagione: st, italia: true, atleti: 0, richieste, errori, vuota: richieste > 0 && errori === 0,
      };
    }
    const recente = Number(st) >= Number(corrente) - 1;
    if (!recente && !presenti) presenti = await rtdb.chiavi('a');
    const scritto = await scriviStagione({
      db, rtdb, atleti, st, adesso, indice: recente ? 'tutti' : presenti, annate: true,
    });
    if (presenti) for (const k of atleti.keys()) presenti.add(k);
    // Riassunti delle squadre (quello che l'app scarica): solo per le stagioni recenti, le altre li hanno già.
    if (recente) await aggiornaRiassunti({ rtdb, ids: scritto.ids, log });
    else stato.riassuntiDaRifare = true;
    // Per le stagioni dal 2018/19 mai lette prima, anche primati e classifiche del Lazio (se c'è spazio).
    let primati = 0;
    let classifiche = 0;
    const giaPrimati = (stato.primatiV?.[st] ?? 1) >= VERSIONE_PRIMATI;
    if (Number(st) >= PRIMA_STAGIONE && !giaPrimati && await firestoreLibero(300)) {
      const lazio = new Map([...atleti].filter(([, a]) => a.reg === COMITATO));
      primati = await aggiornaPrimati({
        db, lazio, st, adesso,
      });
      classifiche = await scriviClassifiche({
        db, atleti: lazio, st, adesso, indice: await indiceUnaVolta(rtdb),
      });
      stato.pacchiLazio ??= {};
      stato.pacchiLazio[st] = adesso;
      stato.primatiV ??= {};
      stato.primatiV[st] = VERSIONE_PRIMATI;
    }
    stato.rtdb[st] = adesso;
    stato.rtdbV ??= {};
    stato.rtdbV[st] = VERSIONE_ITALIA;
    await salva();
    const minuti = Math.round((ora() - inizio) / 60_000);
    log(`Italia ${st}: ${atleti.size} atleti, ${scritto.squadre} squadre, ${richieste} richieste${errori ? ` (${errori} errori)` : ''}, ${scritto.voci} voci, ${primati} primati e ${classifiche} classifiche del Lazio, ${minuti} min.`);
    return {
      stagione: st, italia: true, atleti: atleti.size, squadre: scritto.squadre, richieste, errori,
    };
  };

  /** Stagioni di tutta Italia una dopo l'altra, finché c'è tempo. `ancora`: se ne restano da fare. */
  const tutte = async () => {
    const esiti = [];
    const saltate = new Set();
    let st = scegliItalia(stato, adesso, saltate);
    while (st !== null && ora() < scadenza) {
      const esito = await italia(st);
      esiti.push(esito);
      saltate.add(st);
      if (esito.vuota) break; // arrivati in fondo
      if (!esito.atleti) return { esiti, ancora: false }; // la fonte non risponde: si riprova al prossimo giro
      st = scegliItalia(stato, adesso, saltate);
    }
    const ancora = scegliItalia(stato, adesso) !== null;
    // Finite le stagioni vecchie: i riassunti di tutte le squadre, una volta sola.
    if (!ancora && stato.riassuntiDaRifare) {
      const ids = [...await rtdb.chiavi('sqs')];
      const n = await aggiornaRiassunti({ rtdb, ids, log });
      log(`Riassunti di ${n} squadre rifatti.`);
      delete stato.riassuntiDaRifare;
      await salva();
    }
    return { esiti, ancora };
  };

  // Primati (PB e SB delle gare in diretta) rifatti da zero quando cambiano le regole sui tempi validi
  // (prima contenevano anche i passaggi): si tolgono e le stagioni li riscrivono una per una.
  if (['tutto', 'notte'].includes(lavoro) && !forza && (stato.primatiPuliti ?? 0) < VERSIONE_PRIMATI) {
    const percorsi = [];
    for (const [vasca] of VASCHE) for (const sx of ['M', 'F']) for (const c of Object.values(CODICI)) percorsi.push(`primati/${vasca}-${c}-${sx}`);
    for (const p of percorsi) await db.elimina(p);
    stato.primatiPuliti = VERSIONE_PRIMATI;
    stato.primatiV = {};
    delete stato.fatte?.[corrente];
    await salva();
    log(`Primati tolti (${percorsi.length}): si rifanno stagione per stagione.`);
  }

  if (lavoro === 'squadre' && rtdb) {
    // Tutti i riassunti delle squadre, da zero.
    const ids = [...await rtdb.chiavi('sqs')];
    const n = await aggiornaRiassunti({ rtdb, ids, log });
    stato.riassunti = adesso;
    await salva();
    return { saltato: `riassunti di ${n} squadre su ${ids.length}` };
  }
  if (forza && lavoro === 'italia') return italia(forza);
  if (forza) return schede(forza);
  if (lavoro === 'tutto') return rtdb ? tutte() : { saltato: 'manca il Realtime Database' };
  // Di notte: prima la stagione in corso del Lazio (se serve e c'è spazio), poi tutta Italia.
  const esiti = [];
  const st = scegliStagione(stato, adesso);
  if (st !== null && await firestoreLibero(9_000)) esiti.push(await schede(st));
  if (!rtdb) return esiti.length ? { esiti } : { saltato: 'tutto letto' };
  const resto = await tutte();
  return { esiti: [...esiti, ...resto.esiti], ancora: resto.ancora };
}
