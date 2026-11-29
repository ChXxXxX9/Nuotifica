// Riferimenti del nuovo Indice Cloro (versione approvata il 28/11/2026, `claude/cloro-indice-cloro.md`).
// Si calcolano su GitHub una volta a stagione (workflow "Indice Cloro"): legge i dati di tutta Italia dal
// Realtime Database (a/), calcola D, bonus età (R), Z, E e S e scrive per l'app:
//   ic/rif          il documento con tutto quello che serve per la stagione in corso (circa 12 KB)
//   ic/b/s{st}      i bonus età di ogni stagione conclusa (per le classifiche delle stagioni passate)
//   ic/v            la versione (l'app riscarica il documento solo quando cambia)
// Poi controlla il calcolo con il codice vero dell'app (src/indice-cloro.js): misure M1-M8, Z e continuità.
// Nei log solo numeri; i nomi (anteprima delle squadre del Lazio) vanno solo nell'Admin (privato/anteprimaIndice).
//   node src/riferimenti-indice.js <cartella esiti> [--forza] [--senza-scrivere]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from './google.js';
import { trovaUrlRtdb, creaRtdb } from './rtdb.js';
import { creaFirestore, comeData } from './firestore.js';
import { punti, tabella } from './punti.js';
import { stagione } from './gare.js';
import { oggiRoma } from './tempi.js';
import { chiaveSquadra } from './ricerca.js';
import { caricaPrivato, eNascosto } from './nascosti.js';
import { datiClassificaIndice, PRIMA_STAGIONE as PRIMA_NOTTE } from './graduatorie.js';
import {
  squadraDaStagioni, annidiNascita, indiciStagione, soloCategoria, riassuntoSquadra, leggiRiassuntoSquadra, indiciSquadraSempre,
} from './dati-italia.js';
import {
  punteggiGare, indiceDaPunteggi, indiciSquadraStagione, bonusStagione,
} from './indice-cloro.js';

export const IN_CORSO = Number(process.env.STAGIONE_IN_CORSO || stagione(oggiRoma(new Date().toISOString())));
export const ULTIMA_CONCLUSA = IN_CORSO - 1;
export const STAGIONI = [ULTIMA_CONCLUSA - 2, ULTIMA_CONCLUSA - 1, ULTIMA_CONCLUSA]; // livello di oggi, taratura, misure
export const STAGIONI_TARATURA = STAGIONI;
export const TABELLA_UNICA = '2026-09-01'; // la tabella dei tempi base più recente
const MIN_GARE_Z = 12; // una stagione ha la sua Z con almeno 12 gare con almeno 10 adulti
const PESI = [0.5, 0.3, 0.2];
export const QUOTA = 0.75;
const MIN_ATLETI_R = 50;
const RIF = '100SL';
const PAGINA = 2500;
export const GARE = ['50SL', '100SL', '200SL', '400SL', '800SL', '1500SL', '50DO', '100DO', '200DO',
  '50RA', '100RA', '200RA', '50FA', '100FA', '200FA', '100MI', '200MI', '400MI'];
const stile = (c) => c.replace(/^\d+/, '');
const distanza = (c) => Number(c.match(/^\d+/)[0]);
const LAZIO = '12';

/** Categoria con le fasce FIN giuste: maschi dai 14 anni, femmine dai 13. */
export const eCategoria = (sx, eta) => eta >= (sx === 'M' ? 14 : 13);
export const fascia = (sx, eta) => (!eCategoria(sx, eta) ? 'Esordienti' : eta <= 14 ? 'fino a 14' : eta <= 17 ? '15-17' : '18 e oltre');
const FASCE = ['Esordienti', 'fino a 14', '15-17', '18 e oltre'];

// Una sola tabella dei tempi base per tutte le stagioni: la più recente.
const TABELLA = { 25: tabella(25, TABELLA_UNICA), 50: tabella(50, TABELLA_UNICA) };
export function puntiNuovi(ms, c, sx, v) {
  const b = TABELLA[v]?.[sx === 'F' ? 'F' : 'M']?.[c];
  return b && ms > 0 ? 1000 * (b / (ms / 1000)) ** 3 : null;
}

const mediana = (a) => {
  if (!a.length) return null;
  const s = Float64Array.from(a).sort();
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const media = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const arrotonda = (x, n = 1) => (x == null || Number.isNaN(x) ? null : Math.round(x * 10 ** n) / 10 ** n);

/* ---------- lettura ---------- */

/** Da a/{chiave}: tutte le stagioni fino a quella in corso, dai 9 anni, solo gare individuali, niente passaggi. */
export function leggiAtleta(k, doc) {
  if (!doc?.i) return null;
  const [n, y, sx] = String(doc.i).split('|');
  const anno = Number(y);
  if (!anno || !['M', 'F'].includes(sx)) return null;
  const stagioni = new Map();
  for (const chiave of Object.keys(doc)) {
    const m = chiave.match(/^s(\d{4})$/);
    if (!m) continue;
    const st = Number(m[1]);
    const eta = st + 1 - anno;
    if (st > IN_CORSO || eta < 9) continue;
    const [testa, ...righe] = String(doc[chiave]).split('~');
    const [soc, reg] = testa.split('|');
    const gare = new Map();
    for (const riga of righe) {
      const [c, v, t, d, l, tp] = riga.split('|');
      if (tp === 'p' || !GARE.includes(c)) continue;
      const vasca = Number(v);
      const ms = Number(t);
      if (![25, 50].includes(vasca) || !(ms > 0)) continue;
      const pN = puntiNuovi(ms, c, sx, vasca);
      const pV = punti(ms, c, sx, vasca, d);
      if (!pN && !pV) continue;
      if (!gare.has(c)) gare.set(c, {});
      const g = gare.get(c);
      if (!g[vasca] || ms < g[vasca].t) {
        g[vasca] = {
          t: ms, d: d ?? '', l: l ?? '', pV: pV ?? 0, pN: pN ?? 0,
        };
      }
    }
    if (gare.size) {
      stagioni.set(st, {
        st, eta, cat: eCategoria(sx, eta), soc: soc ?? '', reg: reg ?? '', gare,
      });
    }
  }
  if (!stagioni.size) return null;
  return {
    k, n, y: anno, sx, stagioni,
  };
}

async function leggiTutti(rtdb, log) {
  const atleti = [];
  let dopo = null;
  let letti = 0;
  for (;;) {
    const par = { orderBy: '"$key"', limitToFirst: String(PAGINA + (dopo ? 1 : 0)) };
    if (dopo) par.startAt = JSON.stringify(dopo);
    const pezzo = (await rtdb.leggi('a', par)) ?? {};
    const chiavi = Object.keys(pezzo).sort();
    for (const k of chiavi) {
      if (k === dopo) continue;
      letti++;
      const a = leggiAtleta(k, pezzo[k]);
      if (a) atleti.push(a);
    }
    if (chiavi.length < PAGINA + (dopo ? 1 : 0)) break;
    dopo = chiavi[chiavi.length - 1];
    if (letti % 25_000 < PAGINA) log(`Letti ${letti} atleti…`);
  }
  return { atleti, letti };
}

export function recordDi(atleti) {
  const tutti = [];
  for (const a of atleti) for (const s of a.stagioni.values()) tutti.push({ a, ...s });
  return tutti;
}

/* ---------- K (bozza 2): mediana ripetuta, per sesso, fascia e gara|vasca ---------- */

export function calcolaK(record, { giri = 60 } = {}) {
  const gruppi = new Map();
  for (const r of record) {
    if (!STAGIONI_TARATURA.includes(r.st)) continue;
    const oss = [];
    for (const [c, g] of r.gare) for (const v of [25, 50]) if (g[v]?.pN) oss.push([`${c}|${v}`, g[v].pN]);
    if (oss.length < 2) continue;
    const chiave = `${r.a.sx}|${fascia(r.a.sx, r.eta)}`;
    if (!gruppi.has(chiave)) gruppi.set(chiave, []);
    gruppi.get(chiave).push(oss);
  }
  const K = new Map();
  const info = {};
  for (const [chiave, unita] of gruppi) {
    const combo = new Map();
    for (const oss of unita) for (const [c] of oss) combo.set(c, (combo.get(c) ?? 0) + 1);
    let k = new Map([...combo.keys()].map((c) => [c, 0]));
    let giro = 0;
    let delta = Infinity;
    for (; giro < giri && delta > 0.01; giro++) {
      const scarti = new Map([...combo.keys()].map((c) => [c, []]));
      for (const oss of unita) {
        const livello = mediana(oss.map(([c, p]) => p - k.get(c)));
        for (const [c, p] of oss) scarti.get(c).push(p - livello);
      }
      const nuovo = new Map([...scarti].map(([c, xs]) => [c, mediana(xs)]));
      const rif = nuovo.get(`${RIF}|50`) ?? 0;
      for (const [c, x] of nuovo) nuovo.set(c, x - rif);
      delta = Math.max(...[...nuovo].map(([c, x]) => Math.abs(x - k.get(c))));
      k = nuovo;
    }
    K.set(chiave, new Map([...k].map(([c, x]) => [c, { k: x, n: combo.get(c) }])));
    info[chiave] = { atleti: unita.length, giri: giro, ultimoCambio: arrotonda(delta, 3) };
  }
  return { K, info };
}

/* ---------- riferimenti per età (R) e bonus ---------- */

/** I primi 10 di ogni stagione, sesso, gara ed età. `punteggi(r)`: Map(gara -> punteggio). */
export function primiPerEta(record, punteggi, etaMin, etaMax) {
  const tab = new Map();
  for (const r of record) {
    if (r.eta < etaMin || r.eta > etaMax || r.st > ULTIMA_CONCLUSA) continue;
    for (const [c, x] of punteggi(r)) {
      const chiave = `${r.st}|${r.a.sx}|${c}|${r.eta}`;
      if (!tab.has(chiave)) tab.set(chiave, { n: 0, top: [] });
      const t = tab.get(chiave);
      t.n++;
      if (t.top.length < 10) {
        t.top.push(x);
        t.top.sort((p, q) => q - p);
      } else if (x > t.top[9]) {
        t.top[9] = x;
        t.top.sort((p, q) => q - p);
      }
    }
  }
  return tab;
}

const concluse = (esistenti) => esistenti.filter((x) => x <= ULTIMA_CONCLUSA).sort((p, q) => p - q);
/** I riferimenti di una stagione: S−2, S−1 e S, fissati quando S finisce. */
export function finestra3(S, esistenti) {
  const c = concluse(esistenti);
  return [S - 2, S - 1, S].filter((x) => c.includes(x));
}

const vicine = (c) => GARE.filter((x) => x !== c && stile(x) === stile(c))
  .sort((p, q) => Math.abs(Math.log(distanza(p) / distanza(c))) - Math.abs(Math.log(distanza(q) / distanza(c)))
    || distanza(p) - distanza(q));

/** Riferimenti per età di una stagione: per sesso e gara R grezzo, livellato, R adulti, età adulta e bonus. */
export function riferimenti(S, primi, esistenti, {
  quota = QUOTA, etaMin, etaMax, finestra,
}) {
  const w = finestra(S, esistenti);
  const eta = [];
  for (let a = etaMin; a <= etaMax; a++) eta.push(a);
  const esito = new Map();
  for (const sx of ['M', 'F']) {
    const grezzo = new Map();
    for (const c of GARE) {
      const perEta = new Map();
      for (const a of eta) {
        const medie = [];
        let n = 0;
        for (const s of w) {
          const t = primi.get(`${s}|${sx}|${c}|${a}`);
          if (!t) continue;
          n += t.n;
          if (t.top.length >= 10) medie.push(media(t.top));
        }
        perEta.set(a, { r: medie.length ? media(medie) : null, n, ok: medie.length > 0 && n >= MIN_ATLETI_R });
      }
      const buoni = [...perEta.values()].filter((x) => x.ok).map((x) => x.r);
      const qualsiasi = [...perEta.values()].filter((x) => x.r != null).map((x) => x.r);
      grezzo.set(c, { perEta, adulti: buoni.length ? Math.max(...buoni) : qualsiasi.length ? Math.max(...qualsiasi) : null });
    }
    for (const c of GARE) {
      const g = grezzo.get(c);
      if (g.adulti == null) continue;
      const R = new Map();
      const fonte = new Map();
      for (const a of eta) {
        const x = g.perEta.get(a);
        if (x.ok) {
          R.set(a, x.r);
          fonte.set(a, 'diretta');
          continue;
        }
        const v = vicine(c).find((y) => grezzo.get(y).perEta.get(a)?.ok && grezzo.get(y).adulti);
        if (v) {
          R.set(a, (grezzo.get(v).perEta.get(a).r / grezzo.get(v).adulti) * g.adulti);
          fonte.set(a, `vicina ${v}`);
          continue;
        }
        const rapporti = GARE.filter((y) => grezzo.get(y).perEta.get(a)?.ok && grezzo.get(y).adulti)
          .map((y) => grezzo.get(y).perEta.get(a).r / grezzo.get(y).adulti);
        if (rapporti.length) {
          R.set(a, media(rapporti) * g.adulti);
          fonte.set(a, 'media delle gare');
        } else {
          R.set(a, null);
          fonte.set(a, 'mancante');
        }
      }
      const liv = new Map();
      for (const a of eta) {
        liv.set(a, R.get(a) == null ? null : media([a - 1, a, a + 1].map((b) => R.get(b)).filter((x) => x != null)));
      }
      const definite = eta.filter((a) => liv.get(a) != null);
      if (!definite.length) continue;
      let adulta = definite[0];
      for (const a of definite) if (liv.get(a) > liv.get(adulta)) adulta = a;
      const radulti = liv.get(adulta);
      const mono = new Map();
      let corrente = liv.get(definite[0]);
      for (const a of eta) {
        if (a > adulta) {
          mono.set(a, radulti);
          continue;
        }
        if (liv.get(a) != null) corrente = Math.max(corrente, liv.get(a));
        mono.set(a, corrente);
      }
      const gap = new Map(eta.map((a) => [a, a >= adulta ? 0 : radulti - mono.get(a)]));
      esito.set(`${sx}|${c}`, {
        finestra: w, grezzo: g.perEta, fonte, livellato: mono, adulti: radulti, adulta, gap, quota, etaMin, etaMax,
      });
    }
  }
  return esito;
}

/** Bonus età = quota × distanza dai migliori adulti (0 dall'età adulta in poi). */
export function bonusEta(rif, sx, c, eta, quota = QUOTA) {
  const x = rif?.get(`${sx}|${c}`);
  if (!x || eta > x.etaMax) return 0;
  return quota * (x.gap.get(Math.max(eta, x.etaMin)) ?? 0);
}

/** Riferimenti di tutte le stagioni, con quelle povere di dati che prendono quelli della stagione più vicina. */
function riferimentiTutte(record, primi, esistenti, opzioni, filtro = () => true) {
  const conta = new Map();
  for (const r of record) if (filtro(r) && r.st <= ULTIMA_CONCLUSA) conta.set(`${r.st}|${r.a.sx}`, (conta.get(`${r.st}|${r.a.sx}`) ?? 0) + 1);
  const mediaUltime = (sx) => media(STAGIONI_TARATURA.map((s) => conta.get(`${s}|${sx}`) ?? 0));
  const abbastanza = (s) => ['M', 'F'].every((sx) => (conta.get(`${s}|${sx}`) ?? 0) >= 0.4 * mediaUltime(sx));
  const c = concluse(esistenti);
  const buone = c.filter(abbastanza);
  const rif = new Map();
  const daStagione = {};
  for (const s of c) {
    const usa = abbastanza(s) ? s : [...buone].sort((p, q) => Math.abs(p - s) - Math.abs(q - s) || q - p)[0];
    if (usa !== s) daStagione[s] = usa;
    if (!rif.has(usa)) rif.set(usa, riferimenti(usa, primi, esistenti, opzioni));
    rif.set(s, rif.get(usa));
  }
  // Stagione in corso: i riferimenti dell'ultima conclusa.
  rif.set(IN_CORSO, rif.get(ULTIMA_CONCLUSA));
  daStagione[IN_CORSO] = ULTIMA_CONCLUSA;
  return { rif, daStagione, conta };
}

/* ---------- indici ---------- */

/** Indice di oggi: punti con la tabella della data, la vasca migliore, 50/30/20 riproporzionato. */
export function indiceOggi(r) {
  const migliori = [...r.gare].map(([c, g]) => [c, Math.max(g[25]?.pV ?? 0, g[50]?.pV ?? 0)])
    .filter(([, p]) => p > 0).sort((p, q) => q[1] - p[1]).slice(0, 3);
  if (!migliori.length) return null;
  const pesi = PESI.slice(0, migliori.length);
  const tot = pesi.reduce((x, y) => x + y, 0);
  return {
    valore: Math.round(migliori.reduce((t, [, p], i) => t + p * pesi[i], 0) / tot), gare: migliori.map(([c]) => c), migliore: migliori[0][0], completo: migliori.length >= 3,
  };
}

/** 50/30/20 dei 3 punteggi più alti (le gare che mancano valgono 0). `f`: [[gara, punteggio], …]. */
function tre(f) {
  if (!f.length) return null;
  const ord = [...f].sort((p, q) => q[1] - p[1]);
  const t = ord.slice(0, 3);
  return {
    valore: Math.round(t.reduce((s, [, x], i) => s + x * PESI[i], 0)),
    completo: ord.length >= 3,
    gare: t.map(([c]) => c),
    migliore: ord[0][0],
    f: t.map(([, x]) => Math.round(x)),
  };
}

/* ---------- rapporto M2 ---------- */

/** Rapporti M2 di un insieme di record: quota di "gara migliore" / quota di prestazioni. */
export function rapportiM2(insieme, punteggio) {
  const migliore = new Map();
  const prestazioni = new Map();
  let nm = 0;
  let np = 0;
  for (const r of insieme) {
    const f = punteggio(r);
    if (!f.length) continue;
    let top = f[0];
    for (const x of f) if (x[1] > top[1]) top = x;
    migliore.set(top[0], (migliore.get(top[0]) ?? 0) + 1);
    nm++;
    for (const [c] of f) {
      prestazioni.set(c, (prestazioni.get(c) ?? 0) + 1);
      np++;
    }
  }
  const esito = new Map();
  for (const c of GARE) {
    const p = prestazioni.get(c) ?? 0;
    if (!p) continue;
    esito.set(c, { rapporto: ((migliore.get(c) ?? 0) / nm) / (p / np), prestazioni: p, migliore: migliore.get(c) ?? 0 });
  }
  return esito;
}

/* ---------- bozza 3.2: correzione delle gare per livello ---------- */

const MIN_PRESTAZIONI = 300;
const vicineFasce = (fa) => {
  const i = FASCE.indexOf(fa);
  return FASCE.map((f, j) => [f, Math.abs(i - j)]).filter(([, d]) => d > 0).sort((p, q) => p[1] - q[1]).map(([f]) => f);
};
const pesoLivello = (x, lm, la) => (la > lm ? Math.min(1, Math.max(0, (x - lm) / (la - lm))) : 0);
const media10 = (xs) => {
  const s = [...xs].sort((p, q) => q - p).slice(0, 10);
  return s.length ? media(s) : null;
};

/* ---------- tutto insieme ---------- */

/**
 * Il calcolo preciso della versione finale (bozza 3.2 della prova 3, con la Z dal 1994/95), senza arrotondamenti.
 * Torna i riferimenti (D, R, Z, E, S) e `punteggiEsatti(r)`, il punteggio di ogni gara di un record.
 */
export function calcolaRiferimenti(atleti, log = () => {}) {
  const record = recordDi(atleti);
  const esistenti = [...new Set(record.map((r) => r.st))].sort((p, q) => p - q);
  const concl = concluse(esistenti);
  log(`Stagioni-atleta: ${record.length} (da Categoria ${record.filter((r) => r.cat).length}), stagioni ${esistenti[0]}-${esistenti[esistenti.length - 1]}.`);

  // 2. Vasca: K (mediana ripetuta) per sesso e fascia; D = parte "vasca" della K (0 nel 100 misti).
  const { K, info: infoK } = calcolaK(record);
  const D = new Map();
  for (const [chiave, m] of K) {
    for (const c of GARE) {
      const k25 = m.get(`${c}|25`);
      const k50 = m.get(`${c}|50`);
      D.set(`${chiave}|${c}`, c === '100MI' || !k25 || !k50 ? 0 : k25.k - k50.k);
    }
  }
  const dDi = (sx, eta, c) => D.get(`${sx}|${fascia(sx, eta)}|${c}`) ?? 0;
  for (const r of record) {
    r.pp = new Map();
    for (const [c, g] of r.gare) {
      let m = null;
      for (const v of [25, 50]) {
        if (!g[v]?.pN) continue;
        const x = g[v].pN - (v === 25 ? dDi(r.a.sx, r.eta, c) : 0);
        if (m == null || x > m) m = x;
      }
      if (m != null) r.pp.set(c, m);
    }
  }

  // 3. Bonus età: S−2, S−1, S, tutte le età dai 9 anni, punteggi P'.
  const primi = primiPerEta(record, (r) => r.pp, 9, 30);
  const { rif, daStagione } = riferimentiTutte(record, primi, esistenti, { etaMin: 9, etaMax: 30, finestra: finestra3 });

  // 4. Correzione d'epoca, per stagione e sesso, dai 3 migliori adulti (18 e oltre) di ogni gara.
  const T3 = new Map(); // "st|sx|c" -> { t3, adulti }
  {
    const tab = new Map();
    for (const r of record) {
      if (r.eta < 18 || r.st > ULTIMA_CONCLUSA) continue;
      for (const [c, x] of r.pp) {
        const k = `${r.st}|${r.a.sx}|${c}`;
        if (!tab.has(k)) tab.set(k, { n: 0, top: [] });
        const t = tab.get(k);
        t.n++;
        t.top.push(x);
        if (t.top.length > 3) {
          t.top.sort((p, q) => q - p);
          t.top.length = 3;
        }
      }
    }
    for (const [k, t] of tab) T3.set(k, { t3: t.top.length >= 3 ? media(t.top) : null, adulti: t.n });
  }
  const livelloOggi = new Map();
  for (const sx of ['M', 'F']) {
    for (const c of GARE) {
      const xs = STAGIONI.map((s) => T3.get(`${s}|${sx}|${c}`)?.t3).filter((x) => x != null);
      if (xs.length) livelloOggi.set(`${sx}|${c}`, media(xs));
    }
  }
  // Z grezza: la mediana, tra le gare con almeno 10 adulti, di (livello di oggi − T3). Solo per le stagioni
  // con almeno 12 di queste gare ("stagioni valide").
  const zGrezza = new Map();
  const gareValide = new Map();
  const dettaglioZ = [];
  for (const s of concl) {
    for (const sx of ['M', 'F']) {
      const diff = [];
      for (const c of GARE) {
        const t = T3.get(`${s}|${sx}|${c}`);
        const o = livelloOggi.get(`${sx}|${c}`);
        const usata = t && t.adulti >= 10 && t.t3 != null && o != null;
        if (usata) diff.push(o - t.t3);
        dettaglioZ.push({
          s, sx, c, adulti: t?.adulti ?? 0, t3: t?.t3 ?? null, oggi: o ?? null, differenza: usata ? o - t.t3 : null,
        });
      }
      gareValide.set(`${s}|${sx}`, diff.length);
      if (diff.length >= MIN_GARE_Z) zGrezza.set(`${s}|${sx}`, mediana(diff));
    }
  }
  // Z = media della Z grezza della stagione e delle due vicine (quelle valide). Prima della prima stagione
  // valida, la Z di quella; la stagione in corso usa quella dell'ultima conclusa.
  const Z = new Map();
  const primaValida = {};
  for (const sx of ['M', 'F']) {
    // La prima stagione valida da cui sono valide tutte fino a oggi (una stagione valida isolata negli anni '80,
    // seguita da stagioni senza dati, non conta): con i dati di oggi il 1994/95.
    let da = ULTIMA_CONCLUSA;
    while (zGrezza.has(`${da - 1}|${sx}`)) da--;
    primaValida[sx] = zGrezza.has(`${da}|${sx}`) ? da : ULTIMA_CONCLUSA;
    let ultima = 0;
    for (const s of concl.filter((y) => y >= primaValida[sx])) {
      const xs = [s - 1, s, s + 1].map((y) => zGrezza.get(`${y}|${sx}`)).filter((x) => x != null);
      if (xs.length) ultima = media(xs);
      Z.set(`${s}|${sx}`, ultima);
    }
    for (const s of concl.filter((y) => y < primaValida[sx])) Z.set(`${s}|${sx}`, Z.get(`${primaValida[sx]}|${sx}`) ?? 0);
    Z.set(`${IN_CORSO}|${sx}`, Z.get(`${ULTIMA_CONCLUSA}|${sx}`) ?? 0);
  }
  const zDa = Math.min(primaValida.M, primaValida.F);
  const zDi = (s, sx) => Z.get(`${s}|${sx}`) ?? 0;

  // Punteggio prima della correzione delle gare: x = P' + bonus + Z.
  const xDi = (r, c, p, quota = QUOTA, conZ = true) => p + bonusEta(rif.get(r.st), r.a.sx, c, r.eta, quota) + (conZ ? zDi(r.st, r.a.sx) : 0);

  // 5. Correzione delle gare per livello: L medio, L alto, E alta ed E media per sesso e fascia (ultime 3 concluse).
  const par = new Map(); // "sx|fascia|c" -> { lm, la, ea, em, n, tarata, da }
  const taratura = {};
  const gruppi = new Map();
  for (const sx of ['M', 'F']) {
    for (const fa of FASCE) {
      const gruppo = record.filter((r) => STAGIONI_TARATURA.includes(r.st) && r.a.sx === sx && fascia(sx, r.eta) === fa);
      gruppi.set(`${sx}|${fa}`, gruppo);
      for (const c of GARE) {
        const xs = [];
        const perStagione = new Map();
        for (const r of gruppo) {
          const p = r.pp.get(c);
          if (p == null) continue;
          const x = xDi(r, c, p);
          xs.push(x);
          if (!perStagione.has(r.st)) perStagione.set(r.st, []);
          perStagione.get(r.st).push(x);
        }
        if (!xs.length) continue;
        par.set(`${sx}|${fa}|${c}`, {
          lm: mediana(xs), la: media([...perStagione.values()].map(media10)), n: xs.length, tarata: xs.length >= MIN_PRESTAZIONI,
        });
      }
    }
  }
  for (const sx of ['M', 'F']) {
    for (const fa of FASCE) {
      const chiave = `${sx}|${fa}`;
      const buone = GARE.filter((c) => par.get(`${chiave}|${c}`)?.tarata);
      const pesi = new Map(buone.map((c) => [c, par.get(`${chiave}|${c}`).n]));
      const pesata = (f) => buone.reduce((t, c) => t + f(c) * pesi.get(c), 0) / buone.reduce((t, c) => t + pesi.get(c), 0);
      const laMedio = pesata((c) => par.get(`${chiave}|${c}`).la);
      for (const c of buone) par.get(`${chiave}|${c}`).ea = par.get(`${chiave}|${c}`).la - laMedio;
      // Partenza di E media: metà della K in vasca da 50, con media pesata 0.
      const kk = K.get(chiave);
      const em = new Map(buone.map((c) => [c, (kk?.get(`${c}|50`)?.k ?? kk?.get(`${c}|25`)?.k ?? 0) / 2]));
      const centra = () => {
        const m = pesata((c) => em.get(c));
        for (const c of buone) em.set(c, em.get(c) - m);
      };
      centra();
      const gruppo = gruppi.get(chiave).filter((r) => [...r.pp.keys()].filter((c) => buone.includes(c)).length >= 3);
      const xs = gruppo.map((r) => [r, [...r.pp].filter(([c]) => buone.includes(c)).map(([c, p]) => [c, xDi(r, c, p)])]);
      const passo = new Map(buone.map((c) => [c, 1]));
      const segno = new Map();
      let giro = 0;
      let rapporti = null;
      let convergente = false;
      for (; giro <= 100; giro++) {
        rapporti = rapportiM2(xs, ([, f]) => f.map(([c, x]) => {
          const p = par.get(`${chiave}|${c}`);
          const w = pesoLivello(x, p.lm, p.la);
          return [c, x - ((1 - w) * em.get(c) + w * p.ea)];
        }));
        convergente = [...rapporti].every(([, y]) => y.rapporto >= 0.9 && y.rapporto <= 1.1);
        if (convergente || giro === 100) break;
        for (const [c, y] of rapporti) {
          const l = Math.log(Math.min(5, Math.max(0.1, y.rapporto)));
          const sg = Math.sign(l);
          if (segno.has(c) && sg && segno.get(c) && sg !== segno.get(c)) passo.set(c, passo.get(c) / 2);
          if (sg) segno.set(c, sg);
          em.set(c, em.get(c) + 20 * passo.get(c) * l);
        }
        centra();
      }
      for (const c of buone) par.get(`${chiave}|${c}`).em = em.get(c);
      taratura[chiave] = {
        atleti: gruppo.length,
        giri: giro,
        convergente,
        rapporti: Object.fromEntries([...rapporti].map(([c, y]) => [c, { rapporto: arrotonda(y.rapporto, 2), prestazioni: y.prestazioni }])),
        nonTarate: GARE.filter((c) => !buone.includes(c)),
      };
    }
  }
  // Gare con meno di 300 prestazioni: E media, E alta e livelli della fascia vicina (stesso sesso, stessa gara).
  for (const sx of ['M', 'F']) {
    for (const fa of FASCE) {
      for (const c of GARE) {
        const k = `${sx}|${fa}|${c}`;
        if (par.get(k)?.tarata) continue;
        const v = vicineFasce(fa).find((f) => par.get(`${sx}|${f}|${c}`)?.tarata);
        const n = par.get(k)?.n ?? 0;
        const q = v ? par.get(`${sx}|${v}|${c}`) : null;
        par.set(k, {
          lm: q?.lm ?? 0, la: q?.la ?? 0, ea: q?.ea ?? 0, em: q?.em ?? 0, n, tarata: false, da: v ?? 'nessuna',
        });
      }
    }
  }
  const eDi = (sx, eta, c, x) => {
    const p = par.get(`${sx}|${fascia(sx, eta)}|${c}`);
    if (!p) return 0;
    const w = pesoLivello(x, p.lm, p.la);
    return (1 - w) * p.em + w * p.ea;
  };
  // 6. S = media su tutte le gare di (L alto M − L alto F) nella fascia 18 e oltre, dopo la correzione.
  const laCorretto = (sx, c) => {
    const perStagione = new Map();
    for (const r of gruppi.get(`${sx}|18 e oltre`)) {
      const p = r.pp.get(c);
      if (p == null) continue;
      const x = xDi(r, c, p);
      if (!perStagione.has(r.st)) perStagione.set(r.st, []);
      perStagione.get(r.st).push(x - eDi(sx, r.eta, c, x));
    }
    return perStagione.size ? media([...perStagione.values()].map(media10)) : null;
  };
  const compS = GARE.map((c) => ({ c, m: laCorretto('M', c), f: laCorretto('F', c) })).filter((x) => x.m != null && x.f != null);
  for (const x of compS) x.diff = x.m - x.f;
  const S = media(compS.map((x) => x.diff));

  // 7. Punteggio finale di una gara = P' + bonus età + Z − E (+ S per le femmine).
  const punteggiEsatti = (r, { conS = true, togliBonus = false } = {}) => [...r.pp].map(([c, p]) => {
    const x = xDi(r, c, p);
    let f = x - eDi(r.a.sx, r.eta, c, x);
    if (togliBonus) f -= bonusEta(rif.get(r.st), r.a.sx, c, r.eta);
    return [c, f + (conS && r.a.sx === 'F' ? S : 0)];
  });
  return {
    record, esistenti, concl, K, infoK, D, rif, daStagione, T3, dettaglioZ, zGrezza, gareValide, Z, zDa, primaValida, par, taratura, compS, S, punteggiEsatti,
  };
}

/* ---------- il documento per l'app ---------- */

const d1 = (x) => Math.round((x ?? 0) * 10) / 10;

/** Bonus età di una stagione: { "sesso|gara": [bonus dai 9 ai 30 anni] }, arrotondati al decimo. */
function bonusDocumento(rifStagione) {
  const B = {};
  for (const [k, y] of rifStagione ?? []) {
    const riga = [];
    for (let a = 9; a <= 30; a++) riga.push(d1(QUOTA * (y.gap.get(a) ?? 0)));
    B[k] = riga;
  }
  return B;
}

/**
 * Il documento per l'app (ic/rif) e i bonus di ogni stagione conclusa (ic/b), con i numeri arrotondati al decimo.
 * `tab`: tabella dei tempi base; D e G (E media, E alta, L medio, L alto) per "sesso|fascia" e gara nell'ordine di GARE.
 */
export function documentoApp(x) {
  const D = {};
  const G = {};
  for (const sx of ['M', 'F']) {
    for (const fa of FASCE) {
      const k = `${sx}|${fa}`;
      D[k] = GARE.map((c) => d1(x.D.get(`${k}|${c}`)));
      G[k] = GARE.flatMap((c) => {
        const p = x.par.get(`${k}|${c}`);
        return [d1(p?.em), d1(p?.ea), d1(p?.lm), d1(p?.la)];
      });
    }
  }
  const Z = { M: {}, F: {} };
  for (const s of x.concl.filter((y) => y >= x.zDa)) for (const sx of ['M', 'F']) Z[sx][`s${s}`] = d1(x.Z.get(`${s}|${sx}`));
  const rif = {
    conclusa: ULTIMA_CONCLUSA,
    tab: TABELLA_UNICA,
    eta0: 9,
    eta1: 30,
    zDa: x.zDa,
    D,
    G,
    S: d1(x.S),
    Z,
    B: bonusDocumento(x.rif.get(ULTIMA_CONCLUSA)),
  };
  const bonus = {};
  for (const s of x.concl) bonus[s] = bonusDocumento(x.rif.get(s));
  const testo = JSON.stringify(rif);
  const versione = `${ULTIMA_CONCLUSA}|${createHash('sha256').update(testo + JSON.stringify(bonus)).digest('hex').slice(0, 10)}`;
  rif.v = versione;
  return { rif, bonus, versione };
}

/* ---------- controlli con il codice dell'app ---------- */

const risultatiDi = (r) => [...r.gare].flatMap(([c, g]) => [25, 50].filter((v) => g[v]?.t).map((v) => ({ c, v, t: g[v].t })));

/** Punteggi e indice di ogni record con il codice dell'app e il documento arrotondato; confronto con il calcolo esatto. */
export function conModulo(x, doc) {
  const confronto = {
    record: 0, uguali: 0, diversi: 0, scartoMassimo: 0, perScarto: {},
  };
  for (const r of x.record) {
    r.oggi = indiceOggi(r);
    r.esatto = tre(x.punteggiEsatti(r));
    const bonus = bonusStagione(doc.rif, r.st, doc.bonus);
    r.fMod = punteggiGare(risultatiDi(r), { sx: r.a.sx, y: r.a.y }, r.st, doc.rif, bonus);
    const m = indiceDaPunteggi(r.fMod);
    r.modulo = m ? { ...m, migliore: [...r.fMod].sort((p, q) => q[1] - p[1])[0][0] } : null;
    if (!r.esatto || !r.modulo) continue;
    confronto.record++;
    const d = Math.abs(r.esatto.valore - r.modulo.valore);
    if (d === 0) confronto.uguali++;
    else confronto.diversi++;
    confronto.scartoMassimo = Math.max(confronto.scartoMassimo, d);
    confronto.perScarto[d] = (confronto.perScarto[d] ?? 0) + 1;
  }
  return confronto;
}

const INDICI = [['oggi', 'Indice di oggi'], ['esatto', 'Nuovo, calcolo esatto'], ['modulo', 'Nuovo, codice dell\'app']];
const val = (r, chi) => r[chi]?.valore;
const punteggiOggi = (r) => [...r.gare].map(([c, g]) => [c, Math.max(g[25]?.pV ?? 0, g[50]?.pV ?? 0)]).filter(([, p]) => p > 0);

function concordanza(a, b) {
  let si = 0;
  let no = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const da = a[i] - a[j];
      const db = b[i] - b[j];
      if (!da || !db) continue;
      if ((da > 0) === (db > 0)) si++;
      else no++;
    }
  }
  return [si, no];
}

export function misuraM1({ record, perChiave }) {
  const esito = {};
  for (const tipo of ['stessaManifestazione', 'migliorTempoStagione']) {
    const gruppi = new Map();
    for (const r of record) {
      if (!STAGIONI.includes(r.st) || !r.cat) continue;
      const p = perChiave.get(`${r.a.k}|${r.st - 1}`);
      if (!p?.cat || !p.oggi || !p.esatto?.completo || !p.modulo?.completo) continue;
      for (const [c, g] of r.gare) {
        for (const v of [25, 50]) {
          if (!g[v]) continue;
          if (tipo === 'stessaManifestazione' && (!g[v].l || !g[v].d)) continue;
          const chiave = [r.st, r.a.sx, r.eta, c, v, ...(tipo === 'stessaManifestazione' ? [g[v].d, g[v].l] : [])].join('|');
          if (!gruppi.has(chiave)) gruppi.set(chiave, { t: [], oggi: [], esatto: [], modulo: [] });
          const y = gruppi.get(chiave);
          y.t.push(-g[v].t);
          for (const [chi] of INDICI) y[chi].push(p[chi].valore);
        }
      }
    }
    const tot = Object.fromEntries(INDICI.map(([chi]) => [chi, [0, 0]]));
    for (const y of gruppi.values()) {
      if (y.t.length < 2) continue;
      for (const [chi] of INDICI) {
        const [si, no] = concordanza(y.t, y[chi]);
        tot[chi][0] += si;
        tot[chi][1] += no;
      }
    }
    esito[tipo] = Object.fromEntries(INDICI.map(([chi]) => [chi, { percentuale: arrotonda((100 * tot[chi][0]) / (tot[chi][0] + tot[chi][1])), coppie: tot[chi][0] + tot[chi][1] }]));
  }
  return esito;
}

const quoteM2 = (insieme, punteggiDi) => {
  const r = rapportiM2(insieme, punteggiDi);
  return Object.fromEntries(GARE.map((c) => [c, arrotonda(r.get(c)?.rapporto, 2)]));
};
const ampiezza = (q) => {
  const xs = Object.values(q).filter((y) => y != null);
  return xs.length ? [Math.min(...xs), Math.max(...xs)] : null;
};

export function misuraM2({ misurati, punteggiEsatti }) {
  const pop = misurati.filter((r) => r.esatto.completo);
  const punteggiDi = { oggi: punteggiOggi, esatto: (r) => punteggiEsatti(r), modulo: (r) => r.fMod };
  const primiSquadra = (chi) => {
    const per = new Map();
    for (const r of pop) {
      const k = `${r.st}|${r.soc}`;
      if (!per.has(k)) per.set(k, []);
      per.get(k).push(r);
    }
    return [...per.values()].flatMap((xs) => [...xs].sort((p, q) => val(q, chi) - val(p, chi)).slice(0, 10));
  };
  const esito = { atleti: pop.length };
  for (const [chi] of INDICI) {
    const gruppi = {
      tutti: quoteM2(pop, punteggiDi[chi]),
      maschi: quoteM2(pop.filter((r) => r.a.sx === 'M'), punteggiDi[chi]),
      femmine: quoteM2(pop.filter((r) => r.a.sx === 'F'), punteggiDi[chi]),
      primi10Squadre: quoteM2(primiSquadra(chi), punteggiDi[chi]),
    };
    for (const sx of ['M', 'F']) {
      for (const fa of FASCE.slice(1)) gruppi[`${sx} ${fa}`] = quoteM2(pop.filter((r) => r.a.sx === sx && fascia(sx, r.eta) === fa), punteggiDi[chi]);
    }
    esito[chi] = { gruppi, ampiezze: Object.fromEntries(Object.entries(gruppi).map(([k, q]) => [k, ampiezza(q)])) };
  }
  return esito;
}

const etichettaEta = (a) => (a >= 25 ? '25+' : String(a));
function m3Di(pop, valore) {
  const esito = {};
  for (const sx of ['M', 'F']) {
    const tutti = new Map();
    const primi = new Map();
    let nt = 0;
    let np = 0;
    for (const st of STAGIONI) {
      const xs = pop.filter((r) => r.st === st && r.a.sx === sx).map((r) => [r, valore(r)]).sort((p, q) => q[1] - p[1]);
      const quanti = Math.ceil(xs.length / 10);
      xs.forEach(([r], i) => {
        const e = etichettaEta(r.eta);
        tutti.set(e, (tutti.get(e) ?? 0) + 1);
        nt++;
        if (i < quanti) {
          primi.set(e, (primi.get(e) ?? 0) + 1);
          np++;
        }
      });
    }
    esito[sx] = Object.fromEntries([...tutti.keys()].sort((p, q) => parseInt(p, 10) - parseInt(q, 10))
      .map((e) => [e, { rapporto: arrotonda(((primi.get(e) ?? 0) / np) / (tutti.get(e) / nt), 2), atleti: tutti.get(e) }]));
  }
  return esito;
}
export function misuraM3({ misurati }) {
  const pop = misurati.filter((r) => r.esatto.completo);
  return Object.fromEntries(INDICI.map(([chi]) => [chi, m3Di(pop, (r) => val(r, chi))]));
}

const pearson = (x, y) => {
  const mx = media(x);
  const my = media(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
};
const ranghi = (x) => {
  const ord = x.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]);
  const r = new Array(x.length);
  for (let i = 0; i < ord.length;) {
    let j = i;
    while (j + 1 < ord.length && ord[j + 1][0] === ord[i][0]) j++;
    for (let h = i; h <= j; h++) r[ord[h][1]] = (i + j) / 2;
    i = j + 1;
  }
  return r;
};
const spearman = (x, y) => pearson(ranghi(x), ranghi(y));

export function misuraM4({ record, perChiave }) {
  const esito = {};
  for (const st of [STAGIONI[0] - 1, ...STAGIONI.slice(0, -1)]) {
    const coppie = [];
    for (const r of record) {
      if (r.st !== st || !r.cat || !r.esatto?.completo) continue;
      const b = perChiave.get(`${r.a.k}|${st + 1}`);
      if (b?.cat && b.esatto?.completo) coppie.push([r, b]);
    }
    const riga = { atleti: coppie.length };
    const gruppi = new Map();
    for (const [a, b] of coppie) {
      const k = `${a.a.sx}|${a.eta}`;
      if (!gruppi.has(k)) gruppi.set(k, []);
      gruppi.get(k).push([a, b]);
    }
    for (const [chi] of INDICI) {
      let somma = 0;
      let n = 0;
      for (const xs of gruppi.values()) {
        if (xs.length < 30) continue;
        const c = pearson(xs.map(([a]) => val(a, chi)), xs.map(([, b]) => val(b, chi)));
        if (c == null) continue;
        somma += c * xs.length;
        n += xs.length;
      }
      riga[chi] = arrotonda(somma / n, 3);
    }
    esito[`${st}→${st + 1}`] = riga;
  }
  return esito;
}

export function misuraM5({ misurati }) {
  const pop = misurati.filter((r) => r.esatto.completo);
  const esito = { vasca: {}, sesso: {} };
  const solo = (v) => pop.filter((r) => [...r.gare.values()].every((g) => g[v] && !g[v === 25 ? 50 : 25]));
  const s25 = solo(25);
  const s50 = solo(50);
  for (const [chi] of INDICI) {
    const tutti = pop.map((r) => val(r, chi));
    const m = media(tutti);
    const ds = Math.sqrt(media(tutti.map((x) => (x - m) ** 2)));
    const a = media(s25.map((r) => val(r, chi)));
    const b = media(s50.map((r) => val(r, chi)));
    esito.vasca[chi] = {
      solo25: s25.length, solo50: s50.length, differenza: arrotonda(a - b), differenzaInDeviazioni: arrotonda((a - b) / ds, 2),
    };
    let nf = 0;
    let n = 0;
    let pf = 0;
    let p = 0;
    for (const st of STAGIONI) {
      const xs = pop.filter((r) => r.st === st).sort((x, y) => val(y, chi) - val(x, chi));
      const quanti = Math.ceil(xs.length / 10);
      xs.forEach((r, i) => {
        n++;
        if (r.a.sx === 'F') nf++;
        if (i < quanti) {
          p++;
          if (r.a.sx === 'F') pf++;
        }
      });
    }
    esito.sesso[chi] = arrotonda(pf / p / (nf / n), 2);
  }
  return esito;
}

/** M7: l'indice da ragazzi (2015/16-2019/20) e la forza da adulto (20 anni M, 19 F, senza bonus e senza S). */
export function misuraM7({ record, perChiave, punteggiEsatti }) {
  const esito = {};
  const tot = {
    n: 0, sp: {}, si: {}, no: {},
  };
  for (const sx of ['M', 'F']) {
    const [da, a, adulta] = sx === 'M' ? [14, 17, 20] : [13, 16, 19];
    const punti2 = [];
    for (const r of record) {
      if (r.a.sx !== sx || r.st < 2015 || r.st > 2019 || r.eta < da || r.eta > a || !r.cat || r.pp.size < 3) continue;
      const adulto = perChiave.get(`${r.a.k}|${r.a.y + adulta - 1}`);
      if (!adulto || adulto.pp.size < 3 || adulto.st > ULTIMA_CONCLUSA) continue;
      punti2.push([r, tre(punteggiEsatti(adulto, { togliBonus: true, conS: false })).valore]);
    }
    esito[sx] = { atletiStagione: punti2.length };
    const y = punti2.map(([, f]) => f);
    for (const [chi] of INDICI) {
      const x = punti2.map(([r]) => val(r, chi));
      const c = spearman(x, y);
      const [si, no] = concordanza(x, y);
      esito[sx][chi] = { spearman: arrotonda(c, 3), coppieIndovinate: arrotonda((100 * si) / (si + no)) };
      tot.sp[chi] = (tot.sp[chi] ?? 0) + c * punti2.length;
      tot.si[chi] = (tot.si[chi] ?? 0) + si;
      tot.no[chi] = (tot.no[chi] ?? 0) + no;
    }
    tot.n += punti2.length;
  }
  esito.insieme = Object.fromEntries(INDICI.map(([chi]) => [chi, { spearman: arrotonda(tot.sp[chi] / tot.n, 3), coppieIndovinate: arrotonda((100 * tot.si[chi]) / (tot.si[chi] + tot.no[chi])) }]));
  return esito;
}

/** M8: per ogni gara, livello dei primi 10 adulti (18 e oltre) dopo la correzione, senza S, media delle ultime 3. */
export function misuraM8({ record, punteggiEsatti, S }) {
  const di = {
    oggi: punteggiOggi,
    esatto: (r) => punteggiEsatti(r, { conS: false }),
    modulo: (r) => r.fMod.map(([c, x]) => [c, x - (r.a.sx === 'F' ? S : 0)]),
  };
  const esito = {};
  for (const sx of ['M', 'F']) {
    const adulti = record.filter((r) => r.a.sx === sx && r.eta >= 18 && STAGIONI.includes(r.st));
    const righe = {};
    for (const [chi, fn] of Object.entries(di)) {
      const per = new Map();
      for (const r of adulti) {
        for (const [c, x] of fn(r)) {
          const k = `${c}|${r.st}`;
          if (!per.has(k)) per.set(k, []);
          per.get(k).push(x);
        }
      }
      for (const c of GARE) {
        const xs = STAGIONI.map((s) => per.get(`${c}|${s}`)).filter((y) => y?.length >= 10).map(media10);
        righe[c] ??= {};
        righe[c][chi] = xs.length ? arrotonda(media(xs)) : null;
      }
    }
    const distanza = (chi) => {
      const xs = Object.values(righe).map((y) => y[chi]).filter((y) => y != null);
      return arrotonda(Math.max(...xs) - Math.min(...xs));
    };
    esito[sx] = { gare: righe, distanza: Object.fromEntries(INDICI.map(([chi]) => [chi, distanza(chi)])) };
  }
  return esito;
}

/**
 * Coppie di stagioni fuori dal controllo della continuità: costumoni (2007/08-2009/10) e Covid (2019/20), e due
 * coppie degli anni '90 con pochi adulti (1995/96→1996/97 e 1999/00→2000/01), accettate da Christian il 29/11/2026.
 */
export const COPPIE_ESCLUSE = ['1995→1996', '1999→2000', '2006→2007', '2007→2008', '2008→2009', '2009→2010', '2018→2019', '2019→2020'];
export const SOGLIA_CONTINUITA = 10;

/** M9: per ogni coppia di stagioni di fila dalla prima con la Z, la mediana della differenza dell'indice (stessi atleti). */
export function misuraContinuita({ record, perChiave }, da) {
  const righe = {};
  for (let s = da; s < ULTIMA_CONCLUSA; s++) {
    const adulti = Object.fromEntries(INDICI.map(([chi]) => [chi, []]));
    const tutti = Object.fromEntries(INDICI.map(([chi]) => [chi, []]));
    for (const r of record) {
      if (r.st !== s || !r.cat || !r.esatto?.completo) continue;
      const b = perChiave.get(`${r.a.k}|${s + 1}`);
      if (!b?.cat || !b.esatto?.completo) continue;
      for (const [chi] of INDICI) {
        const d = val(b, chi) - val(r, chi);
        tutti[chi].push(d);
        if (r.eta >= 20 && r.eta <= 26) adulti[chi].push(d);
      }
    }
    righe[`${s}→${s + 1}`] = {
      atletiAdulti: adulti.modulo.length,
      atletiTutti: tutti.modulo.length,
      adulti: Object.fromEntries(INDICI.map(([chi]) => [chi, arrotonda(mediana(adulti[chi]))])),
      tutti: Object.fromEntries(INDICI.map(([chi]) => [chi, arrotonda(mediana(tutti[chi]))])),
    };
  }
  const sintesi = {};
  for (const gruppo of ['adulti', 'tutti']) {
    sintesi[gruppo] = {};
    for (const [chi] of INDICI) {
      const xs = Object.values(righe).map((y) => y[gruppo][chi]).filter((y) => y != null);
      const m = mediana(xs);
      const scarti = Object.entries(righe).map(([k, y]) => [k, y[gruppo][chi] == null ? null : arrotonda(y[gruppo][chi] - m)]);
      const controllate = scarti.filter(([k, d]) => d != null && !COPPIE_ESCLUSE.includes(k));
      sintesi[gruppo][chi] = {
        mediana: arrotonda(m),
        scartoMassimo: arrotonda(Math.max(...scarti.filter(([, d]) => d != null).map(([, d]) => Math.abs(d)))),
        scartoMassimoControllate: arrotonda(Math.max(...controllate.map(([, d]) => Math.abs(d)))),
        fuori: controllate.filter(([, d]) => Math.abs(d) > SOGLIA_CONTINUITA).map(([k, d]) => `${k} (${d > 0 ? '+' : ''}${d})`),
        scarti: Object.fromEntries(scarti),
      };
    }
  }
  // Il controllo: con il codice dell'app, adulti e tutti.
  const fuori = [...new Set([...sintesi.adulti.modulo.fuori, ...sintesi.tutti.modulo.fuori])];
  return { righe, sintesi, superato: fuori.length === 0, fuori };
}

/* ---------- classifiche e anteprima per l'admin ---------- */

/** Classifiche dell'Indice del Lazio (solo atleti di Categoria) dalla prima stagione preparata di notte a oggi. */
export function classificheLazio(record, adesso) {
  const per = new Map();
  for (const r of record) {
    if (r.st < PRIMA_NOTTE || r.reg !== LAZIO || !r.cat || !r.modulo || eNascosto(r.a.k)) continue;
    const k = `${r.st}-indice3-${r.a.sx}`;
    if (!per.has(k)) per.set(k, []);
    per.get(k).push({
      k: r.a.k, n: r.a.n, y: r.a.y, s: r.soc, valore: r.modulo.valore, completo: r.modulo.completo, gare: r.modulo.gare,
    });
  }
  return [...per].map(([k, voci]) => ({
    percorso: `classifiche/${k}`,
    dati: datiClassificaIndice(voci, null, adesso, k.startsWith(`${IN_CORSO}-`)),
    voci: voci.length,
    complete: voci.filter((v) => v.completo).length,
  }));
}

const RIGHE_ANTEPRIMA = 20;
const SQUADRE_ANTEPRIMA = 8;

/**
 * Anteprima per l'admin (privato/anteprimaIndice): le squadre del Lazio con più atleti di Categoria nell'ultima
 * stagione conclusa, con l'indice nuovo della stagione e "di sempre" (codice dell'app) e quello di oggi accanto.
 */
export async function anteprimaSquadre({ rtdb, record, doc, adesso }) {
  const conta = new Map();
  for (const r of record) {
    if (r.st !== ULTIMA_CONCLUSA || r.reg !== LAZIO || !r.cat || !r.soc) continue;
    conta.set(r.soc, (conta.get(r.soc) ?? 0) + 1);
  }
  const scelte = [...conta].sort((p, q) => q[1] - p[1]).slice(0, SQUADRE_ANTEPRIMA);
  const indice = { ...doc, conclusa: ULTIMA_CONCLUSA };
  const squadre = [];
  for (const [nome] of scelte) {
    const id = chiaveSquadra(nome);
    const grezzo = await rtdb.leggi(`sqs/${id}`);
    const sq = squadraDaStagioni(grezzo);
    if (!sq) continue;
    const membri = new Map(sq.m.map((r) => {
      const [k, n, y, sx, da, a] = String(r).split('|');
      return [k, {
        n, y: Number(y) || null, sx, da, a,
      }];
    }));
    const anni = annidiNascita(sq.m);
    const nomeDi = (k) => membri.get(k)?.n ?? k;
    const st = String(ULTIMA_CONCLUSA);
    const tab = sq.stagioni[st]?.t ?? {};
    const vecchiStagione = new Map(indiciStagione(soloCategoria(tab, st, anni), punti).map((v) => [v.k, v.valore]));
    const nuoviStagione = indiciSquadraStagione(tab, membri, st, doc.rif, bonusStagione(doc.rif, st, doc.bonus))
      .filter((v) => !eNascosto(v.k));
    const vecchioSempre = new Map((leggiRiassuntoSquadra(riassuntoSquadra(grezzo, punti))?.ic ?? []).map((v) => [v.k, v.valore]));
    const nuoviSempre = indiciSquadraSempre(sq, indice, ULTIMA_CONCLUSA).filter((v) => !eNascosto(v.k));
    const riga = (v, vecchio) => ({
      n: nomeDi(v.k),
      y: membri.get(v.k)?.y ?? null,
      sx: v.sx,
      valore: v.valore,
      completo: v.completo,
      ...(v.gare ? { gare: v.gare.join(' ') } : {}),
      ...(v.stagioni != null ? { stagioni: v.stagioni, inCorso: !!v.inCorso } : {}),
      vecchio: vecchio.get(v.k) ?? null,
    });
    const elenco = (voci, vecchio) => [
      ...voci.filter((v) => v.completo).slice(0, RIGHE_ANTEPRIMA).map((v) => riga(v, vecchio)),
      ...voci.filter((v) => !v.completo).slice(0, 3).map((v) => riga(v, vecchio)),
    ];
    squadre.push({
      n: sq.n,
      stagione: {
        st,
        atleti: nuoviStagione.length,
        senzaMinimo: nuoviStagione.filter((v) => !v.completo).length,
        righe: elenco(nuoviStagione, vecchiStagione),
      },
      sempre: {
        atleti: nuoviSempre.length,
        senzaMinimo: nuoviSempre.filter((v) => !v.completo).length,
        righe: elenco(nuoviSempre, vecchioSempre),
      },
    });
  }
  return { agg: comeData(adesso), stagione: String(ULTIMA_CONCLUSA), squadre };
}

/* ---------- uscite (solo numeri) ---------- */

function csvLivelli(par, taratura) {
  const righe = ['sesso,fascia,gara,prestazioni,tarata,presa_da,E_media,E_alta,L_medio,L_alto,rapporto_M2_finale'];
  for (const sx of ['M', 'F']) {
    for (const fa of FASCE) {
      for (const c of GARE) {
        const p = par.get(`${sx}|${fa}|${c}`);
        if (!p) continue;
        const r = taratura[`${sx}|${fa}`]?.rapporti?.[c]?.rapporto ?? '';
        righe.push([sx, `"${fa}"`, c, p.n, p.tarata ? 'sì' : 'no', p.da ? `"${p.da}"` : '', arrotonda(p.em), arrotonda(p.ea), arrotonda(p.lm), arrotonda(p.la), r].join(','));
      }
    }
  }
  return `${righe.join('\n')}\n`;
}

function csvZ(x) {
  const righe = ['stagione,sesso,gare_valide,Z_grezza,Z,Z_nel_documento'];
  for (const s of x.concl) {
    for (const sx of ['M', 'F']) {
      const z = x.Z.get(`${s}|${sx}`);
      righe.push([s, sx, x.gareValide.get(`${s}|${sx}`) ?? 0, arrotonda(x.zGrezza.get(`${s}|${sx}`)), arrotonda(z), s >= x.zDa ? d1(z) : `come ${x.zDa}`].join(','));
    }
  }
  return `${righe.join('\n')}\n`;
}

function csvT3(dettaglio) {
  const righe = ['stagione,sesso,gara,adulti,T3,livello_di_oggi,differenza_usata'];
  for (const y of dettaglio) righe.push([y.s, y.sx, y.c, y.adulti, arrotonda(y.t3), arrotonda(y.oggi), arrotonda(y.differenza)].join(','));
  return `${righe.join('\n')}\n`;
}

function csvContinuita(m9) {
  const righe = ['stagioni,esclusa,atleti_20_26,oggi_20_26,nuovo_20_26,scarto_nuovo_20_26,atleti_tutti,oggi_tutti,nuovo_tutti,scarto_nuovo_tutti'];
  for (const [k, y] of Object.entries(m9.righe)) {
    righe.push([k, COPPIE_ESCLUSE.includes(k) ? 'sì' : '', y.atletiAdulti, y.adulti.oggi, y.adulti.modulo, m9.sintesi.adulti.modulo.scarti[k],
      y.atletiTutti, y.tutti.oggi, y.tutti.modulo, m9.sintesi.tutti.modulo.scarti[k]].join(','));
  }
  righe.push(`mediana,,,${m9.sintesi.adulti.oggi.mediana},${m9.sintesi.adulti.modulo.mediana},,,${m9.sintesi.tutti.oggi.mediana},${m9.sintesi.tutti.modulo.mediana},`);
  return `${righe.join('\n')}\n`;
}

/* ---------- la corsa ---------- */

async function principale() {
  const cartella = process.argv[2] ?? 'esiti-indice';
  const forza = process.argv.includes('--forza');
  const senzaScrivere = process.argv.includes('--senza-scrivere');
  mkdirSync(cartella, { recursive: true });
  const inizio = Date.now();
  const log = (t) => console.log(t);
  const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
  const chiama = creaClientGoogle(creaGestoreToken(account));
  const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
  const db = creaFirestore(chiama, account.project_id);
  const scrivi = (f, testo) => writeFileSync(join(cartella, f), testo);

  // Una volta a stagione: si rifà solo quando c'è una stagione conclusa nuova (o con --forza).
  const prima = String((await rtdb.leggi('ic/v')) ?? '');
  if (!forza && prima.startsWith(`${ULTIMA_CONCLUSA}|`)) {
    log(`Riferimenti già calcolati per la stagione conclusa ${ULTIMA_CONCLUSA}/${String(ULTIMA_CONCLUSA + 1).slice(2)} (${prima}).`);
    scrivi('esito.json', JSON.stringify({ saltato: true, versione: prima }));
    return;
  }
  await caricaPrivato(db);

  const { atleti, letti } = await leggiTutti(rtdb, log);
  const scaricati = chiama.scaricati.rtdb;
  log(`Letti ${letti} atleti (${atleti.length} con tempi), ${Math.round(scaricati / 1e6)} MB in ${Math.round((Date.now() - inizio) / 1000)} s.`);

  const x = calcolaRiferimenti(atleti, log);
  const doc = documentoApp(x);
  const confronto = conModulo(x, doc);
  const perChiave = new Map(x.record.map((r) => [`${r.a.k}|${r.st}`, r]));
  const misurati = x.record.filter((r) => STAGIONI.includes(r.st) && r.cat && r.oggi && r.esatto && r.modulo);
  const ctx = {
    record: x.record, perChiave, misurati, punteggiEsatti: x.punteggiEsatti, S: doc.rif.S,
  };
  const misure = {
    M1: misuraM1(ctx), M2: misuraM2(ctx), M3: misuraM3(ctx), M4: misuraM4(ctx), M5: misuraM5(ctx), M7: misuraM7(ctx), M8: misuraM8(ctx),
  };
  const continuita = misuraContinuita(ctx, x.zDa);
  const byte = Buffer.byteLength(JSON.stringify(doc.rif));
  const byteBonus = Object.values(doc.bonus).reduce((t, b) => t + Buffer.byteLength(JSON.stringify(b)), 0);

  // Esiti (cifrati dal workflow): solo numeri.
  scrivi('documento-app.json', JSON.stringify(doc.rif, null, 1));
  scrivi('misure.json', JSON.stringify({
    stagioni: { inCorso: IN_CORSO, conclusa: ULTIMA_CONCLUSA, misurate: STAGIONI, zDa: x.zDa, primaStagioneValida: x.primaValida },
    confrontoConIlCalcoloEsatto: confronto,
    documento: { byte, byteBonusTutteLeStagioni: byteBonus, versione: doc.versione },
    S: arrotonda(x.S, 2),
    taratura: x.taratura,
    misure,
    continuita: { superato: continuita.superato, fuori: continuita.fuori, sintesi: continuita.sintesi },
  }, null, 1));
  scrivi('E-L.csv', csvLivelli(x.par, x.taratura));
  scrivi('Z.csv', csvZ(x));
  scrivi('T3.csv', csvT3(x.dettaglioZ));
  scrivi('continuita.csv', csvContinuita(continuita));

  const m1 = misure.M1.stessaManifestazione;
  const riassunto = [
    `Codice dell'app uguale al calcolo esatto in ${confronto.uguali} stagioni-atleta su ${confronto.record} (scarto massimo ${confronto.scartoMassimo})`,
    `M1 ${m1.oggi.percentuale}% oggi, ${m1.esatto.percentuale}% esatto, ${m1.modulo.percentuale}% app`,
    `Z dal ${x.zDa}/${String(x.zDa + 1).slice(2)}`,
    `continuità ${continuita.superato ? 'a posto' : `fuori: ${continuita.fuori.join(', ')}`}`,
    `documento ${Math.round(byte / 100) / 10} KB`,
  ].join('; ');
  log(riassunto);

  if (!continuita.superato && !forza) {
    // Il controllo della continuità non è passato: ci si ferma, niente scritture (lo decide Christian).
    scrivi('esito.json', JSON.stringify({ scritto: false, motivo: 'continuità', fuori: continuita.fuori }));
    console.log(`::warning title=Indice Cloro::Continuità fuori soglia (${continuita.fuori.join(', ')}): riferimenti non scritti.`);
    return;
  }
  if (senzaScrivere) {
    scrivi('esito.json', JSON.stringify({ scritto: false, motivo: 'senza-scrivere' }));
    return;
  }

  // Riferimenti per l'app e il controllore (Realtime Database).
  const adesso = new Date().toISOString();
  const voci = { 'ic/rif': JSON.stringify(doc.rif) };
  for (const [s, B] of Object.entries(doc.bonus)) voci[`ic/b/s${s}`] = JSON.stringify(B);
  await rtdb.aggiorna(voci);
  await rtdb.scrivi('ic/v', doc.versione);
  // Classifiche dell'Indice del Lazio (nuove, accanto a quelle di oggi finché l'app non cambia).
  const classifiche = classificheLazio(x.record, adesso);
  for (let i = 0; i < classifiche.length; i += 4) await db.scriviTanti(classifiche.slice(i, i + 4));
  // Anteprima delle squadre del Lazio, solo per l'admin.
  const anteprima = await anteprimaSquadre({
    rtdb, record: x.record, doc, adesso,
  });
  await db.scrivi('privato/anteprimaIndice', anteprima);
  scrivi('esito.json', JSON.stringify({
    scritto: true,
    versione: doc.versione,
    classifiche: classifiche.map((c) => ({ percorso: c.percorso, atleti: c.voci, conLeGareMinime: c.complete })),
    anteprima: anteprima.squadre.length,
  }));
  log(`Scritti ic/rif, ${Object.keys(doc.bonus).length} stagioni di bonus, ${classifiche.length} classifiche del Lazio e l'anteprima di ${anteprima.squadre.length} squadre (${Math.round(chiama.scaricati.rtdb / 1e6)} MB scaricati in tutto).`);
  if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, 'scritto=si\n', { flag: 'a' });
  console.log(process.env.GITHUB_ACTIONS ? `::notice title=Indice Cloro::${riassunto}` : riassunto);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  principale().catch((e) => {
    console.log(`::error title=Indice Cloro::${String(e.message).slice(0, 300)}`);
    process.exit(1);
  });
}
