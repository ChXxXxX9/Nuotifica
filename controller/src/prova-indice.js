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

/* ---------- E: correzione delle gare tarata sul rapporto M2 ---------- */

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

/* ---------- tutto insieme ---------- */

export function calcolaTutto(atleti, log = () => {}) {
  const record = recordDi(atleti);
  const esistenti = [...new Set(record.map((r) => r.st))].sort((p, q) => p - q);
  log(`Stagioni-atleta: ${record.length} (da Categoria ${record.filter((r) => r.cat).length}).`);

  // K (bozza 2) per sesso e fascia, Esordienti compresi; D = parte "vasca" della K.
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

  // Punteggi per gara di ogni record: bozza 2 (PF = P − K) e bozza 3.1 (P' = P − D), la vasca migliore.
  for (const r of record) {
    const kk = K.get(`${r.a.sx}|${fascia(r.a.sx, r.eta)}`);
    r.pf2 = new Map();
    r.pp = new Map();
    r.pRaw = new Map();
    for (const [c, g] of r.gare) {
      let m2 = null;
      let m3 = null;
      let mr = null;
      for (const v of [25, 50]) {
        if (!g[v]?.pN) continue;
        const x2 = g[v].pN - (kk?.get(`${c}|${v}`)?.k ?? 0);
        const x3 = g[v].pN - (v === 25 ? dDi(r.a.sx, r.eta, c) : 0);
        if (m2 == null || x2 > m2) m2 = x2;
        if (m3 == null || x3 > m3) m3 = x3;
        if (mr == null || g[v].pN > mr) mr = g[v].pN;
      }
      if (m2 != null && r.cat) r.pf2.set(c, m2);
      if (m3 != null) r.pp.set(c, m3);
      if (mr != null) r.pRaw.set(c, mr);
    }
  }

  // Bozza 2: R con S−1, S, S+1, solo Categoria, dai 13 anni.
  const cat = record.filter((r) => r.cat);
  const primi2 = primiPerEta(cat, (r) => r.pf2, 13, 30);
  const { rif: rif2, daStagione: daStagione2 } = riferimentiTutte(cat, primi2, esistenti, { etaMin: 13, etaMax: 30, finestra: finestra2 });

  // Bozza 3.1: R con S−2, S−1, S, tutte le età dai 9 anni, punteggi P'.
  const primi3 = primiPerEta(record, (r) => r.pp, 9, 30);
  const { rif: rif3, daStagione: daStagione3, conta: conta3 } = riferimentiTutte(record, primi3, esistenti, { etaMin: 9, etaMax: 30, finestra: finestra3 });

  // E: partenza metà della K in vasca da 50, poi taratura sul rapporto M2 (ultime 3 stagioni concluse,
  // atleti con almeno 3 gare), per sesso e fascia.
  const E = new Map();
  const taratura = {};
  for (const sx of ['M', 'F']) {
    for (const fa of FASCE) {
      const chiave = `${sx}|${fa}`;
      const kk = K.get(chiave);
      const e = new Map(GARE.map((c) => [c, (kk?.get(`${c}|50`)?.k ?? kk?.get(`${c}|25`)?.k ?? 0) / 2]));
      const partenza = new Map(e);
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
      E.set(chiave, e);
      taratura[chiave] = {
        atleti: gruppo.length,
        giri: giro,
        convergente: [...rapporti].filter(([, y]) => y.prestazioni >= 30).every(([, y]) => y.rapporto >= 0.9 && y.rapporto <= 1.1),
        rapporti: Object.fromEntries([...rapporti].map(([c, y]) => [c, { rapporto: arrotonda(y.rapporto, 2), prestazioni: y.prestazioni }])),
        partenza: Object.fromEntries([...partenza].map(([c, x]) => [c, arrotonda(x)])),
      };
    }
  }
  const eDi = (sx, eta, c) => E.get(`${sx}|${fascia(sx, eta)}`)?.get(c) ?? 0;

  // Z: correzione d'epoca verso il 2024/25.
  const radulti = (s, sx, c) => rif3.get(s)?.get(`${sx}|${c}`)?.adulti ?? null;
  const Z = new Map();
  const fonteZ = new Map();
  const propri = new Map(); // costumoni: migliori adulti della stagione stessa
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
  const stagioniZ = esistenti.filter((s) => s <= IN_CORSO);
  for (const s of stagioniZ) {
    for (const sx of ['M', 'F']) {
      for (const c of GARE) {
        const rb = radulti(BASE, sx, c);
        let rs;
        let fonte;
        if (s < PRIMA_EPOCA) {
          rs = radulti(PRIMA_EPOCA, sx, c);
          fonte = 'Z del 2004/05';
        } else if (propri.has(`${s}|${sx}|${c}`)) {
          rs = propri.get(`${s}|${sx}|${c}`);
          fonte = 'migliori adulti della stagione';
        } else {
          rs = radulti(s, sx, c);
          fonte = s === IN_CORSO ? 'riferimenti 2025/26' : daStagione3[s] ? `riferimenti ${daStagione3[s]}` : 'riferimenti della stagione';
        }
        Z.set(`${s}|${sx}|${c}`, rb != null && rs != null ? rb - rs : 0);
        fonteZ.set(`${s}|${sx}|${c}`, { fonte, radulti: rs });
      }
    }
  }
  const zDi = (s, sx, c) => Z.get(`${s}|${sx}|${c}`) ?? 0;

  // S: allineamento delle femmine (stagione base, fascia 18 e oltre).
  const compS = [];
  for (const c of GARE) {
    const m = radulti(BASE, 'M', c);
    const f = radulti(BASE, 'F', c);
    if (m == null || f == null) continue;
    const em = E.get('M|18 e oltre').get(c);
    const ef = E.get('F|18 e oltre').get(c);
    compS.push({
      c, m, em, f, ef, diff: (m - em) - (f - ef),
    });
  }
  const S = media(compS.map((x) => x.diff));

  // Punteggi e indici della bozza 3.1.
  const punteggi3 = (r, { quota = QUOTA, conZ = true, conBonus = true } = {}) => [...r.pp].map(([c, x]) => [c,
    x + (conBonus ? bonusEta(rif3.get(r.st), r.a.sx, c, r.eta, quota) : 0) - eDi(r.a.sx, r.eta, c)
      + (conZ ? zDi(r.st, r.a.sx, c) : 0) + (r.a.sx === 'F' ? S : 0)]);
  const indice3 = (r, opz) => tre(punteggi3(r, opz));
  const punteggi2 = (r) => [...r.pf2].map(([c, x]) => [c, x + bonusEta(rif2.get(r.st), r.a.sx, c, r.eta)]);
  const indice2 = (r) => (r.cat ? tre(punteggi2(r)) : null);

  const perChiave = new Map();
  for (const r of record) {
    r.oggi = indiceOggi(r);
    r.b2 = indice2(r);
    r.b3 = indice3(r);
    perChiave.set(`${r.a.k}|${r.st}`, r);
  }

  const misurati = record.filter((r) => STAGIONI.includes(r.st) && r.cat && r.oggi && r.b2 && r.b3);
  const ctx = {
    record, perChiave, misurati, punteggi2, punteggi3, indice3, rif3, rif2, E, S, Z,
  };
  const misure = {
    M1: misuraM1(ctx),
    M2: misuraM2(ctx),
    M3: misuraM3(ctx),
    M4: misuraM4(ctx),
    M5: misuraM5(ctx),
    M7: misuraM7(ctx),
    M8: misuraM8(ctx, record, esistenti),
    M9: misuraM9(ctx),
  };
  const lazio = listeLazio(ctx);
  return {
    record, esistenti, K, infoK, D, E, taratura, rif2, rif3, daStagione2, daStagione3, conta3, Z, fonteZ, S, compS, misure, lazio,
  };
}

/* ---------- misure ---------- */

const INDICI = [['oggi', 'Indice di oggi'], ['b2', 'Bozza 2'], ['b3', 'Bozza 3.1']];
const val = (r, chi) => r[chi]?.valore;

function concordanza(tempi, indici) {
  let si = 0;
  let no = 0;
  const n = tempi.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dt = tempi[i] - tempi[j];
      const di = indici[i] - indici[j];
      if (!dt || !di) continue;
      if ((dt < 0) === (di > 0)) si++;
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
      if (!p?.cat || !p.oggi || !p.b2?.completo || !p.b3?.completo) continue;
      for (const [c, g] of r.gare) {
        for (const v of [25, 50]) {
          if (!g[v]) continue;
          if (tipo === 'stessaManifestazione' && (!g[v].l || !g[v].d)) continue;
          const chiave = [r.st, r.a.sx, r.eta, c, v, ...(tipo === 'stessaManifestazione' ? [g[v].d, g[v].l] : [])].join('|');
          if (!gruppi.has(chiave)) gruppi.set(chiave, { t: [], oggi: [], b2: [], b3: [] });
          const x = gruppi.get(chiave);
          x.t.push(g[v].t);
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

function quoteM2(insieme, chi, punteggiDi) {
  const r = rapportiM2(insieme, punteggiDi);
  return Object.fromEntries(GARE.map((c) => [c, arrotonda(r.get(c)?.rapporto, 2)]));
}

export function misuraM2({ misurati, punteggi2, punteggi3 }) {
  const pop = misurati.filter((r) => r.b3.completo);
  const punteggiDi = {
    oggi: (r) => [...r.gare].map(([c, g]) => [c, Math.max(g[25]?.pV ?? 0, g[50]?.pV ?? 0)]).filter(([, p]) => p > 0),
    b2: punteggi2,
    b3: (r) => punteggi3(r),
  };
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
      tutti: quoteM2(pop, chi, punteggiDi[chi]),
      maschi: quoteM2(pop.filter((r) => r.a.sx === 'M'), chi, punteggiDi[chi]),
      femmine: quoteM2(pop.filter((r) => r.a.sx === 'F'), chi, punteggiDi[chi]),
      primi10Squadre: quoteM2(primiSquadra(chi), chi, punteggiDi[chi]),
    };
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

export function misuraM3({ misurati, indice3 }) {
  const pop = misurati.filter((r) => r.b3.completo);
  const esito = Object.fromEntries(INDICI.map(([chi]) => [chi, m3Di(pop, (r) => val(r, chi))]));
  for (const q of [0.5, 1]) {
    const cache = new Map(pop.map((r) => [r, indice3(r, { quota: q }).valore]));
    esito[`b3 bonus ${q}`] = m3Di(pop, (r) => cache.get(r));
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
      if (r.st !== st || !r.cat || !r.b3?.completo) continue;
      const b = perChiave.get(`${r.a.k}|${st + 1}`);
      if (b?.cat && b.b3?.completo && r.b2?.completo && b.b2?.completo) coppie.push([r, b]);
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
      riga[chi] = {
        allaPariEta: arrotonda(somma / n, 3),
        tutti: arrotonda(pearson(coppie.map(([a]) => val(a, chi)), coppie.map(([, b]) => val(b, chi))), 3),
      };
    }
    esito[`${st}→${st + 1}`] = riga;
  }
  return esito;
}

export function misuraM5({ misurati }) {
  const pop = misurati.filter((r) => r.b3.completo);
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
    esito.sesso[chi] = { quotaFemmineTutti: arrotonda((100 * nf) / n), quotaFemminePrimo10: arrotonda((100 * pf) / p), rapporto: arrotonda(pf / p / (nf / n), 2) };
  }
  return esito;
}

/** M7: l'indice da ragazzi (2015/16-2019/20) prevede la forza da adulto (20 anni M, 19 F, senza bonus)? */
export function misuraM7({ record, perChiave, punteggi3 }) {
  const varianti = {
    oggi: (r) => r.oggi.valore,
    'senza bonus': (r) => tre(punteggi3(r, { conBonus: false })).valore,
    'bonus 0,5': (r) => tre(punteggi3(r, { quota: 0.5 })).valore,
    'bonus 0,75': (r) => tre(punteggi3(r, { quota: 0.75 })).valore,
    'bonus 1': (r) => tre(punteggi3(r, { quota: 1 })).valore,
  };
  const esito = {};
  let tot = 0;
  const pesati = Object.fromEntries(Object.keys(varianti).map((k) => [k, 0]));
  for (const sx of ['M', 'F']) {
    const [da, a, adulta] = sx === 'M' ? [14, 17, 20] : [13, 16, 19];
    const punti = [];
    for (const r of record) {
      if (r.a.sx !== sx || r.st < 2015 || r.st > 2019 || r.eta < da || r.eta > a || !r.cat || r.pp.size < 3) continue;
      const adulto = perChiave.get(`${r.a.k}|${r.a.y + adulta - 1}`);
      if (!adulto || adulto.pp.size < 3 || adulto.st > ULTIMA_CONCLUSA) continue;
      punti.push([r, tre(punteggi3(adulto, { conBonus: false })).valore]);
    }
    esito[sx] = { atletiStagione: punti.length, atleti: new Set(punti.map(([r]) => r.a.k)).size };
    const y = punti.map(([, f]) => f);
    for (const [nome, fn] of Object.entries(varianti)) {
      const c = spearman(punti.map(([r]) => fn(r)), y);
      esito[sx][nome] = arrotonda(c, 3);
      pesati[nome] += c * punti.length;
    }
    // Per età, solo bonus 0,75 e senza bonus: dove pesa di più il bonus.
    esito[sx].perEta = {};
    for (let e = da; e <= a; e++) {
      const xs = punti.filter(([r]) => r.eta === e);
      esito[sx].perEta[e] = {
        atleti: xs.length,
        oggi: arrotonda(spearman(xs.map(([r]) => varianti.oggi(r)), xs.map(([, f]) => f)), 3),
        'bonus 0,75': arrotonda(spearman(xs.map(([r]) => varianti['bonus 0,75'](r)), xs.map(([, f]) => f)), 3),
      };
    }
    tot += punti.length;
  }
  esito.insieme = Object.fromEntries(Object.entries(pesati).map(([k, v]) => [k, arrotonda(v / tot, 3)]));
  return esito;
}

/** M8: livello dei primi 10 adulti di ogni gara nella stagione base, per i tre indici. */
export function misuraM8({ rif3, rif2, E }, record, esistenti) {
  const primiRaw = primiPerEta(record.filter((r) => r.st >= BASE - 2 && r.st <= BASE), (r) => r.pRaw, 9, 30);
  const rifRaw = riferimenti(BASE, primiRaw, esistenti, { etaMin: 9, etaMax: 30, finestra: finestra3 });
  const esito = {};
  for (const sx of ['M', 'F']) {
    const righe = {};
    for (const c of GARE) {
      const oggi = rifRaw.get(`${sx}|${c}`)?.adulti;
      const b2 = rif2.get(BASE)?.get(`${sx}|${c}`)?.adulti;
      const r3 = rif3.get(BASE)?.get(`${sx}|${c}`)?.adulti;
      const b3 = r3 == null ? null : r3 - E.get(`${sx}|18 e oltre`).get(c);
      righe[c] = { oggi: arrotonda(oggi), b2: arrotonda(b2), b3: arrotonda(b3) };
    }
    const ampiezza = (chi) => {
      const xs = Object.values(righe).map((x) => x[chi]).filter((x) => x != null);
      return { min: Math.min(...xs), max: Math.max(...xs), distanza: arrotonda(Math.max(...xs) - Math.min(...xs)) };
    };
    esito[sx] = { gare: righe, oggi: ampiezza('oggi'), b2: ampiezza('b2'), b3: ampiezza('b3') };
  }
  return esito;
}

/** Indice di squadra "di sempre" (bozza 3.1) di un atleta: media delle stagioni piene, con la regola della stagione in corso. */
function indiceSquadra3(rs, valore = (r) => r.b3.valore) {
  const piene = rs.filter((r) => r.cat && r.b3?.completo);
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

/** M9: "di sempre" di tutte le squadre d'Italia, per periodo della stagione migliore, con e senza Z. */
export function misuraM9({ record, indice3 }) {
  const perCoppia = new Map();
  for (const r of record) {
    if (!r.soc || !r.cat || r.st > ULTIMA_CONCLUSA || !r.b3?.completo) continue;
    const k = `${r.a.k}|${r.soc}`;
    if (!perCoppia.has(k)) perCoppia.set(k, []);
    perCoppia.get(k).push(r);
  }
  const periodo = (s) => (s < 2009 ? '2004/05-2008/09' : s < 2014 ? '2009/10-2013/14' : s < 2019 ? '2014/15-2018/19' : s < 2024 ? '2019/20-2023/24' : '2024/25-2025/26');
  const esito = {};
  for (const [nome, valore] of [['conZ', (r) => r.b3.valore], ['senzaZ', (r) => indice3(r, { conZ: false }).valore]]) {
    const voci = [];
    for (const rs of perCoppia.values()) {
      const x = indiceSquadra3(rs, valore);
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
    esito[nome] = Object.fromEntries([...tutti.keys()].sort().map((p) => [p, { rapporto: arrotonda(((primi.get(p) ?? 0) / quanti) / (tutti.get(p) / voci.length), 2), atletiSquadra: tutti.get(p) }]));
  }
  return esito;
}

/** Liste per M6: primi 10 di oggi, bozza 2 e bozza 3.1 delle squadre del Lazio, della stagione 2025/26 e "di sempre". */
export function listeLazio({ record }) {
  const perSquadra = new Map();
  for (const r of record) {
    if (!r.soc) continue;
    if (!perSquadra.has(r.soc)) perSquadra.set(r.soc, { reg: new Map(), record: [] });
    const s = perSquadra.get(r.soc);
    s.reg.set(r.reg, (s.reg.get(r.reg) ?? 0) + 1);
    s.record.push(r);
  }
  const voce = (r, x, extra = {}) => ({
    n: r.a.n, y: r.a.y, sx: r.a.sx, valore: x.valore, gare: x.gare?.join(' ') ?? '', ...extra,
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
      // Oggi: migliori punti di ogni gara di tutti gli anni (solo Categoria), stagione in corso compresa.
      const gare = new Map();
      for (const r of rs) {
        if (!r.cat) continue;
        for (const [c, g] of r.gare) {
          const p = Math.max(g[25]?.pV ?? 0, g[50]?.pV ?? 0);
          if (p > (gare.get(c) ?? 0)) gare.set(c, p);
        }
      }
      const oggi = gare.size ? indiceOggi({ gare: new Map([...gare].map(([c, p]) => [c, { 25: { pV: p } }])) }) : null;
      const piene2 = rs.filter((r) => r.cat && r.st <= ULTIMA_CONCLUSA && r.b2?.completo);
      const b2 = piene2.length ? { valore: Math.round(media(piene2.map((r) => r.b2.valore))), gare: [`${piene2.length} stagioni piene`] } : null;
      const x3 = indiceSquadra3(rs);
      const b3 = x3 ? { valore: x3.valore, gare: [`${x3.stagioni} stagioni piene${x3.inCorso ? ', con la stagione in corso' : ''}`] } : null;
      return {
        r: rs[0], oggi, b2, b3,
      };
    });
    const primiSempre = (chi) => sempre.filter((x) => x[chi]).sort((p, q) => q[chi].valore - p[chi].valore).slice(0, 10).map((x) => voce(x.r, x[chi]));
    squadre.push({
      squadra: nome,
      atletiUltima: ultima.length,
      incompletiUltima: ultima.filter((r) => !r.b3?.completo).length,
      atletiSempre: perAtleta.size,
      stagione: { oggi: primi(ultima, 'oggi', false), b2: primi(ultima, 'b2', true), b3: primi(ultima, 'b3', true) },
      sempre: { oggi: primiSempre('oggi'), b2: primiSempre('b2'), b3: primiSempre('b3') },
    });
  }
  return squadre.sort((p, q) => q.atletiUltima - p.atletiUltima);
}

/* ---------- uscite ---------- */

const ordGara = (c) => GARE.indexOf(c);

function csvD(D) {
  const righe = ['sesso,fascia,gara,D,atleti_vasca25,atleti_vasca50'];
  for (const sx of ['M', 'F']) for (const fa of FASCE) for (const c of GARE) {
    const x = D.get(`${sx}|${fa}|${c}`);
    if (x) righe.push([sx, `"${fa}"`, c, arrotonda(x.d), x.n25, x.n50].join(','));
  }
  return `${righe.join('\n')}\n`;
}

function csvE(E, taratura) {
  const righe = ['sesso,fascia,gara,E_partenza,E,rapporto_M2_finale,prestazioni,giri,convergente'];
  for (const sx of ['M', 'F']) for (const fa of FASCE) {
    const t = taratura[`${sx}|${fa}`];
    for (const c of GARE) {
      righe.push([sx, `"${fa}"`, c, t.partenza[c], arrotonda(E.get(`${sx}|${fa}`).get(c)), t.rapporti[c]?.rapporto ?? '', t.rapporti[c]?.prestazioni ?? 0, t.giri, t.convergente ? 'sì' : 'no'].join(','));
    }
  }
  return `${righe.join('\n')}\n`;
}

function csvR(rif, stagioni, daStagione) {
  const righe = ['stagione,stagioni_usate,sesso,gara,eta,R_grezzo,atleti,fonte,R_livellato,R_adulti,eta_adulta,bonus_eta_3_4'];
  for (const s of stagioni) {
    const m = rif.get(s);
    if (!m) continue;
    for (const [chiave, x] of [...m].sort((p, q) => p[0].split('|')[0].localeCompare(q[0].split('|')[0]) || ordGara(p[0].split('|')[1]) - ordGara(q[0].split('|')[1]))) {
      const [sx, c] = chiave.split('|');
      for (let a = x.etaMin; a <= x.etaMax; a++) {
        const g = x.grezzo.get(a);
        righe.push([s, `"${x.finestra.join(' ')}${daStagione[s] ? ` (da ${daStagione[s]})` : ''}"`, sx, c, a, arrotonda(g?.r), g?.n ?? 0, `"${x.fonte.get(a)}"`,
          arrotonda(x.livellato.get(a)), arrotonda(x.adulti), x.adulta, arrotonda(QUOTA * x.gap.get(a))].join(','));
      }
    }
  }
  return `${righe.join('\n')}\n`;
}

function csvZ(Z, fonteZ, stagioni) {
  const righe = ['stagione,sesso,gara,R_adulti_stagione,Z,fonte'];
  for (const s of stagioni) for (const sx of ['M', 'F']) for (const c of GARE) {
    const k = `${s}|${sx}|${c}`;
    if (!Z.has(k)) continue;
    righe.push([s, sx, c, arrotonda(fonteZ.get(k)?.radulti), arrotonda(Z.get(k)), `"${fonteZ.get(k)?.fonte}"`].join(','));
  }
  return `${righe.join('\n')}\n`;
}

function csvS(compS, S) {
  const righe = ['gara,R_adulti_M,E_M_18_e_oltre,R_adulti_F,E_F_18_e_oltre,differenza'];
  for (const x of compS) righe.push([x.c, arrotonda(x.m), arrotonda(x.em), arrotonda(x.f), arrotonda(x.ef), arrotonda(x.diff)].join(','));
  righe.push(`S (media),,,,,${arrotonda(S)}`);
  return `${righe.join('\n')}\n`;
}

function csvK(K) {
  const righe = ['sesso,fascia,gara,vasca,K,atleti'];
  for (const [chiave, m] of [...K].sort()) {
    const [sx, fa] = chiave.split('|');
    for (const [combo, x] of [...m].sort((p, q) => ordGara(p[0].split('|')[0]) - ordGara(q[0].split('|')[0]) || p[0].localeCompare(q[0]))) {
      const [c, v] = combo.split('|');
      righe.push([sx, `"${fa}"`, c, v, arrotonda(x.k), x.n].join(','));
    }
  }
  return `${righe.join('\n')}\n`;
}

/** Peso del documento per l'app: D, E, S, bonus della stagione in corso e Z di tutte le stagioni (e, a parte, i bonus di tutte). */
function pesoDocumento(x) {
  const tondo = (y) => Math.round(y);
  const conBonus = (s) => Object.fromEntries([...x.rif3.get(s)].map(([k, y]) => [k, [...y.gap.values()].map((g) => tondo(QUOTA * g))]));
  const base = {
    D: Object.fromEntries([...x.D].map(([k, y]) => [k, tondo(y.d)])),
    E: Object.fromEntries([...x.E].map(([k, m]) => [k, GARE.map((c) => tondo(m.get(c)))])),
    S: tondo(x.S),
    B: conBonus(IN_CORSO),
    Z: Object.fromEntries([...new Set([...x.Z.keys()].map((k) => k.split('|')[0]))].map((s) => [s, Object.fromEntries(['M', 'F'].map((sx) => [sx, GARE.map((c) => tondo(x.Z.get(`${s}|${sx}|${c}`) ?? 0))]))])),
  };
  const tutti = { ...base, BT: Object.fromEntries(concluse(x.esistenti).map((s) => [s, conBonus(s)])) };
  return { byteMinimo: JSON.stringify(base).length, byteConBonusDiTutteLeStagioni: JSON.stringify(tutti).length, stagioniZ: Object.keys(base.Z).length };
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
    atletiConTempi: atleti.length,
    stagioniAtleta: x.record.length,
    megabyteScaricati: arrotonda(scaricati / 1e6),
    secondiLettura,
    secondiCalcolo,
    documento: pesoDocumento(x),
    giriK: x.infoK,
    taratura: Object.fromEntries(Object.entries(x.taratura).map(([k, t]) => [k, { atleti: t.atleti, giri: t.giri, convergente: t.convergente }])),
    S: arrotonda(x.S),
    riferimentiPresiDaAltreStagioni: { bozza2: x.daStagione2, bozza3: x.daStagione3 },
  };
  writeFileSync(join(cartella, 'misure.json'), JSON.stringify({ fattibilita, taratura: x.taratura, misure: x.misure }, null, 1));
  writeFileSync(join(cartella, 'D.csv'), csvD(x.D));
  writeFileSync(join(cartella, 'E.csv'), csvE(x.E, x.taratura));
  writeFileSync(join(cartella, 'R.csv'), csvR(x.rif3, [2022, 2023, 2024, 2025], x.daStagione3));
  writeFileSync(join(cartella, 'R-tutte-le-stagioni.csv'), csvR(x.rif3, concluse(x.esistenti), x.daStagione3));
  writeFileSync(join(cartella, 'Z.csv'), csvZ(x.Z, x.fonteZ, x.esistenti));
  writeFileSync(join(cartella, 'S.csv'), csvS(x.compS, x.S));
  writeFileSync(join(cartella, 'K-bozza2.csv'), csvK(x.K));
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
