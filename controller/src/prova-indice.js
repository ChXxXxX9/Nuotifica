// Prova 2 del nuovo Indice Cloro (bozza 3.1 della chat Indice Cloro) contro l'indice di oggi e la bozza 2.
// Non tocca l'app: legge i dati di tutta Italia dal Realtime Database (a/), calcola K, D, R, E, Z, S e i tre
// indici e scrive le misure M1-M9 in una cartella, che il workflow cifra. Nei log solo numeri aggregati.
//   node src/prova-indice.js <cartella>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from './google.js';
import { trovaUrlRtdb, creaRtdb } from './rtdb.js';
import { punti, tabella } from './punti.js';

export const STAGIONI = [2023, 2024, 2025]; // misurate (2023 = 2023/24)
export const STAGIONI_TARATURA = [2023, 2024, 2025]; // ultime 3 concluse: K, D ed E
export const ULTIMA_CONCLUSA = 2025;
export const IN_CORSO = 2026;
export const BASE = 2024; // stagione base della correzione d'epoca
const PRIMA_EPOCA = 2004; // prima: Z del 2004/05
const COSTUMONI = [2008, 2009];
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
const TABELLA = { 25: tabella(25, '2026-09-01'), 50: tabella(50, '2026-09-01') };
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
/** Bozza 2: S−1, S e S+1 concluse (se meno di 3, le ultime 3 concluse). */
export function finestra2(S, esistenti) {
  const c = concluse(esistenti);
  const w = [S - 1, S, S + 1].filter((x) => c.includes(x));
  return w.length >= 3 ? w : c.filter((x) => x <= Math.min(S + 1, ULTIMA_CONCLUSA)).slice(-3);
}
/** Bozza 3.1: S−2, S−1 e S, fissati quando S finisce. */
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

export function calcolaTutto(atleti, log = () => {}) {
  const record = recordDi(atleti);
  const esistenti = [...new Set(record.map((r) => r.st))].sort((p, q) => p - q);
  log(`Stagioni-atleta: ${record.length} (da Categoria ${record.filter((r) => r.cat).length}).`);

  // K (mediana ripetuta) per sesso e fascia, Esordienti compresi; D = parte "vasca" della K.
  const { K, info: infoK } = calcolaK(record);
  const D = new Map();
  for (const [chiave, m] of K) {
    for (const c of GARE) {
      const k25 = m.get(`${c}|25`);
      const k50 = m.get(`${c}|50`);
      D.set(`${chiave}|${c}`, c === '100MI' || !k25 || !k50 ? { d: 0, n25: k25?.n ?? 0, n50: k50?.n ?? 0 } : { d: k25.k - k50.k, n25: k25.n, n50: k50.n });
    }
  }
  const dDi = (sx, eta, c) => D.get(`${sx}|${fascia(sx, eta)}|${c}`)?.d ?? 0;
  for (const r of record) {
    r.pp = new Map();
    r.pRaw = new Map();
    for (const [c, g] of r.gare) {
      let m3 = null;
      let mr = null;
      for (const v of [25, 50]) {
        if (!g[v]?.pN) continue;
        const x3 = g[v].pN - (v === 25 ? dDi(r.a.sx, r.eta, c) : 0);
        if (m3 == null || x3 > m3) m3 = x3;
        if (mr == null || g[v].pN > mr) mr = g[v].pN;
      }
      if (m3 != null) r.pp.set(c, m3);
      if (mr != null) r.pRaw.set(c, mr);
    }
  }

  // Riferimenti per età (uguali per 3.1 e 3.2): S−2, S−1, S, tutte le età dai 9 anni, punteggi P'.
  const primi3 = primiPerEta(record, (r) => r.pp, 9, 30);
  const { rif: rif3, daStagione: daStagione3 } = riferimentiTutte(record, primi3, esistenti, { etaMin: 9, etaMax: 30, finestra: finestra3 });

  /* ----- bozza 3.1 (come nella prova 2) ----- */
  const E31 = new Map();
  const taratura31 = {};
  for (const sx of ['M', 'F']) {
    for (const fa of FASCE) {
      const chiave = `${sx}|${fa}`;
      const kk = K.get(chiave);
      const e = new Map(GARE.map((c) => [c, (kk?.get(`${c}|50`)?.k ?? kk?.get(`${c}|25`)?.k ?? 0) / 2]));
      const gruppo = record.filter((r) => STAGIONI_TARATURA.includes(r.st) && r.a.sx === sx && fascia(sx, r.eta) === fa && r.pp.size >= 3);
      const base = gruppo.map((r) => [r, [...r.pp].map(([c, x]) => [c, x + bonusEta(rif3.get(r.st), sx, c, r.eta)])]);
      let giro = 0;
      let rapporti = null;
      for (; giro <= 50; giro++) {
        rapporti = rapportiM2(base, ([, f]) => f.map(([c, x]) => [c, x - e.get(c)]));
        const controllate = [...rapporti].filter(([, y]) => y.prestazioni >= 30);
        if (controllate.every(([, y]) => y.rapporto >= 0.9 && y.rapporto <= 1.1) || giro === 50) break;
        for (const [c, y] of rapporti) e.set(c, e.get(c) + 20 * Math.log(Math.min(5, Math.max(0.1, y.rapporto))));
        const rif = e.get(RIF);
        for (const c of GARE) e.set(c, e.get(c) - rif);
      }
      E31.set(chiave, e);
      taratura31[chiave] = { atleti: gruppo.length, giri: giro };
    }
  }
  const e31 = (sx, eta, c) => E31.get(`${sx}|${fascia(sx, eta)}`)?.get(c) ?? 0;
  const radulti = (s, sx, c) => rif3.get(s)?.get(`${sx}|${c}`)?.adulti ?? null;
  const propri = new Map();
  for (const s of COSTUMONI) {
    for (const sx of ['M', 'F']) {
      for (const c of GARE) {
        const x = rif3.get(s)?.get(`${sx}|${c}`);
        if (!x) continue;
        const perEta = new Map();
        let adulti = 0;
        for (let a = x.adulta; a <= 30; a++) {
          const t = primi3.get(`${s}|${sx}|${c}|${a}`);
          if (!t) continue;
          adulti += t.n;
          if (t.top.length >= 10) perEta.set(a, media(t.top));
        }
        if (adulti < 10) continue;
        const liv = [...perEta.keys()].map((a) => media([a - 1, a, a + 1].map((b) => perEta.get(b)).filter((y) => y != null)));
        if (liv.length) propri.set(`${s}|${sx}|${c}`, Math.max(...liv));
      }
    }
  }
  const Z31 = new Map();
  for (const s of esistenti) {
    for (const sx of ['M', 'F']) {
      for (const c of GARE) {
        const rb = radulti(BASE, sx, c);
        const rs = s < PRIMA_EPOCA ? radulti(PRIMA_EPOCA, sx, c) : propri.get(`${s}|${sx}|${c}`) ?? radulti(s, sx, c);
        Z31.set(`${s}|${sx}|${c}`, rb != null && rs != null ? rb - rs : 0);
      }
    }
  }
  const S31 = media(GARE.map((c) => {
    const m = radulti(BASE, 'M', c);
    const f = radulti(BASE, 'F', c);
    return m == null || f == null ? null : (m - E31.get('M|18 e oltre').get(c)) - (f - E31.get('F|18 e oltre').get(c));
  }).filter((x) => x != null));
  const punteggi31 = (r, { quota = QUOTA, conZ = true, conS = true } = {}) => [...r.pp].map(([c, x]) => [c,
    x + bonusEta(rif3.get(r.st), r.a.sx, c, r.eta, quota) - e31(r.a.sx, r.eta, c)
      + (conZ ? Z31.get(`${r.st}|${r.a.sx}|${c}`) ?? 0 : 0) + (conS && r.a.sx === 'F' ? S31 : 0)]);

  /* ----- bozza 3.2 ----- */
  // Passo 4: Z per stagione e sesso, dai 3 migliori adulti (18 e oltre) di ogni gara.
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
  const zGrezza = new Map();
  const dettaglioZ = [];
  const concl = concluse(esistenti);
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
      if (diff.length) zGrezza.set(`${s}|${sx}`, { z: mediana(diff), gare: diff.length });
    }
  }
  const Z32 = new Map();
  for (const s of concl) {
    for (const sx of ['M', 'F']) {
      const xs = [s - 1, s, s + 1].map((y) => zGrezza.get(`${y}|${sx}`)?.z).filter((x) => x != null);
      if (xs.length) Z32.set(`${s}|${sx}`, media(xs));
    }
  }
  for (const s of concl) for (const sx of ['M', 'F']) if (s < PRIMA_EPOCA) Z32.set(`${s}|${sx}`, Z32.get(`${PRIMA_EPOCA}|${sx}`) ?? 0);
  for (const sx of ['M', 'F']) Z32.set(`${IN_CORSO}|${sx}`, Z32.get(`${ULTIMA_CONCLUSA}|${sx}`) ?? 0);
  const z32 = (s, sx) => Z32.get(`${s}|${sx}`) ?? 0;

  // Punteggio prima della correzione delle gare: x = P' + bonus + Z.
  const xDi = (r, c, p, quota = QUOTA, conZ = true) => p + bonusEta(rif3.get(r.st), r.a.sx, c, r.eta, quota) + (conZ ? z32(r.st, r.a.sx) : 0);

  // Passo 5: L medio, L alto, E alta ed E media per sesso e fascia (ultime 3 stagioni concluse).
  const par = new Map(); // "sx|fascia|c" -> { lm, la, ea, em, n, tarata, da }
  const taratura32 = {};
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
        const la = media([...perStagione.values()].map(media10));
        par.set(`${sx}|${fa}|${c}`, {
          lm: mediana(xs), la, n: xs.length, tarata: xs.length >= MIN_PRESTAZIONI,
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
      taratura32[chiave] = {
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
        if (v) {
          const q = par.get(`${sx}|${v}|${c}`);
          par.set(k, {
            lm: q.lm, la: q.la, ea: q.ea, em: q.em, n, tarata: false, da: v,
          });
        } else {
          par.set(k, {
            lm: 0, la: 0, ea: 0, em: 0, n, tarata: false, da: 'nessuna',
          });
        }
      }
    }
  }
  const e32 = (sx, eta, c, x) => {
    const p = par.get(`${sx}|${fascia(sx, eta)}|${c}`);
    if (!p) return 0;
    const w = pesoLivello(x, p.lm, p.la);
    return (1 - w) * p.em + w * p.ea;
  };
  // Passo 6: S = media su tutte le gare di (L alto M − L alto F) nella fascia 18 e oltre, dopo la correzione.
  const laCorretto = (sx, c) => {
    const perStagione = new Map();
    for (const r of gruppi.get(`${sx}|18 e oltre`)) {
      const p = r.pp.get(c);
      if (p == null) continue;
      const x = xDi(r, c, p);
      if (!perStagione.has(r.st)) perStagione.set(r.st, []);
      perStagione.get(r.st).push(x - e32(sx, r.eta, c, x));
    }
    return perStagione.size ? media([...perStagione.values()].map(media10)) : null;
  };
  const compS32 = GARE.map((c) => ({ c, m: laCorretto('M', c), f: laCorretto('F', c) })).filter((x) => x.m != null && x.f != null);
  for (const x of compS32) x.diff = x.m - x.f;
  const S32 = media(compS32.map((x) => x.diff));

  const punteggi32 = (r, { quota = QUOTA, conZ = true, conS = true, togliBonus = false } = {}) => [...r.pp].map(([c, p]) => {
    const x = xDi(r, c, p, quota, conZ);
    let f = x - e32(r.a.sx, r.eta, c, x);
    if (togliBonus) f -= bonusEta(rif3.get(r.st), r.a.sx, c, r.eta, quota);
    return [c, f + (conS && r.a.sx === 'F' ? S32 : 0)];
  });

  const perChiave = new Map();
  for (const r of record) {
    r.oggi = indiceOggi(r);
    r.b31 = tre(punteggi31(r));
    r.b32 = tre(punteggi32(r));
    perChiave.set(`${r.a.k}|${r.st}`, r);
  }
  const misurati = record.filter((r) => STAGIONI.includes(r.st) && r.cat && r.oggi && r.b31 && r.b32);
  const ctx = {
    record, perChiave, misurati, punteggi31, punteggi32,
  };
  const misure = {
    M1: misuraM1(ctx),
    M2: misuraM2(ctx),
    M3: misuraM3(ctx),
    M4: misuraM4(ctx),
    M5: misuraM5(ctx),
    M7: misuraM7(ctx),
    M8: misuraM8(ctx),
    M9continuita: misuraM9continuita(ctx),
    M9vecchia: misuraM9vecchia(ctx),
  };
  const lazio = listeLazio(ctx);
  return {
    record, esistenti, K, infoK, D, rif3, daStagione3, taratura31, S31, par, taratura32, T3, dettaglioZ, zGrezza, Z32, S32, compS32, misure, lazio,
  };
}

/* ---------- misure ---------- */

const INDICI = [['oggi', 'Indice di oggi'], ['b31', 'Bozza 3.1'], ['b32', 'Bozza 3.2']];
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
      if (!p?.cat || !p.oggi || !p.b31?.completo || !p.b32?.completo) continue;
      for (const [c, g] of r.gare) {
        for (const v of [25, 50]) {
          if (!g[v]) continue;
          if (tipo === 'stessaManifestazione' && (!g[v].l || !g[v].d)) continue;
          const chiave = [r.st, r.a.sx, r.eta, c, v, ...(tipo === 'stessaManifestazione' ? [g[v].d, g[v].l] : [])].join('|');
          if (!gruppi.has(chiave)) gruppi.set(chiave, { t: [], oggi: [], b31: [], b32: [] });
          const x = gruppi.get(chiave);
          x.t.push(-g[v].t); // tempo più basso = meglio
          for (const [chi] of INDICI) x[chi].push(p[chi].valore);
        }
      }
    }
    const tot = Object.fromEntries(INDICI.map(([chi]) => [chi, [0, 0]]));
    for (const x of gruppi.values()) {
      if (x.t.length < 2) continue;
      for (const [chi] of INDICI) {
        const [si, no] = concordanza(x.t, x[chi]);
        tot[chi][0] += si;
        tot[chi][1] += no;
      }
    }
    esito[tipo] = Object.fromEntries(INDICI.map(([chi]) => [chi, { percentuale: arrotonda((100 * tot[chi][0]) / (tot[chi][0] + tot[chi][1])), coppie: tot[chi][0] + tot[chi][1] }]));
  }
  return esito;
}

function quoteM2(insieme, punteggiDi) {
  const r = rapportiM2(insieme, punteggiDi);
  return Object.fromEntries(GARE.map((c) => [c, arrotonda(r.get(c)?.rapporto, 2)]));
}

export function misuraM2({ misurati, punteggi31, punteggi32 }) {
  const pop = misurati.filter((r) => r.b32.completo);
  const punteggiDi = { oggi: punteggiOggi, b31: (r) => punteggi31(r), b32: (r) => punteggi32(r) };
  const primiSquadra = (chi) => {
    const per = new Map();
    for (const r of pop) {
      const k = `${r.st}|${r.soc}`;
      if (!per.has(k)) per.set(k, []);
      per.get(k).push(r);
    }
    return [...per.values()].flatMap((xs) => xs.sort((p, q) => val(q, chi) - val(p, chi)).slice(0, 10));
  };
  const esito = { atleti: pop.length };
  for (const [chi] of INDICI) {
    esito[chi] = {
      tutti: quoteM2(pop, punteggiDi[chi]),
      maschi: quoteM2(pop.filter((r) => r.a.sx === 'M'), punteggiDi[chi]),
      femmine: quoteM2(pop.filter((r) => r.a.sx === 'F'), punteggiDi[chi]),
      primi10Squadre: quoteM2(primiSquadra(chi), punteggiDi[chi]),
    };
    for (const sx of ['M', 'F']) {
      for (const fa of FASCE.slice(1)) {
        esito[chi][`${sx} ${fa}`] = quoteM2(pop.filter((r) => r.a.sx === sx && fascia(sx, r.eta) === fa), punteggiDi[chi]);
      }
    }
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

export function misuraM3({ misurati, punteggi32 }) {
  const pop = misurati.filter((r) => r.b32.completo);
  const esito = Object.fromEntries(INDICI.map(([chi]) => [chi, m3Di(pop, (r) => val(r, chi))]));
  for (const q of [0.5, 1]) {
    const cache = new Map(pop.map((r) => [r, tre(punteggi32(r, { quota: q })).valore]));
    esito[`b32 bonus ${q}`] = m3Di(pop, (r) => cache.get(r));
  }
  return esito;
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
      if (r.st !== st || !r.cat || !r.b32?.completo) continue;
      const b = perChiave.get(`${r.a.k}|${st + 1}`);
      if (b?.cat && b.b32?.completo) coppie.push([r, b]);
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
      riga[chi] = { allaPariEta: arrotonda(somma / n, 3) };
    }
    esito[`${st}→${st + 1}`] = riga;
  }
  return esito;
}

export function misuraM5({ misurati }) {
  const pop = misurati.filter((r) => r.b32.completo);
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
    esito.sesso[chi] = { rapporto: arrotonda(pf / p / (nf / n), 2) };
  }
  return esito;
}

/** M7: l'indice da ragazzi (2015/16-2019/20) prevede la forza da adulto (20 anni M, 19 F, senza bonus)? */
export function misuraM7({ record, perChiave, punteggi31, punteggi32 }) {
  const varianti = {
    oggi: (r) => r.oggi.valore,
    'b31 bonus 0,75': (r) => r.b31.valore,
    'b32 senza bonus': (r) => tre(punteggi32(r, { quota: 0 })).valore,
    'b32 bonus 0,5': (r) => tre(punteggi32(r, { quota: 0.5 })).valore,
    'b32 bonus 0,75': (r) => r.b32.valore,
    'b32 bonus 1': (r) => tre(punteggi32(r, { quota: 1 })).valore,
  };
  const esito = {};
  const tot = { n: 0, sp: Object.fromEntries(Object.keys(varianti).map((k) => [k, 0])), si: Object.fromEntries(Object.keys(varianti).map((k) => [k, 0])), no: Object.fromEntries(Object.keys(varianti).map((k) => [k, 0])) };
  for (const sx of ['M', 'F']) {
    const [da, a, adulta] = sx === 'M' ? [14, 17, 20] : [13, 16, 19];
    const punti = [];
    for (const r of record) {
      if (r.a.sx !== sx || r.st < 2015 || r.st > 2019 || r.eta < da || r.eta > a || !r.cat || r.pp.size < 3) continue;
      const adulto = perChiave.get(`${r.a.k}|${r.a.y + adulta - 1}`);
      if (!adulto || adulto.pp.size < 3 || adulto.st > ULTIMA_CONCLUSA) continue;
      punti.push([r, tre(punteggi32(adulto, { togliBonus: true, conS: false })).valore]);
    }
    esito[sx] = { atletiStagione: punti.length, atleti: new Set(punti.map(([r]) => r.a.k)).size };
    const y = punti.map(([, f]) => f);
    for (const [nome, fn] of Object.entries(varianti)) {
      const x = punti.map(([r]) => fn(r));
      const c = spearman(x, y);
      const [si, no] = concordanza(x, y);
      esito[sx][nome] = { spearman: arrotonda(c, 3), coppieIndovinate: arrotonda((100 * si) / (si + no)) };
      tot.sp[nome] += c * punti.length;
      tot.si[nome] += si;
      tot.no[nome] += no;
    }
    tot.n += punti.length;
  }
  esito.insieme = Object.fromEntries(Object.keys(varianti).map((k) => [k, { spearman: arrotonda(tot.sp[k] / tot.n, 3), coppieIndovinate: arrotonda((100 * tot.si[k]) / (tot.si[k] + tot.no[k])) }]));
  return esito;
}

/** M8: per ogni gara, livello dei primi 10 adulti (18 e oltre) dopo la correzione, media 2023/24-2025/26. */
export function misuraM8({ record, punteggi31, punteggi32 }) {
  const di = {
    oggi: punteggiOggi,
    b31: (r) => punteggi31(r, { conS: false }),
    b32: (r) => punteggi32(r, { conS: false }),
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
    const ampiezza = (chi, senza100MI = false) => {
      const xs = Object.entries(righe).filter(([c]) => !senza100MI || c !== '100MI').map(([, x]) => x[chi]).filter((x) => x != null);
      return arrotonda(Math.max(...xs) - Math.min(...xs));
    };
    esito[sx] = {
      gare: righe,
      distanza: Object.fromEntries(INDICI.map(([chi]) => [chi, ampiezza(chi)])),
      distanzaSenza100MI: Object.fromEntries(INDICI.map(([chi]) => [chi, ampiezza(chi, true)])),
    };
  }
  return esito;
}

/** M9 nuova: per ogni coppia di stagioni di fila dal 2004/05, mediana della differenza dell'indice (stessi atleti). */
export function misuraM9continuita({ record, perChiave }) {
  const righe = {};
  for (let s = PRIMA_EPOCA; s < ULTIMA_CONCLUSA; s++) {
    const adulti = Object.fromEntries(INDICI.map(([chi]) => [chi, []]));
    const tutti = Object.fromEntries(INDICI.map(([chi]) => [chi, []]));
    for (const r of record) {
      if (r.st !== s || !r.cat || !r.b32?.completo) continue;
      const b = perChiave.get(`${r.a.k}|${s + 1}`);
      if (!b?.cat || !b.b32?.completo) continue;
      for (const [chi] of INDICI) {
        const d = val(b, chi) - val(r, chi);
        tutti[chi].push(d);
        if (r.eta >= 20 && r.eta <= 26) adulti[chi].push(d);
      }
    }
    righe[`${s}→${s + 1}`] = {
      atletiAdulti: adulti.b32.length,
      atletiTutti: tutti.b32.length,
      adulti: Object.fromEntries(INDICI.map(([chi]) => [chi, arrotonda(mediana(adulti[chi]))])),
      tutti: Object.fromEntries(INDICI.map(([chi]) => [chi, arrotonda(mediana(tutti[chi]))])),
    };
  }
  const sintesi = {};
  for (const gruppo of ['adulti', 'tutti']) {
    sintesi[gruppo] = {};
    for (const [chi] of INDICI) {
      const xs = Object.values(righe).map((x) => x[gruppo][chi]).filter((x) => x != null);
      const m = mediana(xs);
      const scarti = Object.fromEntries(Object.entries(righe).map(([k, x]) => [k, x[gruppo][chi] == null ? null : arrotonda(x[gruppo][chi] - m)]));
      const fuori = Object.entries(scarti).filter(([, d]) => d != null && Math.abs(d) > 10).map(([k]) => k);
      sintesi[gruppo][chi] = {
        mediana: arrotonda(m), scartoMassimo: arrotonda(Math.max(...Object.values(scarti).filter((d) => d != null).map(Math.abs))), fuori,
      };
    }
  }
  return { righe, sintesi };
}

/** Indice di squadra "di sempre": media delle stagioni piene, con la regola della stagione in corso. */
function indiceSquadra(rs, chi, valore = (r) => r[chi].valore) {
  const piene = rs.filter((r) => r.cat && r[chi]?.completo);
  const concl = piene.filter((r) => r.st <= ULTIMA_CONCLUSA);
  const corso = piene.find((r) => r.st === IN_CORSO);
  if (!concl.length) return corso ? { valore: valore(corso), stagioni: 1, inCorso: true, migliore: corso.st } : null;
  const m = media(concl.map(valore));
  const usate = corso && valore(corso) >= m ? [...concl, corso] : concl;
  const migliore = usate.reduce((p, q) => (valore(q) > valore(p) ? q : p));
  return {
    valore: Math.round(media(usate.map(valore))), stagioni: usate.length, inCorso: usate.includes(corso), migliore: migliore.st,
  };
}

/** M9 vecchia (solo informazione): "di sempre" di tutte le squadre d'Italia per periodo della stagione migliore. */
export function misuraM9vecchia({ record, punteggi32 }) {
  const perCoppia = new Map();
  for (const r of record) {
    if (!r.soc || !r.cat || r.st > ULTIMA_CONCLUSA || !r.b32?.completo) continue;
    const k = `${r.a.k}|${r.soc}`;
    if (!perCoppia.has(k)) perCoppia.set(k, []);
    perCoppia.get(k).push(r);
  }
  const periodo = (s) => (s < 2009 ? '2004/05-2008/09' : s < 2014 ? '2009/10-2013/14' : s < 2019 ? '2014/15-2018/19' : s < 2024 ? '2019/20-2023/24' : '2024/25-2025/26');
  const esito = {};
  for (const [nome, chi, valore] of [['b31 con Z', 'b31'], ['b32 con Z', 'b32'], ['b32 senza Z', 'b32', (r) => tre(punteggi32(r, { conZ: false })).valore]]) {
    const voci = [];
    for (const rs of perCoppia.values()) {
      const x = indiceSquadra(rs, chi, valore);
      if (!x || x.migliore < PRIMA_EPOCA) continue;
      voci.push([periodo(x.migliore), x.valore]);
    }
    voci.sort((p, q) => q[1] - p[1]);
    const quanti = Math.ceil(voci.length / 10);
    const tutti = new Map();
    const primi = new Map();
    voci.forEach(([p], i) => {
      tutti.set(p, (tutti.get(p) ?? 0) + 1);
      if (i < quanti) primi.set(p, (primi.get(p) ?? 0) + 1);
    });
    esito[nome] = Object.fromEntries([...tutti.keys()].sort().map((p) => [p, arrotonda(((primi.get(p) ?? 0) / quanti) / (tutti.get(p) / voci.length), 2)]));
  }
  return esito;
}

/** Liste per M6: primi 10 di oggi, bozza 3.1 e bozza 3.2 delle squadre del Lazio, stagione 2025/26 e "di sempre". */
export function listeLazio({ record }) {
  const perSquadra = new Map();
  for (const r of record) {
    if (!r.soc) continue;
    if (!perSquadra.has(r.soc)) perSquadra.set(r.soc, { reg: new Map(), record: [] });
    const s = perSquadra.get(r.soc);
    s.reg.set(r.reg, (s.reg.get(r.reg) ?? 0) + 1);
    s.record.push(r);
  }
  const voce = (r, x) => ({
    n: r.a.n, y: r.a.y, sx: r.a.sx, valore: x.valore, gare: x.gare?.join(' ') ?? '',
  });
  const squadre = [];
  for (const [nome, s] of perSquadra) {
    const reg = [...s.reg].sort((p, q) => q[1] - p[1])[0]?.[0];
    if (reg !== LAZIO) continue;
    const ultima = s.record.filter((r) => r.st === ULTIMA_CONCLUSA && r.cat);
    const primi = (xs, chi, soloCompleti) => xs.filter((r) => r[chi] && (!soloCompleti || r[chi].completo))
      .sort((p, q) => q[chi].valore - p[chi].valore).slice(0, 10).map((r) => voce(r, r[chi]));
    const perAtleta = new Map();
    for (const r of s.record) {
      if (!perAtleta.has(r.a.k)) perAtleta.set(r.a.k, []);
      perAtleta.get(r.a.k).push(r);
    }
    const sempre = [...perAtleta.values()].map((rs) => {
      const gare = new Map();
      for (const r of rs) {
        if (!r.cat) continue;
        for (const [c, g] of r.gare) {
          const p = Math.max(g[25]?.pV ?? 0, g[50]?.pV ?? 0);
          if (p > (gare.get(c) ?? 0)) gare.set(c, p);
        }
      }
      const oggi = gare.size ? indiceOggi({ gare: new Map([...gare].map(([c, p]) => [c, { 25: { pV: p } }])) }) : null;
      const conv = (chi) => {
        const x = indiceSquadra(rs, chi);
        return x ? { valore: x.valore, gare: [`${x.stagioni} stagioni piene${x.inCorso ? ', con la stagione in corso' : ''}`] } : null;
      };
      return {
        r: rs[0], oggi, b31: conv('b31'), b32: conv('b32'),
      };
    });
    const primiSempre = (chi) => sempre.filter((x) => x[chi]).sort((p, q) => q[chi].valore - p[chi].valore).slice(0, 10).map((x) => voce(x.r, x[chi]));
    squadre.push({
      squadra: nome,
      atletiUltima: ultima.length,
      incompletiUltima: ultima.filter((r) => !r.b32?.completo).length,
      atletiSempre: perAtleta.size,
      stagione: { oggi: primi(ultima, 'oggi', false), b31: primi(ultima, 'b31', true), b32: primi(ultima, 'b32', true) },
      sempre: { oggi: primiSempre('oggi'), b31: primiSempre('b31'), b32: primiSempre('b32') },
    });
  }
  return squadre.sort((p, q) => q.atletiUltima - p.atletiUltima);
}

/* ---------- uscite ---------- */

function csvLivelli(par, taratura) {
  const righe = ['sesso,fascia,gara,prestazioni,tarata,presa_da,E_media,E_alta,L_medio,L_alto,rapporto_M2_finale'];
  for (const sx of ['M', 'F']) for (const fa of FASCE) for (const c of GARE) {
    const p = par.get(`${sx}|${fa}|${c}`);
    if (!p) continue;
    const r = taratura[`${sx}|${fa}`]?.rapporti?.[c]?.rapporto ?? '';
    righe.push([sx, `"${fa}"`, c, p.n, p.tarata ? 'sì' : 'no', p.da ? `"${p.da}"` : '', arrotonda(p.em), arrotonda(p.ea), arrotonda(p.lm), arrotonda(p.la), r].join(','));
  }
  return `${righe.join('\n')}\n`;
}

function csvTaratura(taratura) {
  const righe = ['sesso,fascia,atleti,giri,convergente,gare_non_tarate,rapporto_minimo,rapporto_massimo'];
  for (const [k, t] of Object.entries(taratura)) {
    const [sx, fa] = k.split('|');
    const rs = Object.values(t.rapporti).map((x) => x.rapporto);
    righe.push([sx, `"${fa}"`, t.atleti, t.giri, t.convergente ? 'sì' : 'no', `"${t.nonTarate.join(' ')}"`, Math.min(...rs), Math.max(...rs)].join(','));
  }
  return `${righe.join('\n')}\n`;
}

function csvZ(zGrezza, Z32, esistenti) {
  const righe = ['stagione,sesso,gare_usate,Z_grezza,Z'];
  for (const s of esistenti) for (const sx of ['M', 'F']) {
    const g = zGrezza.get(`${s}|${sx}`);
    righe.push([s, sx, g?.gare ?? 0, arrotonda(g?.z), arrotonda(Z32.get(`${s}|${sx}`))].join(','));
  }
  return `${righe.join('\n')}\n`;
}

function csvT3(dettaglio) {
  const righe = ['stagione,sesso,gara,adulti,T3,livello_di_oggi,differenza_usata'];
  for (const x of dettaglio) righe.push([x.s, x.sx, x.c, x.adulti, arrotonda(x.t3), arrotonda(x.oggi), arrotonda(x.differenza)].join(','));
  return `${righe.join('\n')}\n`;
}

function csvS(comp, S) {
  const righe = ['gara,L_alto_corretto_M,L_alto_corretto_F,differenza'];
  for (const x of comp) righe.push([x.c, arrotonda(x.m), arrotonda(x.f), arrotonda(x.diff)].join(','));
  righe.push(`S (media),,,${arrotonda(S)}`);
  return `${righe.join('\n')}\n`;
}

function csvContinuita(m9) {
  const righe = ['stagioni,atleti_20_26,oggi_20_26,b31_20_26,b32_20_26,atleti_tutti,oggi_tutti,b31_tutti,b32_tutti'];
  for (const [k, x] of Object.entries(m9.righe)) {
    righe.push([k, x.atletiAdulti, x.adulti.oggi, x.adulti.b31, x.adulti.b32, x.atletiTutti, x.tutti.oggi, x.tutti.b31, x.tutti.b32].join(','));
  }
  return `${righe.join('\n')}\n`;
}

/** Peso del documento per l'app (bozza 3.2): D, E media, E alta, L medio, L alto, S, bonus della stagione in corso, Z di tutte le stagioni. */
function pesoDocumento(x) {
  const tondo = (y) => Math.round(y);
  const conBonus = (s) => Object.fromEntries([...x.rif3.get(s)].map(([k, y]) => [k, [...y.gap.values()].map((g) => tondo(QUOTA * g))]));
  const doc = {
    D: Object.fromEntries([...x.D].map(([k, y]) => [k, tondo(y.d)])),
    G: Object.fromEntries([...x.par].map(([k, p]) => [k, [tondo(p.em), tondo(p.ea), tondo(p.lm), tondo(p.la)]])),
    S: tondo(x.S32),
    B: conBonus(IN_CORSO),
    Z: Object.fromEntries([...x.Z32].map(([k, z]) => [k, tondo(z)])),
  };
  const tutti = { ...doc, BT: Object.fromEntries(concluse(x.esistenti).map((s) => [s, conBonus(s)])) };
  return { byteMinimo: JSON.stringify(doc).length, byteConBonusDiTutteLeStagioni: JSON.stringify(tutti).length };
}

async function principale() {
  const cartella = process.argv[2] ?? 'esiti-indice';
  mkdirSync(cartella, { recursive: true });
  const inizio = Date.now();
  const log = (t) => console.log(t);
  const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
  const chiama = creaClientGoogle(creaGestoreToken(account));
  const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
  const { atleti, letti } = await leggiTutti(rtdb, log);
  const scaricati = chiama.scaricati.rtdb;
  const secondiLettura = Math.round((Date.now() - inizio) / 1000);
  log(`Letti ${letti} atleti (${atleti.length} con tempi), ${Math.round(scaricati / 1e6)} MB scaricati in ${secondiLettura} s.`);
  const t0 = Date.now();
  const x = calcolaTutto(atleti, log);
  const secondiCalcolo = Math.round((Date.now() - t0) / 1000);
  const fattibilita = {
    atletiLetti: letti,
    stagioniAtleta: x.record.length,
    megabyteScaricati: arrotonda(scaricati / 1e6),
    secondiLettura,
    secondiCalcolo,
    documento: pesoDocumento(x),
    taratura31: x.taratura31,
    taratura32: Object.fromEntries(Object.entries(x.taratura32).map(([k, t]) => [k, { atleti: t.atleti, giri: t.giri, convergente: t.convergente, nonTarate: t.nonTarate }])),
    S31: arrotonda(x.S31),
    S32: arrotonda(x.S32),
  };
  writeFileSync(join(cartella, 'misure.json'), JSON.stringify({ fattibilita, taratura32: x.taratura32, misure: x.misure }, null, 1));
  writeFileSync(join(cartella, 'E-L.csv'), csvLivelli(x.par, x.taratura32));
  writeFileSync(join(cartella, 'taratura.csv'), csvTaratura(x.taratura32));
  writeFileSync(join(cartella, 'Z.csv'), csvZ(x.zGrezza, x.Z32, x.esistenti));
  writeFileSync(join(cartella, 'T3.csv'), csvT3(x.dettaglioZ));
  writeFileSync(join(cartella, 'S.csv'), csvS(x.compS32, x.S32));
  writeFileSync(join(cartella, 'continuita.csv'), csvContinuita(x.misure.M9continuita));
  writeFileSync(join(cartella, 'squadre-lazio.json'), JSON.stringify(x.lazio, null, 1));
  const m = x.misure;
  const riassunto = `M1 ${INDICI.map(([chi]) => m.M1.stessaManifestazione[chi].percentuale).join('/')}; `
    + `${Math.round(scaricati / 1e6)} MB, ${secondiLettura + secondiCalcolo} s.`;
  console.log(process.env.GITHUB_ACTIONS ? `::notice title=Prova indice::${riassunto}` : riassunto);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  principale().catch((e) => {
    console.log(`::error title=Prova indice::${String(e.message).slice(0, 300)}`);
    process.exit(1);
  });
}
