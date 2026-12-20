// Gare in diretta: legge l'elenco delle ultime gare, scarica i risultati delle sedi che stanno
// gareggiando (o mai lette prima), li salva "a pacchetti" su Firestore e avvisa chi segue gli atleti.
//
// Documenti scritti:
//   gare/{gara}                         riassunto della gara (categorie, gare, sedi)
//   gare/{gara}/categorie/{sede~cat}    batterie e risultati di una categoria in una sede
//   atleti/{chiave}                     scheda dell'atleta (si aggiungono i risultati, senza rileggerla)
//   ricerca/{xx}, noti/{x}              indice per la ricerca degli atleti e chiavi conosciute
//   primati/{vasca}-{gara}-{sesso}      personale e stagionale di ogni atleta (per i badge PB/SB)
//   stato-live/{sede}                   righe già viste di una sede (per capire cosa è nuovo)
//   meta/live                           stato delle sedi e delle gare
//   meta/gare                           elenco delle gare per l'app (una sola lettura)
import { tokensAttivi, senzaToken } from './invio.js';
import { eNascosto, NOME_NASCOSTO } from './nascosti.js';
import { avvisaSquadre } from './avvisi-squadre.js';
import {
  leggiElenco, raggruppa, leggiRisultati, nomeCat,
} from './live.js';
import { punti } from './punti.js';
import {
  formatta, oggiRoma, piuGiorni, impronta, slug, ordineGara,
} from './tempi.js';
import { comeData } from './firestore.js';
import { gruppiNazionali, righeGara } from './cronometraggio.js';
import { gruppiToscana, righeToscana, lettoreToscana } from './toscana.js';
import { REGOLE_BASE, codiciAtleta } from './categorie.js';
import {
  migraRicerca, scrittureRicerca, scrittureNoti, chiaveSquadra,
} from './ricerca.js';
import { leggiAtletaItalia, rigaGaraSquadra } from './dati-italia.js';

export const MAX_NUOVE_SEDI = 2;
const GIORNI_ELENCO = 400;

/** Stagione agonistica: da settembre ad agosto ("2026" = 2026/27). */
export function stagione(data = '') {
  const anno = Number(data.slice(0, 4));
  const mese = Number(data.slice(5, 7));
  return String(mese >= 9 ? anno : anno - 1);
}

const sedeBreve = (sede) => sede.slice(0, 8);

/** Iniziali (senza accenti) delle parole di un nome: le "lettere" dell'indice di ricerca. */
export function iniziali(nome = '') {
  return [...new Set(slug(nome).split('-').filter((p) => p.length > 1).map((p) => (/^[a-z]/.test(p) ? p[0] : '_')))];
}
const docCategoria = (sede, cat) => `${sedeBreve(sede)}~${cat}`;
const percorsoPrimati = (vasca, codice, sesso) => `primati/${vasca}-${codice}-${sesso}`;

/** Primato salvato come "personale|stagionale|stagione" (un solo campo per atleta). */
export function leggiPrimato(testo) {
  if (!testo) return null;
  const [p, s, st] = String(testo).split('|');
  return { p: Number(p) || null, s: Number(s) || null, st };
}

const valoreRiga = (r) => `${r.ms ?? r.stato ?? ''}`;

/** Righe già viste di una sede: id -> "valore|badge|differenza". */
export function leggiNoti(righe = {}) {
  const noti = new Map();
  for (const [id, testo] of Object.entries(righe)) {
    // valore | badge | differenza | chiave dell'atleta | letture di un miglioramento sospetto | personale di prima
    const [v, b, dp, k, s, pp] = String(testo).split('|');
    noti.set(id, {
      v, b: b || null, dp: dp ? Number(dp) : null, k: k || null, s: s ? Number(s) : 0, pp: pp ? Number(pp) : null,
    });
  }
  return noti;
}

/** Il contrario di leggiNoti, per una riga: si ricorda così com'era (per esempio se in questa lettura manca). */
export const testoNoto = (n) => [n.v, n.b ?? '', n.dp ?? '', n.k ?? '', n.s || '', n.pp ?? ''].join('|').replace(/\|+$/, '');

/**
 * Un miglioramento troppo grande sul personale (più dell'8%) può essere un tempo sbagliato della fonte, che di
 * solito lo corregge dopo qualche minuto (per esempio il tempo di un'altra atleta per qualche giro). Prima di
 * farne un PB, una notifica o un risultato nella scheda si aspetta di vederlo uguale per 3 letture (circa 15
 * minuti).
 */
export const MIGLIORAMENTO_SOSPETTO = 0.92;
export const LETTURE_CONFERMA = 3;

/**
 * Costruisce i documenti di una sede.
 * - `primati`: Map percorso -> { chiave: "personale|stagionale|stagione" } per ogni atleta;
 *   si aggiorna solo con le righe nuove o cambiate (in ordine di data).
 * - `noti`: righe già viste nei giri precedenti, con il loro badge (PB/SB) già deciso.
 * Restituisce i documenti delle categorie, le schede atleta da aggiornare (solo righe nuove),
 * i percorsi dei primati toccati, le righe nuove e lo stato da ricordare.
 */
export function costruisciSede({
  gara, sede, piscina, righe, primati, noti = new Map(), storia = null, ricalcola = false,
}) {
  const categorie = new Map();
  const atleti = new Map();
  const toccati = new Set();
  const nuove = [];
  const ricorda = {};
  // Righe già lette con un tempo cambiato: il risultato vecchio va tolto dalla scheda dell'atleta.
  const cambiate = [];
  // Righe con un miglioramento sospetto ancora da confermare (la sede si rilegge finché ce ne sono).
  const sospette = [];

  // In ordine di data e turno: il personale "prima" di un tempo esclude quelli venuti dopo.
  const ordinate = [...righe].sort((a, b) => (a.data ?? '').localeCompare(b.data ?? '')
    || a.turno.localeCompare(b.turno) || a.batteria - b.batteria || (a.corsia ?? 0) - (b.corsia ?? 0));
  // Tempi già visti in questa gara (turni prima di questo), per atleta, gara e stagione.
  const visti = new Map();

  for (const r of ordinate) {
    const idCat = slug(r.categoria) || 'categoria';
    const id = docCategoria(sede, idCat);
    if (!categorie.has(id)) {
      categorie.set(id, {
        cat: idCat, nome: nomeCat(r.categoria), sx: r.sesso, sede: piscina, eventi: new Map(),
      });
    }
    const cat = categorie.get(id);
    if (cat.sx !== r.sesso) cat.sx = 'X';
    if (!cat.eventi.has(r.gara.codice)) {
      cat.eventi.set(r.gara.codice, { c: r.gara.codice, n: r.gara.nome, b: new Map() });
    }
    const evento = cat.eventi.get(r.gara.codice);
    const chiaveBatt = `${r.turno}|${r.batteria}`;
    if (!evento.b.has(chiaveBatt)) {
      evento.b.set(chiaveBatt, {
        n: r.batteria,
        tu: r.turno,
        d: r.data,
        ...(r.nomeBatteria ? { nb: r.nomeBatteria, nc: r.sigla } : {}),
        ...(r.finale ? { fi: r.finale } : {}),
        r: [],
      });
    }

    // Atleta nascosto su richiesta: nella gara restano tempo e posizione, senza nome, anno e società.
    const nascosto = eNascosto(r.atleta.chiave);
    const riga = nascosto ? { n: NOME_NASCOSTO, c: r.corsia, p: r.posizione } : {
      n: r.atleta.nome, s: r.societa, c: r.corsia, p: r.posizione,
    };
    if (r.atleta.chiave && !nascosto) riga.k = r.atleta.chiave;
    if (r.atleta.anno && !nascosto) riga.y = r.atleta.anno;
    if (r.ms) riga.t = r.ms;
    if (r.stato) riga.x = r.stato;
    if (r.parziali.length) riga.sp = r.parziali.map((p) => (p.p ? { m: p.m, t: p.ms, p: p.p } : { m: p.m, t: p.ms }));
    const pt = punti(r.ms, r.gara.codice, r.sesso, gara.vasca, r.data);
    if (pt) riga.pt = pt;

    const v = valoreRiga(r);
    const noto = noti.get(r.id);
    // (un miglioramento sospetto ancora da confermare si rivaluta a ogni lettura)
    const nuova = !noto || noto.v !== v || noto.s > 0;
    let sospetto = 0;
    if (noto && noto.v !== v && r.atleta.chiave && !noto.s) cambiate.push({ k: r.atleta.chiave, i: `${gara.id}|${r.id}` });
    let sbPrima = null;
    const dataTempo = r.data ?? gara.dal;
    const chiaveVisti = `${r.atleta.chiave}|${r.gara.codice}`;
    const primaQui = r.atleta.chiave && r.ms && !r.gara.staffetta ? (visti.get(chiaveVisti) ?? []) : [];
    if (!nuova) {
      if (noto.b) riga.b = noto.b;
      if (noto.dp) riga.dp = noto.dp;
      if (noto.pp) riga.pp = noto.pp;
    } else if (r.atleta.chiave && r.ms && !r.gara.staffetta && !nascosto) {
      // Personale e stagionale, confrontati con quello che sapevamo prima di questo tempo.
      const percorso = percorsoPrimati(gara.vasca, r.gara.codice, r.sesso);
      if (!primati.has(percorso)) primati.set(percorso, {});
      const tabella = primati.get(percorso);
      const st = stagione(dataTempo);
      const prima = leggiPrimato(tabella[r.atleta.chiave]);
      const tempi = storia?.get(r.atleta.chiave);
      if (tempi) {
        // Con lo storico datato dell'atleta (tutta Italia e gare lette) più i turni già nuotati in questa gara:
        // vale solo quello che c'era PRIMA di questo tempo. Così una rilettura della gara non toglie i PB
        // (prima si confrontava con i primati, che a quel punto contenevano già questo tempo).
        // (i tempi di questa stessa gara contano solo dai turni già passati in questa lettura)
        const precedenti = [
          ...tempi.filter((x) => x.c === r.gara.codice && Number(x.v) === Number(gara.vasca) && x.d && x.d < dataTempo
            && !String(x.i ?? '').startsWith(`${gara.id}|`)),
          ...primaQui,
        ];
        const pPrima = precedenti.length ? Math.min(...precedenti.map((x) => x.t)) : null;
        // (il personale di prima di questo tempo: nell'app accanto al tempo, "PB 1'01"89 · +0"45")
        if (pPrima) riga.pp = pPrima;
        const stagionali = precedenti.filter((x) => stagione(x.d) === st);
        const sPrima = stagionali.length ? Math.min(...stagionali.map((x) => x.t)) : null;
        sbPrima = sPrima;
        const letture = noto && noto.v === v ? noto.s + 1 : 1;
        if (!ricalcola && pPrima && r.ms < pPrima * MIGLIORAMENTO_SOSPETTO && letture < LETTURE_CONFERMA) {
          sospetto = letture;
          sospette.push(r.id);
        } else if (pPrima && r.ms < pPrima) {
          riga.b = 'PB';
          riga.dp = r.ms - pPrima;
        } else if (sPrima && r.ms < sPrima) {
          riga.b = 'SB';
        }
      } else {
        sbPrima = prima?.st === st ? prima.s : null;
        if (prima?.p) riga.pp = prima.p;
        if (prima?.p && r.ms < prima.p) {
          riga.b = 'PB';
          riga.dp = r.ms - prima.p;
        } else if (prima?.st === st && prima.s && r.ms < prima.s) {
          riga.b = 'SB';
        }
      }
      if (!sospetto && (!prima || r.ms < prima.p || prima.st !== st || r.ms < prima.s)) {
        tabella[r.atleta.chiave] = [
          Math.min(r.ms, prima?.p ?? Infinity),
          prima?.st === st ? Math.min(r.ms, prima.s ?? Infinity) : r.ms,
          st,
        ].join('|');
        toccati.add(percorso);
      }
    }
    if (r.atleta.chiave && r.ms && !r.gara.staffetta) visti.set(chiaveVisti, [...primaQui, { t: r.ms, d: dataTempo }]);
    ricorda[r.id] = [v, riga.b ?? '', riga.dp ?? '', nascosto ? '' : (r.atleta.chiave ?? ''), sospetto || '', riga.pp ?? ''].join('|').replace(/\|+$/, '');
    evento.b.get(chiaveBatt).r.push(riga);
    // Ricalcolo dei PB e SB di una gara già letta: si rifà solo il documento della gara.
    // Miglioramento sospetto: niente notifica né scheda finché non è confermato.
    if (!nuova || nascosto || ricalcola || sospetto) continue;
    // Confermato dopo qualche lettura: è un tempo vero, ora entra (se prima non era mai entrato).
    if (noto && noto.v === v && noto.s && r.atleta.chiave) cambiate.push({ k: r.atleta.chiave, i: `${gara.id}|${r.id}` });
    nuove.push({ riga: r, uscita: riga, sbPrima });

    // Scheda dell'atleta: solo i risultati nuovi.
    if (r.atleta.chiave && (r.ms || r.stato === 'Squalificato')) {
      if (!atleti.has(r.atleta.chiave)) {
        atleti.set(r.atleta.chiave, {
          n: r.atleta.nome, y: r.atleta.anno, s: r.societa, sx: r.sesso, naz: r.atleta.naz,
          cod: r.atleta.codice, risultati: [],
        });
      }
      const voce = {
        i: `${gara.id}|${r.id}`,
        g: gara.id,
        gn: gara.nome,
        l: gara.luogo,
        d: r.data ?? gara.dal,
        c: r.gara.codice,
        v: gara.vasca,
        cat: nomeCat(r.categoria),
        ci: idCat,
      };
      if (r.ms) voce.t = r.ms;
      if (r.stato) voce.x = r.stato;
      if (riga.pt) voce.pt = riga.pt;
      if (riga.b) voce.b = riga.b;
      if (riga.dp) voce.dp = riga.dp;
      if (riga.pp) voce.pp = riga.pp;
      if (riga.sp) voce.sp = riga.sp;
      atleti.get(r.atleta.chiave).risultati.push(voce);
    }
  }

  // Map -> strutture salvabili, in ordine.
  const documenti = new Map();
  for (const [id, cat] of categorie) {
    const eventi = [...cat.eventi.values()]
      .sort((a, b) => ordineGara(a.c) - ordineGara(b.c))
      .map((e) => ({
        c: e.c,
        n: e.n,
        b: [...e.b.values()]
          .sort((a, b) => a.tu.localeCompare(b.tu) || a.n - b.n)
          .map((b) => ({ ...b, r: b.r.sort((x, y) => (x.p ?? 99) - (y.p ?? 99) || (x.t ?? 9e9) - (y.t ?? 9e9)) })),
      }));
    documenti.set(id, {
      cat: cat.cat, nome: cat.nome, sx: cat.sx, sede: cat.sede, eventi,
    });
  }
  return {
    documenti, atleti, primatiToccati: toccati, nuove, ricorda, cambiate, sospette,
  };
}

/**
 * Righe ripubblicate dalla fonte con un id nuovo: stesso atleta e stesso valore di una riga nota che non c'è
 * più. La riga nuova prende il posto di quella vecchia in `noti` (stesso badge, niente notifica) e si
 * restituisce il cambio di id per le schede: [{ k, da, a }].
 */
export function rinominaRighe({ gara, righe, noti }) {
  if (!noti.size) return [];
  const attuali = new Set(righe.map((r) => r.id));
  const libere = new Map(); // "chiave|valore" -> id vecchi
  for (const [id, n] of noti) {
    if (attuali.has(id) || !n.k || n.s) continue;
    const chiave = `${n.k}|${n.v}`;
    if (!libere.has(chiave)) libere.set(chiave, []);
    libere.get(chiave).push(id);
  }
  if (!libere.size) return [];
  const rinominate = [];
  for (const r of righe) {
    if (noti.has(r.id) || !r.atleta.chiave) continue;
    const vecchio = libere.get(`${r.atleta.chiave}|${valoreRiga(r)}`)?.shift();
    if (!vecchio) continue;
    noti.set(r.id, noti.get(vecchio));
    noti.delete(vecchio);
    rinominate.push({ k: r.atleta.chiave, da: `${gara.id}|${vecchio}`, a: `${gara.id}|${r.id}` });
  }
  return rinominate;
}

/**
 * Toglie dalle schede degli atleti i risultati di una gara che non valgono più: righe sparite dalla fonte
 * (un tempo sbagliato poi sostituito) o con il tempo cambiato (il nuovo si aggiunge dopo). Poi ricalcola i
 * personali e gli stagionali di quelle gare con lo storico pulito. Restituisce quanti risultati ha tolto.
 */
export async function togliRisultati({
  db, rtdb, daTogliere, rinominate = [], primati, primatiToccati, vasca, adesso, correnti = new Map(),
}) {
  const perAtleta = new Map();
  for (const { k, i } of daTogliere) {
    if (!k || eNascosto(k)) continue;
    if (!perAtleta.has(k)) perAtleta.set(k, new Set());
    perAtleta.get(k).add(i);
  }
  // Id cambiati (riga ripubblicata): nella scheda il risultato resta, con l'id nuovo.
  const nuoviId = new Map(); // k -> Map(id vecchio -> id nuovo)
  for (const { k, da, a } of rinominate) {
    if (!k || eNascosto(k)) continue;
    if (!nuoviId.has(k)) nuoviId.set(k, new Map());
    nuoviId.get(k).set(da, a);
    if (!perAtleta.has(k)) perAtleta.set(k, new Set());
  }
  if (!perAtleta.size) return 0;
  let tolti = 0;
  const schede = await db.leggiTanti([...perAtleta.keys()].map((k) => `atleti/${k}`));
  const gareToccate = new Map(); // k -> Map(codice gara -> Set(tempi tolti))
  for (const [k, ids] of perAtleta) {
    const doc = schede.get(`atleti/${k}`);
    if (!doc?.r?.length) continue;
    const via = doc.r.filter((x) => ids.has(x.i));
    const rinomina = nuoviId.get(k);
    const daRinominare = rinomina ? doc.r.filter((x) => rinomina.has(x.i)) : [];
    if (!via.length && !daRinominare.length) continue;
    const resto = doc.r.filter((x) => !ids.has(x.i)).map((x) => (rinomina?.has(x.i) ? { ...x, i: rinomina.get(x.i) } : x));
    if (!via.length) {
      await db.aggiorna(`atleti/${k}`, { r: resto, agg: comeData(adesso) });
      continue;
    }
    tolti += via.length;
    const perCodice = new Map();
    for (const x of via) {
      if (!perCodice.has(x.c)) perCodice.set(x.c, new Set());
      if (x.t) perCodice.get(x.c).add(Number(x.t));
    }
    gareToccate.set(k, perCodice);
    await db.aggiorna(`atleti/${k}`, { r: resto, agg: comeData(adesso) });
  }
  // Personali e stagionali ricalcolati dallo storico (tutta Italia e scheda già pulita), ma solo se venivano
  // proprio da un tempo tolto: gli altri restano come sono.
  if (gareToccate.size) {
    const storia = await storiaAtleti({ db, rtdb, chiavi: [...gareToccate.keys()] });
    const st = stagione(adesso.slice(0, 10));
    for (const [k, codici] of gareToccate) {
      const tempi = storia.get(k);
      if (!tempi) continue;
      for (const [c, tempiTolti] of codici) {
        const sx = (schede.get(`atleti/${k}`)?.sx) === 'F' ? 'F' : 'M';
        const percorso = percorsoPrimati(vasca, c, sx);
        if (!primati.has(percorso)) primati.set(percorso, (await db.leggi(percorso))?.atleti ?? {});
        const ora = leggiPrimato(primati.get(percorso)[k]);
        if (!ora || (!tempiTolti.has(ora.p) && !tempiTolti.has(ora.s))) continue;
        // (con i tempi di adesso di questa gara, che nella scheda entrano più avanti nello stesso giro)
        const suoi = [...tempi, ...(correnti.get(k) ?? [])].filter((x) => x.c === c && Number(x.v) === Number(vasca));
        // Si ricalcola solo la parte che veniva dal tempo tolto (l'altra può venire da fonti fuori dallo storico).
        const minimo = (xs) => (xs.length ? Math.min(...xs.map((x) => x.t)) : null);
        const pStoria = minimo(suoi);
        const sStoria = minimo(suoi.filter((x) => stagione(x.d) === st));
        const p = tempiTolti.has(ora.p) ? pStoria : Math.min(ora.p ?? Infinity, pStoria ?? Infinity);
        const sb = tempiTolti.has(ora.s) || ora.st !== st ? sStoria : Math.min(ora.s ?? Infinity, sStoria ?? Infinity);
        const tabella = primati.get(percorso);
        if (Number.isFinite(p) && p > 0) tabella[k] = [p, Number.isFinite(sb) ? sb : '', Number.isFinite(sb) ? st : ''].join('|');
        else delete tabella[k];
        primatiToccati.add(percorso);
      }
    }
  }
  return tolti;
}

/** Riassunto di una categoria per il documento della gara. */
function riassuntoCategoria(doc) {
  return {
    nome: doc.nome,
    sx: doc.sx,
    gare: doc.eventi.map((e) => ({ c: e.c, n: e.n, conta: e.b.reduce((t, b) => t + b.r.length, 0) })),
  };
}

/**
 * Concentramenti di una gara (sedi con nome diverso), per l'elenco dell'app: ognuno è una gara a sé, con le sue
 * batterie. { sedi: [{ n, conta }] } solo se sono più di uno (il nome è quello della piscina, come nelle categorie).
 */
export function concentramenti(sedi = [], statoSedi = {}) {
  const perNome = new Map();
  for (const sd of sedi) {
    const n = statoSedi[sd]?.piscina;
    if (!n) continue;
    perNome.set(n, (perNome.get(n) ?? 0) + (statoSedi[sd]?.conta ?? 0));
  }
  return perNome.size > 1 ? { sedi: [...perNome].map(([n, conta]) => ({ n, conta })) } : {};
}

/** Documento della gara a partire dallo stato di tutte le sue sedi. */
export function documentoGara(info, sediStato, adesso) {
  const categorie = new Map();
  let conta = 0;
  const sedi = [];
  for (const [sede, s] of sediStato) {
    if (s.piscina && !sedi.includes(s.piscina)) sedi.push(s.piscina);
    for (const [idCat, c] of Object.entries(s.cat ?? {})) {
      if (!categorie.has(idCat)) categorie.set(idCat, { id: idCat, nome: c.nome, sx: c.sx, docs: [], gare: new Map() });
      const cat = categorie.get(idCat);
      cat.docs.push(docCategoria(sede, idCat));
      for (const g of c.gare ?? []) {
        const prec = cat.gare.get(g.c);
        cat.gare.set(g.c, { c: g.c, n: g.n, conta: (prec?.conta ?? 0) + g.conta });
        conta += g.conta;
      }
    }
  }
  return {
    nome: info.nome,
    luogo: info.luogo,
    dal: info.dal,
    al: info.al,
    vasca: info.vasca,
    regione: info.regione ?? 'Lazio',
    fonte: 'diretta',
    ...(info.tipo === 'tos' ? { soloClassifica: true } : {}),
    master: /master/i.test(info.nome),
    sedi,
    conta,
    categorie: [...categorie.values()]
      .sort((a, b) => a.nome.localeCompare(b.nome, 'it', { numeric: true }))
      .map((c) => ({ ...c, gare: [...c.gare.values()].sort((a, b) => ordineGara(a.c) - ordineGara(b.c)) })),
    aggiornato: comeData(adesso),
  };
}

/**
 * Un tempo nuovo rispetto ai tempi limite pubblicati della sua stagione, vasca, gara, sesso e categoria.
 * Restituisce { limite } se è sotto un limite che prima non aveva, { quasi, manca } se ci è vicino (mezzo secondo).
 */
export function confrontaLimiti(tempo, limiti, regole = REGOLE_BASE) {
  const st = stagione(tempo.data ?? '');
  // Prima l'anno (R14, R1, J2…), poi la categoria (R, J…), poi il limite valido per tutti.
  const codici = [...codiciAtleta(tempo.y, tempo.sesso, st, regole).reverse(), '*'];
  const esito = {};
  for (const l of limiti) {
    // Periodo per qualificarsi (se l'admin l'ha scritto), altrimenti la stagione del set.
    const data = tempo.data ?? '';
    const nelPeriodo = l.dal || l.al ? (!l.dal || data >= l.dal) && (!l.al || data <= l.al) : String(l.st) === String(st);
    if (!nelPeriodo || Number(l.vasca) !== Number(tempo.vasca)) continue;
    const limite = codici.map((c) => l.t?.[`${tempo.gara.codice}|${tempo.sesso}|${c}`]).find(Boolean);
    if (!limite) continue;
    if (tempo.t <= limite) {
      if (!(tempo.sbPrima && tempo.sbPrima <= limite) && !esito.limite) esito.limite = l.nome;
    } else if (tempo.t - limite <= 500 && (!esito.manca || tempo.t - limite < esito.manca)) {
      esito.quasi = l.nome;
      esito.manca = tempo.t - limite;
    }
  }
  return esito;
}

/** Testo della notifica per un nuovo tempo di un atleta seguito. */
export function messaggioTempo(atleta, voce, gara, sito) {
  const nome = atleta.n.split(' ')[0];
  const pb = voce.b === 'PB';
  const titolo = voce.limite ? `${nome} ha preso il limite!` : pb ? `Nuovo personale per ${nome}!` : `${atleta.n} ha nuotato`;
  const pezzi = [`${voce.gara.breve} in ${formatta(voce.t)}`];
  if (voce.limite) pezzi.push(voce.limite);
  if (pb && voce.dp) pezzi.push(`−${formatta(-voce.dp).replace(/^0"/, '0"')}`);
  if (voce.pt) pezzi.push(`${voce.pt} punti`);
  if (!voce.limite && voce.quasi) pezzi.push(`a ${formatta(voce.manca)} dal limite ${voce.quasi}`);
  pezzi.push(gara.nome);
  // Dove porta la notifica: un personale o un limite nella pagina di quel personale (scheda dell'atleta, quella
  // gara); un tempo nella gara, sulla sua categoria e sulla sua gara, con il suo risultato già aperto.
  const k = encodeURIComponent(voce.k);
  const codice = encodeURIComponent(voce.gara?.codice ?? '');
  let url = `${sito}/#/atleta/${k}`;
  if ((pb || voce.limite) && voce.gara?.codice && voce.vasca) url = `${sito}/#/atleta/${k}/gara/${codice}?v=${voce.vasca}`;
  else if (voce.garaId && voce.gara?.codice) {
    const q = new URLSearchParams({ c: voce.cat ?? '', e: voce.gara.codice, a: voce.k });
    if (!voce.cat) q.delete('c');
    if (voce.sede) q.set('z', voce.sede);
    url = `${sito}/#/gara/${encodeURIComponent(voce.garaId)}?${q}`;
  }
  return {
    titolo,
    corpo: pezzi.join(' · ').slice(0, 180),
    url,
    tag: `tempo-${voce.k}-${voce.gara.codice}`,
  };
}

const PAROLE_COMUNI = new Set(['nuoto', 'asd', 'ssd', 'srl', 'arl', 'sd', 'sport', 'sports', 'sportiva', 'sportivo', 'polisportiva',
  'club', 'team', 'roma', 'societa', 'associazione', 'dilettantistica', 'aquatic', 'aquatics', 'nuotatori', 'swim', 'swimming']);

/** Quanto due nomi di società sembrano la stessa (0-1), senza contare le parole generiche. */
export function stessaSquadra(a, b) {
  const parole = (t) => new Set(slug(t).split('-').filter((p) => p.length > 1 && !PAROLE_COMUNI.has(p)));
  const x = parole(a);
  const y = parole(b);
  if (!x.size || !y.size) return slug(a) === slug(b) ? 1 : 0;
  return [...x].filter((p) => y.has(p)).length / Math.max(x.size, y.size);
}

/** Un giro sulle gare in diretta. */
/** Le gare in corso (fino al giorno dopo la fine) che il controllore conosce già, con le loro sedi (meta/live). */
export function gareInCorsoNote(stato, oggi) {
  return Object.entries(stato?.gare ?? {})
    .filter(([, g]) => !g.tipo && g.dal && g.al && g.dal <= oggi && oggi <= piuGiorni(g.al, 1) && (g.sedi ?? []).length)
    .map(([id, g]) => ({
      id,
      nome: g.nome,
      luogo: g.luogo,
      dal: g.dal,
      al: g.al,
      vasca: g.vasca,
      ...(g.regione ? { regione: g.regione } : {}),
      sedi: g.sedi.map((sede) => ({ sede, piscina: stato.sedi?.[sede]?.piscina ?? '' })),
    }));
}

/**
 * Storico datato degli atleti per i PB e SB: i migliori di ogni stagione di tutta Italia (Realtime Database,
 * a/{chiave}) e le gare lette (scheda del Lazio, atleti/{chiave}). Map chiave -> [{ c, v, t, d }]; un atleta
 * che non si riesce a leggere non c'è (per lui si usano i primati, come prima).
 */
export async function storiaAtleti({ db, rtdb, chiavi }) {
  const storia = new Map();
  const elenco = [...new Set(chiavi)].filter(Boolean);
  if (!elenco.length) return storia;
  const valido = (x) => x && x.c && x.t > 0 && x.d && x.tp !== 'p';
  let lazio = new Map();
  try {
    lazio = await db.leggiTanti(elenco.map((k) => `atleti/${k}`));
  } catch { /* senza le schede del Lazio */ }
  const italia = new Map();
  if (rtdb) {
    for (let i = 0; i < elenco.length; i += 16) {
      const pezzo = elenco.slice(i, i + 16);
      // eslint-disable-next-line no-await-in-loop
      const letti = await Promise.all(pezzo.map((k) => rtdb.leggi(`a/${k}`).then((d) => leggiAtletaItalia(d)).catch(() => undefined)));
      pezzo.forEach((k, j) => italia.set(k, letti[j]));
    }
  }
  for (const k of elenco) {
    const it = italia.get(k);
    const lz = lazio.get(`atleti/${k}`);
    if (!it && !lz) continue; // nessuno storico: si usano i primati
    storia.set(k, [
      ...(it?.r ?? []).filter(valido).map((x) => ({ c: x.c, v: Number(x.v), t: Number(x.t), d: x.d })),
      ...(lz?.r ?? []).filter(valido).map((x) => ({ c: x.c, v: Number(x.v), t: Number(x.t), d: x.d, ...(x.i ? { i: String(x.i) } : {}) })),
    ]);
  }
  return storia;
}

/** Un tempo è possibile se non è più veloce di 0,38 secondi al metro (i record del mondo sono sopra 0,41). */
export const tempoPossibile = (r) => !r.ms || !r.gara?.dist || r.ms >= r.gara.dist * 380;

/** Gare con sedi da ricalcolare (Admin → Rileggi la gara), anche fuori dai giorni di gara. */
function gareDaRicalcolare(stato) {
  return Object.entries(stato?.gare ?? {})
    .filter(([, g]) => (g.sedi ?? []).some((sd) => stato.sedi?.[sd]?.ricalcola))
    .map(([id, g]) => ({
      id, nome: g.nome, luogo: g.luogo, dal: g.dal, al: g.al, vasca: g.vasca,
      ...(g.regione ? { regione: g.regione } : {}), ...(g.tipo ? { tipo: g.tipo } : {}),
      sedi: g.sedi.map((sede) => ({ sede, piscina: stato.sedi?.[sede]?.piscina ?? '' })),
    }));
}

export async function aggiornaGare({
  db, rtdb = null, fonti, scarica, invio, sito, adesso = new Date().toISOString(), log = console.log, puoScrivere = () => true,
  brema = null, pausaLazio = false, fontiToscana = null, tetti = {}, usati = {},
}) {
  const lazioAttivo = Boolean(fonti?.live && fonti?.liveGara) && !pausaLazio;
  if (!lazioAttivo && !fontiToscana && !fonti?.elencoNaz) {
    log('Gare in diretta: fonte non configurata, salto.');
    return { saltato: true };
  }
  const oggi = oggiRoma(adesso);
  // L'elenco delle gare in diretta a volte non risponde (per esempio "508 Resource Limit Is Reached" quando il
  // sito è sovraccarico, anche per ore): intanto si continuano a leggere le sedi delle gare in corso già note.
  // Con la diretta del Lazio in pausa (per lasciare le scritture a un'altra regione) non si legge niente del Lazio:
  // alla ripresa le gare perse si leggono come gare "nuove", senza notifiche.
  let voci = [];
  let motivo = null;
  if (lazioAttivo) {
    try {
      voci = leggiElenco(await scarica(fonti.live));
    } catch (e) {
      motivo = e.message;
      log(`Gare in diretta: elenco non letto (${e.message}).`);
    }
  } else if (pausaLazio) {
    log('Gare in diretta: Lazio in pausa.');
  }
  const stato = (await db.leggi('meta/live')) ?? {};
  stato.sedi ??= {};
  stato.gare ??= {};
  let gruppi = raggruppa(voci);
  if (lazioAttivo && !voci.length) {
    gruppi = gareInCorsoNote(stato, oggi);
    log(`Gare in diretta: elenco vuoto o non riconosciuto${gruppi.length ? `, leggo le ${gruppi.length} gare in corso già note` : ''}.`);
  }
  // Gare da ricalcolare (PB e SB): si rileggono anche se sono finite o non sono più nell'elenco.
  if (lazioAttivo) for (const g of gareDaRicalcolare(stato)) if (g.tipo !== 'naz' && !gruppi.some((x) => x.id === g.id)) gruppi.push(g);
  let salvaStato = false;
  // Come sta l'elenco (per Admin → Panoramica): si scrive solo quando cambia.
  const elencoOk = voci.length > 0;
  if (lazioAttivo && stato.elenco?.ok !== elencoOk) {
    stato.elenco = { ok: elencoOk, dal: adesso, ...(elencoOk ? {} : { motivo: motivo ?? 'elenco vuoto o non riconosciuto' }) };
    salvaStato = true;
  }

  // Gare nazionali con cronometraggio in diretta (batterie, finali, parziali).
  // L'elenco si rilegge ogni mezz'ora; intanto si usa quello ricordato.
  if (fonti.elencoNaz) {
    const vecchio = !stato.naz?.letto || Date.parse(adesso) - Date.parse(stato.naz.letto) > 30 * 60_000;
    if (vecchio) {
      try {
        stato.naz = { letto: adesso, gruppi: await gruppiNazionali({ db, fonti, scarica, oggi, log }) };
        salvaStato = true;
      } catch (e) {
        log(`Cronometraggio nazionale: elenco non letto (${e.message}).`);
      }
    }
    gruppi.push(...(stato.naz?.gruppi ?? []));
    const inCorso = (stato.naz?.gruppi ?? []).filter((g) => g.dal <= oggi && oggi <= piuGiorni(g.al, 1));
    log(`Cronometraggio nazionale: ${stato.naz?.gruppi?.length ?? 0} gare in elenco${inCorso.length ? `, in corso: ${inCorso.map((g) => g.nome).join(', ')}` : ''}.`);
  }

  // Toscana: le pagine delle classifiche del comitato (gara per gara). Quali pagine sono di oggi si guarda ogni
  // 30 minuti (le pagine si preparano il giorno prima); intanto si usa quello ricordato.
  // Regole della Parte G (valutazione legale): al massimo un giro ogni 5 minuti, ogni pagina una volta per giro,
  // e se il sito blocca o rallenta la Toscana si ferma per quel giorno.
  let lettore = null;
  const fermaToscana = (motivo) => {
    stato.tos.ferma = oggi;
    salvaStato = true;
    log(`Toscana: il sito ha bloccato o rallentato (${motivo}), mi fermo fino a domani.`);
  };
  if (fontiToscana) {
    stato.tos ??= {};
    lettore = lettoreToscana(scarica);
  }
  const toscanaFerma = Boolean(fontiToscana) && stato.tos.ferma === oggi;
  const troppoPresto = Boolean(fontiToscana) && Boolean(stato.tos.giro) && Date.parse(adesso) - Date.parse(stato.tos.giro) < 270_000;
  if (toscanaFerma) log('Toscana: ferma per oggi (il sito aveva bloccato o rallentato).');
  else if (troppoPresto) log('Toscana: ultimo giro meno di 5 minuti fa, salto.');
  if (fontiToscana && !toscanaFerma && !troppoPresto) {
    const vecchio = !stato.tos?.letto || stato.tos.giorno !== oggi || Date.parse(adesso) - Date.parse(stato.tos.letto) > 30 * 60_000;
    if (vecchio) {
      try {
        const calendario = Object.values((await db.leggi('meta/italia'))?.gare ?? {});
        const nuovi = await gruppiToscana({
          fonti: fontiToscana, scarica: lettore.scarica, oggi, ieri: piuGiorni(oggi, -1), calendario, log,
        });
        // (le gare di oggi già trovate restano anche se la pagina dell'elenco per un giro non le mostra)
        const prima = stato.tos?.giorno === oggi ? (stato.tos.gruppi ?? []) : [];
        const uniti = new Map([...prima, ...nuovi].map((g) => [g.id, g]));
        for (const g of nuovi) {
          const p = prima.find((x) => x.id === g.id);
          if (p) g.sedi[0].pagine = [...new Set([...(p.sedi[0]?.pagine ?? []), ...g.sedi[0].pagine])];
        }
        stato.tos = {
          ...stato.tos, letto: adesso, giorno: oggi, gruppi: [...uniti.values()],
        };
        salvaStato = true;
      } catch (e) {
        log(`Toscana: elenco non letto (${e.message}).`);
      }
      if (lettore.blocco) fermaToscana(lettore.blocco);
    }
    const tos = lettore.blocco ? [] : (stato.tos?.gruppi ?? []).filter((g) => g.dal <= oggi && oggi <= piuGiorni(g.al, 1));
    gruppi.push(...tos);
    log(`Toscana: ${tos.length} gare di oggi.`);
  }
  if (!gruppi.length) {
    if (lettore?.richieste) {
      stato.tos.giro = adesso;
      salvaStato = true;
    }
    if (salvaStato) await db.scrivi('meta/live', stato);
    return { gare: 0 };
  }

  // Una volta sola: l'indice di ricerca passa a "due lettere per pezzo" (ricerca più veloce).
  if (stato.indiceV !== 3 && db.elenca) {
    await migraRicerca(db, log);
    stato.indiceV = 3;
    await db.scrivi('meta/live', stato);
  }

  // Quali sedi scaricare: quelle in gara (fino al giorno dopo) e, poche per volta, quelle mai lette.
  const inGara = [];
  const nuove = [];
  const ricalcolo = [];
  for (const g of gruppi) {
    for (const s of g.sedi) {
      if (g.dal <= oggi && oggi <= piuGiorni(g.al, 1)) inGara.push({ g, s });
      else if (stato.sedi[s.sede]?.ricalcola) ricalcolo.push({ g, s });
      else if (!stato.sedi[s.sede]) nuove.push({ g, s });
    }
  }
  nuove.sort((a, b) => a.g.dal.localeCompare(b.g.dal));
  // Tetti di scritture separati per tipo di gara (al giorno di Firestore): prima le gare di oggi del Lazio e quelle
  // nazionali, poi la Toscana, poi il recupero delle gare del Lazio già finite (per esempio dopo una pausa).
  const tipoDi = (g) => (g.tipo === 'tos' ? 'toscana' : g.tipo === 'naz' ? 'naz' : g.al < oggi ? 'recupero' : 'lazio');
  const ordine = { lazio: 0, naz: 0, toscana: 1, recupero: 2 };
  const daLeggere = [...inGara, ...ricalcolo.slice(0, 4), ...nuove.slice(0, MAX_NUOVE_SEDI)]
    .sort((a, b) => ordine[tipoDi(a.g)] - ordine[tipoDi(b.g)]);
  const stime = {};
  const fermati = new Set();

  const garaToccata = new Set();
  const tuttiAtleti = new Map();
  const nuoviTempi = [];
  const primati = new Map();
  const primatiToccati = new Set();
  const staffette = [];
  const staffetteNuove = [];
  const gareSquadre = [];
  let scritture = [];

  for (const { g, s } of daLeggere) {
    if (!puoScrivere()) {
      log('Gare in diretta: tetto giornaliero di scritture quasi raggiunto, mi fermo.');
      break;
    }
    const tipo = tipoDi(g);
    if (tetti[tipo] && (usati[tipo] ?? 0) + (stime[tipo] ?? 0) >= tetti[tipo]) {
      if (!fermati.has(tipo)) log(`Gare in diretta: tetto del giorno per "${tipo}" raggiunto, riprendo domani dopo le 9:00.`);
      fermati.add(tipo);
      continue;
    }
    const nazionale = g.tipo === 'naz';
    const toscana = g.tipo === 'tos';
    // Rilettura chiesta dall'admin: i PB e SB si ricalcolano tutti (senza notifiche né schede nuove).
    // Si prova una volta sola: se la lettura non riesce, si richiede da Admin.
    const ricalcola = Boolean(stato.sedi[s.sede]?.ricalcola);
    if (ricalcola) {
      delete stato.sedi[s.sede].ricalcola;
      salvaStato = true;
    }
    if (toscana && lettore?.blocco) continue;
    let corpo;
    let lettaToscana = null;
    try {
      if (toscana) lettaToscana = await righeToscana(s, lettore.scarica);
      else corpo = await scarica(nazionale ? `${s.dati}Contatori.json` : fonti.liveGara + s.sede);
    } catch (e) {
      if (toscana && lettore.blocco) {
        fermaToscana(lettore.blocco);
        continue;
      }
      log(`Sede ${sedeBreve(s.sede)} non letta: ${e.message}`);
      continue;
    }
    if (toscana && lettore.blocco && stato.tos.ferma !== oggi) fermaToscana(lettore.blocco);
    const firma = toscana ? lettaToscana.firma : impronta(corpo);
    // Toscana: se la pagina era già stata vista vuota (solo la presentazione), le prime classifiche sono nuove e
    // mandano le notifiche (di solito la prima lettura di una sede non ne manda: potrebbe essere a gara iniziata).
    const vistaVuota = toscana && !stato.sedi[s.sede] && stato.tos?.vuote?.[s.sede];
    const prima = stato.sedi[s.sede] ?? (vistaVuota ? { firma: stato.tos.vuote[s.sede].firma } : undefined);
    // (con miglioramenti sospetti da confermare si rilegge anche se la fonte non è cambiata)
    if (prima?.firma === firma && !ricalcola && !prima?.sospetti) continue;

    let righe;
    try {
      righe = toscana ? lettaToscana.righe : nazionale ? await righeGara(s.dati, corpo, scarica) : leggiRisultati(corpo);
    } catch (e) {
      log(`Sede ${sedeBreve(s.sede)}: risultati non leggibili (${e.message}).`);
      continue;
    }
    if (toscana && !righe.length) {
      log(`${g.nome}: ancora nessuna classifica.`);
      if (!stato.sedi[s.sede]) {
        const ieri = piuGiorni(oggi, -1);
        stato.tos.vuote = Object.fromEntries(Object.entries(stato.tos.vuote ?? {}).filter(([, v]) => v.giorno >= ieri));
        stato.tos.vuote[s.sede] = { giorno: oggi, firma };
        salvaStato = true;
      }
      continue;
    }
    if (nazionale && !righe.length) {
      log(`${g.nome}: ancora nessun risultato.`);
      continue;
    }
    // Tempi impossibili (più veloci di 0,38 secondi al metro, sotto i record del mondo): durante la gara la
    // fonte a volte mostra un valore provvisorio sbagliato. La riga si salta finché il tempo non è giusto,
    // così non diventa un personale o una notifica.
    const lette = righe.length;
    const saltate = new Set(righe.filter((r) => !tempoPossibile(r)).map((r) => r.id));
    righe = righe.filter(tempoPossibile);
    if (righe.length < lette) log(`Sede ${sedeBreve(s.sede)}: ${lette - righe.length} tempi impossibili saltati.`);
    const noti = prima && !ricalcola ? leggiNoti((await db.leggi(`stato-live/${s.sede}`))?.righe) : new Map();
    // La fonte a volte ripubblica le righe con un id nuovo (stesso atleta, stesso tempo): è la stessa riga.
    // Si tiene quella vecchia (niente notifica di nuovo) e nella scheda si cambia solo l'id.
    const rinominate = rinominaRighe({ gara: g, righe, noti });
    // Storico datato degli atleti con un tempo nuovo (per PB e SB giusti anche se la gara si rilegge).
    const conTempoNuovo = righe.filter((r) => r.ms && r.atleta.chiave && !r.gara.staffetta
      && (!noti.has(r.id) || noti.get(r.id).v !== `${r.ms}` || noti.get(r.id).s > 0)).map((r) => r.atleta.chiave);
    const storia = conTempoNuovo.length ? await storiaAtleti({ db, rtdb, chiavi: conTempoNuovo }) : null;

    // Personali e stagionali: si leggono le tabelle delle gare coinvolte (una lettura ciascuna).
    const servono = new Set(righe.filter((r) => r.ms && r.atleta.chiave && !r.gara.staffetta)
      .map((r) => percorsoPrimati(g.vasca, r.gara.codice, r.sesso)).filter((p) => !primati.has(p)));
    if (servono.size) {
      const letti = await db.leggiTanti([...servono]);
      for (const [p, dati] of letti) primati.set(p, dati?.atleti ?? {});
    }
    const {
      documenti, atleti, primatiToccati: toccati, nuove: righeNuove, ricorda, cambiate, sospette,
    } = costruisciSede({
      gara: g, sede: s.sede, piscina: s.piscina, righe, primati, noti, storia, ricalcola,
    });
    toccati.forEach((p) => primatiToccati.add(p));

    // Risultati che non valgono più (righe sparite dalla fonte o con il tempo cambiato): via dalle schede, e
    // personali e stagionali ricalcolati. Così un tempo sbagliato poi corretto non resta come PB.
    if (prima && !ricalcola) {
      const attuali = new Set(righe.map((r) => r.id));
      const mancanti = [...noti].filter(([id]) => !attuali.has(id));
      // Una riga saltata perché in questo momento ha un tempo impossibile non è sparita: si ricorda com'era.
      // Lo stesso se le righe lette sono molte meno di prima (la fonte ha risposto a metà): si riguarda al giro dopo.
      const aMeta = righe.length < noti.size * 0.8;
      const sparite = [];
      for (const [id, n] of mancanti) {
        if (saltate.has(id) || aMeta) ricorda[id] = testoNoto(n);
        else if (n.k && !n.s) sparite.push({ k: n.k, i: `${g.id}|${id}` });
      }
      if (sparite.length || cambiate.length || rinominate.length) {
        // Tempi di adesso di questa gara (senza quelli sospetti), per i personali ricalcolati.
        const inAttesa = new Set(sospette);
        const correnti = new Map();
        for (const r of righe) {
          if (!r.ms || !r.atleta.chiave || r.gara.staffetta || inAttesa.has(r.id)) continue;
          if (!correnti.has(r.atleta.chiave)) correnti.set(r.atleta.chiave, []);
          correnti.get(r.atleta.chiave).push({ c: r.gara.codice, v: Number(g.vasca), t: r.ms, d: r.data ?? g.dal });
        }
        try {
          const tolti = await togliRisultati({
            db, rtdb, daTogliere: [...sparite, ...cambiate], rinominate, primati, primatiToccati, vasca: g.vasca, adesso, correnti,
          });
          if (tolti) log(`Sede ${sedeBreve(s.sede)}: ${tolti} risultati non più validi tolti dalle schede.`);
          if (rinominate.length) log(`Sede ${sedeBreve(s.sede)}: ${rinominate.length} righe ripubblicate con un id nuovo.`);
        } catch (e) {
          log(`Sede ${sedeBreve(s.sede)}: schede non ripulite (${e.message}).`);
        }
      }
    }

    // Documenti delle categorie cambiate.
    const riassunto = {
      gara: g.id, piscina: s.piscina, firma, cat: {}, conta: righe.length, letto: adesso,
      ...(sospette.length ? { sospetti: sospette.length } : {}),
    };
    for (const [id, doc] of documenti) {
      const f = impronta(JSON.stringify(doc));
      riassunto.cat[doc.cat] = { ...riassuntoCategoria(doc), firma: f };
      if (prima?.cat?.[doc.cat]?.firma !== f) {
        scritture.push({ percorso: `gare/${g.id}/categorie/${id}`, dati: { ...doc, aggiornato: comeData(adesso) } });
      }
    }
    scritture.push({ percorso: `stato-live/${s.sede}`, dati: { righe: ricorda, aggiornato: comeData(adesso) } });
    stato.sedi[s.sede] = riassunto;
    stato.gare[g.id] = {
      nome: g.nome,
      luogo: g.luogo,
      dal: g.dal,
      al: g.al,
      vasca: g.vasca,
      sedi: g.sedi.map((x) => x.sede),
      ...(g.regione ? { regione: g.regione } : {}),
      ...(g.tipo ? { tipo: g.tipo } : {}),
    };
    garaToccata.add(g.id);

    for (const [k, a] of atleti) {
      if (!tuttiAtleti.has(k)) tuttiAtleti.set(k, { ...a, risultati: [] });
      tuttiAtleti.get(k).risultati.push(...a.risultati);
    }
    // Staffette: vanno nelle pagine delle squadre (e, se la sede era già stata letta, nelle notifiche di chi le segue).
    for (const { riga: r } of righeNuove) {
      if (r.gara.staffetta && r.ms && r.societa) {
        // (staffetta di una gara master: la categoria lo dice, così nella pagina della squadra si vede)
        const catStaffetta = /master/i.test(g.nome ?? '') && !/master/i.test(nomeCat(r.categoria)) ? `Master ${nomeCat(r.categoria)}`.trim() : nomeCat(r.categoria);
        staffette.push({
          squadra: r.societa, voce: [r.gara.codice, r.sesso, g.vasca, r.ms, r.data ?? g.dal, g.id, catStaffetta].join('|'),
        });
        if (prima) staffetteNuove.push({ squadra: r.societa, nome: r.gara.breve ?? r.gara.codice, t: r.ms });
      }
    }
    // Gare individuali: nella pagina della squadra dell'atleta ("Ultime gare"), con quanto serve per riaprirle.
    for (const { riga: r, uscita } of righeNuove) {
      if (r.gara.staffetta || !uscita.k || !uscita.t || !r.societa) continue;
      gareSquadre.push({
        squadra: r.societa,
        gara: g.id,
        info: g,
        voce: rigaGaraSquadra({
          g: g.id, z: s.piscina ?? '', k: uscita.k, n: uscita.n, y: uscita.y, c: r.gara.codice,
          cat: slug(r.categoria) || 'categoria', sx: r.sesso, t: uscita.t, d: r.data ?? g.dal, v: g.vasca,
        }),
      });
    }
    // Avvisi solo per le sedi già lette in passato (niente notifiche per i risultati vecchi), e mai per le gare
    // finite prima di oggi (per esempio quelle recuperate dopo una pausa: sarebbero notifiche in ritardo).
    stime[tipo] = (stime[tipo] ?? 0) + documenti.size + 1 + atleti.size + toccati.size;
    if (prima && !ricalcola && g.al >= oggi) {
      for (const { riga: r, uscita, sbPrima } of righeNuove) {
        if (!uscita.k || !uscita.t || r.gara.staffetta) continue;
        nuoviTempi.push({
          ...uscita, gara: r.gara, garaId: g.id, garaNome: g.nome, sesso: r.sesso, vasca: g.vasca, data: r.data ?? g.dal, sbPrima,
          // (per aprire la gara dalla notifica: categoria e concentramento dell'atleta)
          cat: slug(r.categoria) || 'categoria', sede: g.sedi?.length > 1 ? (s.piscina || '') : '',
        });
      }
    }
    log(`Sede ${s.piscina || sedeBreve(s.sede)} (${g.nome}): ${righe.length} righe, ${ricalcola ? 'PB e SB ricalcolati' : `${righeNuove.length} nuove`}.`);
  }

  // Toscana: quando c'è stato l'ultimo giro (per non leggerla più di una volta ogni 5 minuti).
  if (lettore?.richieste) {
    stato.tos.giro = adesso;
    salvaStato = true;
  }

  // Documenti delle gare toccate.
  for (const id of garaToccata) {
    const info = stato.gare[id];
    const sedi = new Map(info.sedi.filter((x) => stato.sedi[x]).map((x) => [x, stato.sedi[x]]));
    scritture.push({ percorso: `gare/${id}`, dati: documentoGara(info, sedi, adesso) });
  }

  // Primati aggiornati.
  for (const p of primatiToccati) {
    scritture.push({ percorso: p, dati: { atleti: primati.get(p) ?? {}, aggiornato: comeData(adesso) } });
  }

  // Elenco delle gare per l'app.
  if (garaToccata.size) {
    const limite = piuGiorni(oggi, -GIORNI_ELENCO);
    for (const [id, info] of Object.entries(stato.gare)) {
      if (info.al < limite) {
        for (const sd of info.sedi ?? []) delete stato.sedi[sd];
        delete stato.gare[id];
      }
    }
    const elenco = Object.entries(stato.gare)
      .map(([id, info]) => ({
        id,
        nome: info.nome,
        luogo: info.luogo,
        dal: info.dal,
        al: info.al,
        vasca: info.vasca,
        fonte: 'diretta',
        regione: info.regione ?? 'Lazio',
        conta: (info.sedi ?? []).reduce((t, sd) => t + (stato.sedi[sd]?.conta ?? 0), 0),
        ...concentramenti(info.sedi, stato.sedi),
      }))
      .filter((x) => x.conta > 0)
      .sort((a, b) => b.dal.localeCompare(a.dal) || a.nome.localeCompare(b.nome));
    // (con il banner della Coppa Brema, se acceso in Admin: l'app lo trova nell'elenco che legge già)
    scritture.push({ percorso: 'meta/gare-diretta', dati: { gare: elenco, brema, aggiornato: comeData(adesso) } });
  }

  // Scritture "semplici" (documenti interi).
  if (scritture.length) await db.scriviTanti(scritture);
  scritture = [];

  // Schede degli atleti e indice di ricerca: si aggiunge senza rileggere.
  const avanzate = [];
  for (const [k, a] of tuttiAtleti) {
    const dati = { n: a.n, s: a.s, sx: a.sx };
    if (a.y) dati.y = a.y;
    if (a.naz) dati.naz = a.naz;
    avanzate.push({
      percorso: `atleti/${k}`,
      dati,
      maschera: Object.keys(dati),
      aggiungi: { r: a.risultati, ...(a.cod ? { cod: [a.cod] } : {}) },
      oraServer: ['agg'],
    });
  }
  // Ricerca (due lettere per pezzo) e chiavi conosciute: servono alle gare di tutta Italia e alle graduatorie.
  avanzate.push(...scrittureRicerca(tuttiAtleti), ...scrittureNoti(tuttiAtleti.keys()));
  if (avanzate.length) await db.commit(avanzate);

  // Stato per il prossimo giro.
  if (garaToccata.size || salvaStato) await db.scrivi('meta/live', stato);



  // Notifiche a chi segue gli atleti con tempi nuovi.
  let conteggi = { push: 0, errori: 0, utenti: 0 };
  if (nuoviTempi.length && invio) {
    // Tempi limite: "ha preso il limite!" (la prima volta in stagione) o "a 0"30 dal limite".
    try {
      const limiti = await db.dove('limiti', 'stato', 'pubblicato');
      if (limiti.length) {
        const regole = (await db.leggi('config/categorie'))?.regole ?? REGOLE_BASE;
        for (const t of nuoviTempi) Object.assign(t, confrontaLimiti(t, limiti, regole));
      }
    } catch (e) {
      log(`Tempi limite non controllati: ${e.message}`);
    }
    conteggi = await avvisaTempi({ db, invio, nuoviTempi, atleti: tuttiAtleti, sito, log });
  }
  // Notifiche a chi segue le squadre.
  if ((nuoviTempi.length || staffetteNuove.length) && invio) {
    try {
      const sq = await avvisaSquadre({
        db, invio, nuoviTempi, staffette: staffetteNuove, sito, log,
      });
      conteggi.push += sq.push;
    } catch (e) {
      log(`Notifiche squadre non mandate: ${e.message}`);
    }
  }
  return {
    sedi: daLeggere.length, gare: garaToccata.size, atleti: tuttiAtleti.size, nuoviTempi: nuoviTempi.length, ...conteggi, staffette, gareSquadre,
    toccate: [...garaToccata], stime,
  };
}

/** Manda "è uscito il tuo tempo" a chi segue gli atleti. Al massimo 3 notifiche per persona per giro. */
export async function avvisaTempi({ db, invio, nuoviTempi: tutti, atleti, sito, log = console.log }) {
  // Chi ha chiesto di non comparire: nessun avviso (né tempi, né limiti).
  const nuoviTempi = tutti.filter((t) => !eNascosto(t.k));
  const chiavi = [...new Set(nuoviTempi.map((t) => t.k))];
  const utenti = await db.contieneUno('users', 'seguiti', chiavi);
  const conteggi = { push: 0, errori: 0, utenti: 0 };
  for (const u of utenti) {
    if (u.pushOn === false || !u.tokens?.length) continue;
    const loro = nuoviTempi.filter((t) => u.seguiti?.includes(t.k));
    if (!loro.length) continue;
    conteggi.utenti++;
    let messaggi = loro.map((t) => messaggioTempo(atleti.get(t.k) ?? { n: t.n }, t, { nome: t.garaNome }, sito));
    if (messaggi.length > 3) {
      const nomi = [...new Set(loro.map((t) => t.n.split(' ')[0]))];
      messaggi = [{
        titolo: `${loro.length} tempi nuovi`,
        corpo: `${nomi.slice(0, 4).join(', ')}${nomi.length > 4 ? ' e altri' : ''}: apri Cloro per vederli.`,
        url: `${sito}/#/`,
        tag: 'tempi-nuovi',
      }];
    }
    const nonValidi = new Set();
    for (const token of tokensAttivi(u)) {
      for (const m of messaggi) {
        const esito = await invio.push(token, m);
        if (esito === 'ok') conteggi.push++;
        else if (esito === 'token-non-valido') { nonValidi.add(token); break; } else conteggi.errori++;
      }
    }
    if (nonValidi.size) {
      await db.aggiorna(`users/${u.id}`, senzaToken(u, nonValidi)).catch(() => {});
    }
  }
  log(`Tempi nuovi: ${nuoviTempi.length}, avvisate ${conteggi.utenti} persone (${conteggi.push} notifiche).`);
  return conteggi;
}
