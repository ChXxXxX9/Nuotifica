// Prova del nuovo Indice Cloro (bozza 2 della chat Indice Cloro) contro quello di oggi. Non tocca l'app:
// legge i dati di tutta Italia dal Realtime Database (a/), calcola K, R e i due indici e scrive le misure
// M1-M6 in una cartella, che il workflow cifra. Nei log solo numeri aggregati, mai nomi.
//   node src/prova-indice.js <cartella>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from './google.js';
import { trovaUrlRtdb, creaRtdb } from './rtdb.js';
import { punti, tabella } from './punti.js';
import { eCategoria } from './dati-italia.js';

export const STAGIONI = [2023, 2024, 2025]; // misurate (2023 = 2023/24)
export const STAGIONI_K = [2023, 2024, 2025]; // ultime 3 concluse
export const ULTIMA_CONCLUSA = 2025;
const PESI = [0.5, 0.3, 0.2];
export const QUOTA_ETA = 0.75;
const MIN_ATLETI_R = 50;
export const ETA_MIN = 12;
export const ETA_MAX = 30;
const RIF = '100SL|50';
const PAGINA = 2500;
export const GARE = ['50SL', '100SL', '200SL', '400SL', '800SL', '1500SL', '50DO', '100DO', '200DO',
  '50RA', '100RA', '200RA', '50FA', '100FA', '200FA', '100MI', '200MI', '400MI'];
const stile = (c) => c.replace(/^\d+/, '');
const distanza = (c) => Number(c.match(/^\d+/)[0]);
export const fascia = (eta) => (eta <= 14 ? 'fino a 14' : eta <= 17 ? '15-17' : '18 e oltre');
const LAZIO = '12';

// Una sola tabella dei tempi base per tutte le stagioni: la più recente.
const BASE = { 25: tabella(25, '2026-09-01'), 50: tabella(50, '2026-09-01') };
export function puntiNuovi(ms, c, sx, v) {
  const b = BASE[v]?.[sx === 'F' ? 'F' : 'M']?.[c];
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

/** Da a/{chiave} alle stagioni utili: solo tempi da Categoria, solo gare individuali, niente passaggi. */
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
    if (st > ULTIMA_CONCLUSA || !eCategoria(anno, sx, st)) continue;
    const [testa, ...righe] = String(doc[chiave]).split('~');
    const [soc, reg] = testa.split('|');
    const gare = new Map();
    for (const riga of righe) {
      const [c, v, t, d, l, tp] = riga.split('|');
      if (tp === 'p' || !GARE.includes(c)) continue;
      const vasca = Number(v);
      const ms = Number(t);
      if (![25, 50].includes(vasca) || !(ms > 0)) continue;
      const pNuovi = puntiNuovi(ms, c, sx, vasca);
      const pVecchi = punti(ms, c, sx, vasca, d);
      if (!pNuovi && !pVecchi) continue;
      if (!gare.has(c)) gare.set(c, {});
      const g = gare.get(c);
      if (!g[vasca] || ms < g[vasca].t) {
        g[vasca] = {
          t: ms, d: d ?? '', l: l ?? '', pV: pVecchi ?? 0, pN: pNuovi ?? 0,
        };
      }
    }
    if (gare.size) {
      stagioni.set(st, {
        st, eta: st + 1 - anno, soc: soc ?? '', reg: reg ?? '', gare,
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

/* ---------- K: correzione delle gare ---------- */

/** Le "stagioni-atleta" (record): una per atleta e stagione, con le gare. */
export function recordDi(atleti) {
  const tutti = [];
  for (const a of atleti) for (const s of a.stagioni.values()) tutti.push({ a, ...s });
  return tutti;
}

/** K per sesso, fascia e gara|vasca, con la mediana ripetuta. Riferimento: 100 SL in vasca da 50 = 0. */
export function calcolaK(record, { stagioni = STAGIONI_K, giri = 60 } = {}) {
  const gruppi = new Map();
  for (const r of record) {
    if (!stagioni.includes(r.st)) continue;
    const oss = [];
    for (const [c, g] of r.gare) for (const v of [25, 50]) if (g[v]?.pN) oss.push([`${c}|${v}`, g[v].pN]);
    if (oss.length < 2) continue;
    const chiave = `${r.a.sx}|${fascia(r.eta)}`;
    if (!gruppi.has(chiave)) gruppi.set(chiave, []);
    gruppi.get(chiave).push(oss);
  }
  const K = new Map(); // "sx|fascia" -> Map(combo -> { k, n })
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
      const rif = nuovo.get(RIF) ?? 0;
      for (const [c, x] of nuovo) nuovo.set(c, x - rif);
      delta = Math.max(...[...nuovo].map(([c, x]) => Math.abs(x - k.get(c))));
      k = nuovo;
    }
    K.set(chiave, new Map([...k].map(([c, x]) => [c, { k: x, n: combo.get(c) }])));
    info[chiave] = { atleti: unita.length, giri: giro, ultimoCambio: arrotonda(delta, 3) };
  }
  return { K, info };
}

/** Punti forza della stagione-atleta: per ogni gara il più alto tra le due vasche. Aggiunge r.pf (Map). */
export function aggiungiPuntiForza(record, K) {
  let senzaK = 0;
  for (const r of record) {
    const kk = K.get(`${r.a.sx}|${fascia(r.eta)}`);
    r.pf = new Map();
    for (const [c, g] of r.gare) {
      let meglio = null;
      for (const v of [25, 50]) {
        if (!g[v]?.pN) continue;
        const corr = kk?.get(`${c}|${v}`);
        if (!corr) senzaK++;
        const x = g[v].pN - (corr?.k ?? 0);
        if (meglio == null || x > meglio) meglio = x;
      }
      if (meglio != null) r.pf.set(c, meglio);
    }
  }
  return senzaK;
}

/* ---------- R: livelli per età e bonus età ---------- */

/** I primi 10 di ogni stagione, sesso, gara ed età (media dei loro punti forza) e quanti atleti. */
export function primiPerEta(record) {
  const tab = new Map();
  for (const r of record) {
    if (r.eta < ETA_MIN || r.eta > ETA_MAX) continue;
    for (const [c, x] of r.pf) {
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

/** Stagioni usate per i riferimenti della stagione S: S−1, S e S+1 concluse (se meno di 3, le ultime 3 concluse). */
export function finestra(S, esistenti) {
  const concluse = esistenti.filter((x) => x <= ULTIMA_CONCLUSA).sort((p, q) => p - q);
  const w = [S - 1, S, S + 1].filter((x) => concluse.includes(x));
  if (w.length >= 3) return w;
  return concluse.filter((x) => x <= Math.min(S + 1, ULTIMA_CONCLUSA)).slice(-3);
}

/** Gare dello stesso stile in ordine di vicinanza (es. 1500 SL → 800, 400, …). */
const vicine = (c) => GARE.filter((x) => x !== c && stile(x) === stile(c))
  .sort((p, q) => Math.abs(Math.log(distanza(p) / distanza(c))) - Math.abs(Math.log(distanza(q) / distanza(c)))
    || distanza(p) - distanza(q));

/**
 * Riferimenti per età della stagione S: per sesso e gara, R grezzo, R livellato, R adulti, età adulta e
 * bonus per ogni età (ETA_MIN…ETA_MAX).
 */
export function riferimentiStagione(S, primi, esistenti, quota = QUOTA_ETA) {
  const w = finestra(S, esistenti);
  const eta = [];
  for (let a = ETA_MIN; a <= ETA_MAX; a++) eta.push(a);
  const esito = new Map();
  for (const sx of ['M', 'F']) {
    // R grezzo: media, sulle stagioni della finestra, della media dei primi 10.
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
      // Livellamento: media con le due età vicine.
      const liv = new Map();
      for (const a of eta) {
        if (R.get(a) == null) {
          liv.set(a, null);
          continue;
        }
        liv.set(a, media([a - 1, a, a + 1].map((b) => R.get(b)).filter((x) => x != null)));
      }
      const definite = eta.filter((a) => liv.get(a) != null);
      if (!definite.length) continue;
      let adulta = definite[0];
      for (const a of definite) if (liv.get(a) > liv.get(adulta)) adulta = a;
      const radulti = liv.get(adulta);
      // Non scende da un'età alla successiva finché non arriva al massimo.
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
      const bonus = new Map(eta.map((a) => [a, a >= adulta ? 0 : quota * (radulti - mono.get(a))]));
      esito.set(`${sx}|${c}`, {
        finestra: w, grezzo: g.perEta, fonte, livellato: mono, adulti: radulti, adulta, bonus,
      });
    }
  }
  return esito;
}

/** Bonus età di una gara (0 se manca il riferimento o dall'età adulta in poi). */
export function bonusEta(rif, sx, c, eta) {
  const x = rif?.get(`${sx}|${c}`);
  if (!x) return 0;
  if (eta > ETA_MAX) return 0;
  return x.bonus.get(Math.max(eta, ETA_MIN)) ?? 0;
}

/* ---------- i due indici ---------- */

export function indiceVecchio(r) {
  const migliori = [...r.gare].map(([c, g]) => [c, Math.max(g[25]?.pV ?? 0, g[50]?.pV ?? 0)])
    .filter(([, p]) => p > 0).sort((p, q) => q[1] - p[1]).slice(0, 3);
  if (!migliori.length) return null;
  const pesi = PESI.slice(0, migliori.length);
  const tot = pesi.reduce((x, y) => x + y, 0);
  return { valore: Math.round(migliori.reduce((t, [, p], i) => t + p * pesi[i], 0) / tot), gare: migliori.map(([c]) => c), migliore: migliori[0][0] };
}

export function indiceNuovo(r, rif) {
  const f = [...r.pf].map(([c, x]) => [c, x + bonusEta(rif, r.a.sx, c, r.eta)]).sort((p, q) => q[1] - p[1]);
  if (!f.length) return null;
  const tre = f.slice(0, 3);
  const valore = Math.round(tre.reduce((t, [, x], i) => t + x * PESI[i], 0));
  return {
    valore, completo: f.length >= 3, gare: tre.map(([c]) => c), migliore: f[0][0], f: tre.map(([, x]) => Math.round(x)),
  };
}

/* ---------- misure ---------- */

/** Coppie concordanti e discordanti (chi ha l'indice più alto ha anche il tempo migliore). */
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

export function misuraM1(perChiave, record) {
  const esito = {};
  for (const tipo of ['stessaGara', 'stagione']) {
    const gruppi = new Map();
    for (const r of record) {
      if (!STAGIONI.includes(r.st)) continue;
      const prima = perChiave.get(`${r.a.k}|${r.st - 1}`);
      if (!prima?.vecchio || !prima?.nuovo?.completo) continue;
      for (const [c, g] of r.gare) {
        for (const v of [25, 50]) {
          if (!g[v]) continue;
          const chiave = [r.st, r.a.sx, r.eta, c, v, ...(tipo === 'stessaGara' ? [g[v].d, g[v].l] : [])].join('|');
          if (!gruppi.has(chiave)) gruppi.set(chiave, { t: [], v: [], n: [] });
          const x = gruppi.get(chiave);
          x.t.push(g[v].t);
          x.v.push(prima.vecchio.valore);
          x.n.push(prima.nuovo.valore);
        }
      }
    }
    const tot = {
      vecchio: [0, 0], nuovo: [0, 0], gruppi: 0, perStagione: {},
    };
    for (const [chiave, x] of gruppi) {
      if (x.t.length < 2) continue;
      if (tipo === 'stessaGara' && !chiave.split('|')[6]) continue; // senza luogo non si sa se era la stessa gara
      tot.gruppi++;
      const st = chiave.split('|')[0];
      tot.perStagione[st] ??= { vecchio: [0, 0], nuovo: [0, 0] };
      for (const [nome, ind] of [['vecchio', x.v], ['nuovo', x.n]]) {
        const [si, no] = concordanza(x.t, ind);
        tot[nome][0] += si;
        tot[nome][1] += no;
        tot.perStagione[st][nome][0] += si;
        tot.perStagione[st][nome][1] += no;
      }
    }
    const pct = ([si, no]) => (si + no ? arrotonda((100 * si) / (si + no)) : null);
    esito[tipo] = {
      coppieVecchio: tot.vecchio[0] + tot.vecchio[1],
      coppieNuovo: tot.nuovo[0] + tot.nuovo[1],
      vecchio: pct(tot.vecchio),
      nuovo: pct(tot.nuovo),
      gruppi: tot.gruppi,
      perStagione: Object.fromEntries(Object.entries(tot.perStagione).map(([st, y]) => [st, { vecchio: pct(y.vecchio), nuovo: pct(y.nuovo), coppie: y.nuovo[0] + y.nuovo[1] }])),
    };
  }
  return esito;
}

export function misuraM2(misurati) {
  // Popolazione: chi ha almeno 3 gare (stessa per i due indici).
  const pop = misurati.filter((r) => r.nuovo?.completo);
  const quote = (insieme, chi) => {
    const migliore = new Map();
    const prestazioni = new Map();
    let nm = 0;
    let np = 0;
    for (const r of insieme) {
      const c = r[chi].migliore;
      migliore.set(c, (migliore.get(c) ?? 0) + 1);
      nm++;
      for (const g of r.gare.keys()) {
        prestazioni.set(g, (prestazioni.get(g) ?? 0) + 1);
        np++;
      }
    }
    return Object.fromEntries(GARE.map((c) => {
      const qm = (migliore.get(c) ?? 0) / nm;
      const qp = (prestazioni.get(c) ?? 0) / np;
      return [c, { rapporto: qp ? arrotonda(qm / qp, 2) : null, quotaMigliore: arrotonda(100 * qm, 1), quotaPrestazioni: arrotonda(100 * qp, 1) }];
    }));
  };
  const primiSquadra = (chi) => {
    const perSquadra = new Map();
    for (const r of pop) {
      const k = `${r.st}|${r.soc}`;
      if (!perSquadra.has(k)) perSquadra.set(k, []);
      perSquadra.get(k).push(r);
    }
    return [...perSquadra.values()].flatMap((xs) => xs.sort((p, q) => q[chi].valore - p[chi].valore).slice(0, 10));
  };
  const esito = { atleti: pop.length };
  for (const chi of ['vecchio', 'nuovo']) {
    esito[chi] = {
      tutti: quote(pop, chi),
      primi10Squadre: quote(primiSquadra(chi), chi),
      maschi: quote(pop.filter((r) => r.a.sx === 'M'), chi),
      femmine: quote(pop.filter((r) => r.a.sx === 'F'), chi),
    };
  }
  return esito;
}

const etichettaEta = (a) => (a >= 25 ? '25+' : String(a));

export function misuraM3(misurati) {
  const pop = misurati.filter((r) => r.nuovo?.completo);
  const esito = {};
  for (const sx of ['M', 'F']) {
    esito[sx] = {};
    for (const chi of ['vecchio', 'nuovo']) {
      const tutti = new Map();
      const primi = new Map();
      let nt = 0;
      let np = 0;
      for (const st of STAGIONI) {
        const xs = pop.filter((r) => r.st === st && r.a.sx === sx).sort((p, q) => q[chi].valore - p[chi].valore);
        const quanti = Math.ceil(xs.length / 10);
        xs.forEach((r, i) => {
          const e = etichettaEta(r.eta);
          tutti.set(e, (tutti.get(e) ?? 0) + 1);
          nt++;
          if (i < quanti) {
            primi.set(e, (primi.get(e) ?? 0) + 1);
            np++;
          }
        });
      }
      esito[sx][chi] = Object.fromEntries([...tutti.keys()].sort((p, q) => parseInt(p, 10) - parseInt(q, 10)).map((e) => {
        const qt = tutti.get(e) / nt;
        const qp = (primi.get(e) ?? 0) / np;
        return [e, { rapporto: arrotonda(qp / qt, 2), atleti: tutti.get(e) }];
      }));
    }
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

export function misuraM4(perChiave, record) {
  const esito = {};
  for (const st of [STAGIONI[0] - 1, ...STAGIONI.slice(0, -1)]) {
    const coppie = [];
    for (const r of record) {
      if (r.st !== st) continue;
      const a = perChiave.get(`${r.a.k}|${st}`);
      const b = perChiave.get(`${r.a.k}|${st + 1}`);
      if (a?.nuovo?.completo && b?.nuovo?.completo) coppie.push([a, b]);
    }
    const riga = { atleti: coppie.length };
    for (const chi of ['vecchio', 'nuovo']) {
      const x = coppie.map(([a]) => a[chi].valore);
      const y = coppie.map(([, b]) => b[chi].valore);
      riga[chi] = { pearson: arrotonda(pearson(x, y), 3), spearman: arrotonda(pearson(ranghi(x), ranghi(y)), 3) };
    }
    // Alla pari d'età: correlazione dentro ogni sesso ed età (gruppi di almeno 30), media pesata.
    const gruppi = new Map();
    for (const [a, b] of coppie) {
      const k = `${a.sx}|${a.eta}`;
      if (!gruppi.has(k)) gruppi.set(k, []);
      gruppi.get(k).push([a, b]);
    }
    for (const chi of ['vecchio', 'nuovo']) {
      let somma = 0;
      let n = 0;
      for (const xs of gruppi.values()) {
        if (xs.length < 30) continue;
        const c = pearson(xs.map(([a]) => a[chi].valore), xs.map(([, b]) => b[chi].valore));
        if (c == null) continue;
        somma += c * xs.length;
        n += xs.length;
      }
      riga[chi].pearsonAllaPariEta = arrotonda(somma / n, 3);
    }
    esito[`${st}→${st + 1}`] = riga;
  }
  return esito;
}

export function misuraM5(misurati) {
  const pop = misurati.filter((r) => r.nuovo?.completo);
  const esito = { vasca: {}, sesso: {} };
  for (const chi of ['vecchio', 'nuovo']) {
    const solo = (v) => pop.filter((r) => [...r.gare.values()].every((g) => g[v] && !g[v === 25 ? 50 : 25]));
    const tutti = pop.map((r) => r[chi].valore);
    const m = media(tutti);
    const ds = Math.sqrt(media(tutti.map((x) => (x - m) ** 2)));
    const s25 = solo(25).map((r) => r[chi].valore);
    const s50 = solo(50).map((r) => r[chi].valore);
    esito.vasca[chi] = {
      solo25: { atleti: s25.length, media: arrotonda(media(s25)) },
      solo50: { atleti: s50.length, media: arrotonda(media(s50)) },
      differenza: arrotonda(media(s25) - media(s50)),
      differenzaInDeviazioni: arrotonda((media(s25) - media(s50)) / ds, 2),
    };
    let nf = 0;
    let n = 0;
    let pf = 0;
    let p = 0;
    for (const st of STAGIONI) {
      const xs = pop.filter((r) => r.st === st).sort((x, y) => y[chi].valore - x[chi].valore);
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

/** Primi 10 vecchi e nuovi delle squadre del Lazio: della stagione 2025/26 e "di sempre" (fino al 2025/26). */
export function listeLazio(record, perChiave) {
  const perSquadra = new Map();
  for (const r of record) {
    if (!r.soc) continue;
    if (!perSquadra.has(r.soc)) perSquadra.set(r.soc, { reg: new Map(), record: [] });
    const s = perSquadra.get(r.soc);
    s.reg.set(r.reg, (s.reg.get(r.reg) ?? 0) + 1);
    s.record.push(r);
  }
  const squadre = [];
  for (const [nome, s] of perSquadra) {
    const reg = [...s.reg].sort((p, q) => q[1] - p[1])[0]?.[0];
    if (reg !== LAZIO) continue;
    const ultima = s.record.filter((r) => r.st === ULTIMA_CONCLUSA);
    const voce = (r, x, extra = {}) => ({
      n: r.a.n, y: r.a.y, sx: r.a.sx, valore: x.valore, gare: x.gare?.join(' ') ?? '', ...extra,
    });
    const stagioneVecchio = ultima.map((r) => [r, perChiave.get(`${r.a.k}|${r.st}`)]).filter(([, x]) => x?.vecchio)
      .sort((p, q) => q[1].vecchio.valore - p[1].vecchio.valore).slice(0, 10).map(([r, x]) => voce(r, x.vecchio));
    const conNuovo = ultima.map((r) => [r, perChiave.get(`${r.a.k}|${r.st}`)]).filter(([, x]) => x?.nuovo);
    const stagioneNuovo = conNuovo.filter(([, x]) => x.nuovo.completo)
      .sort((p, q) => q[1].nuovo.valore - p[1].nuovo.valore).slice(0, 10).map(([r, x]) => voce(r, x.nuovo));
    // Di sempre: vecchio = migliori punti di ogni gara di tutti gli anni in squadra (come oggi);
    // nuovo = media degli indici delle stagioni piene (almeno 3 gare) in squadra.
    const perAtleta = new Map();
    for (const r of s.record) {
      if (!perAtleta.has(r.a.k)) perAtleta.set(r.a.k, []);
      perAtleta.get(r.a.k).push(r);
    }
    const sempre = [...perAtleta.values()].map((rs) => {
      const gare = new Map();
      for (const r of rs) {
        for (const [c, g] of r.gare) {
          const p = Math.max(g[25]?.pV ?? 0, g[50]?.pV ?? 0);
          if (p > (gare.get(c) ?? 0)) gare.set(c, p);
        }
      }
      const vecchio = indiceVecchio({ gare: new Map([...gare].map(([c, p]) => [c, { 25: { pV: p } }])) });
      const piene = rs.map((r) => perChiave.get(`${r.a.k}|${r.st}`)?.nuovo).filter((x) => x?.completo);
      const nuovo = piene.length ? { valore: Math.round(media(piene.map((x) => x.valore))), gare: [`${piene.length} stagioni piene`] } : null;
      return { r: rs[0], vecchio, nuovo };
    });
    const sempreVecchio = sempre.filter((x) => x.vecchio).sort((p, q) => q.vecchio.valore - p.vecchio.valore).slice(0, 10).map((x) => voce(x.r, x.vecchio));
    const sempreNuovo = sempre.filter((x) => x.nuovo).sort((p, q) => q.nuovo.valore - p.nuovo.valore).slice(0, 10).map((x) => voce(x.r, x.nuovo));
    squadre.push({
      squadra: nome,
      atletiUltima: ultima.length,
      incompletiUltima: conNuovo.filter(([, x]) => !x.nuovo.completo).length,
      atletiSempre: perAtleta.size,
      senzaStagionePiena: sempre.filter((x) => !x.nuovo).length,
      stagioneVecchio,
      stagioneNuovo,
      sempreVecchio,
      sempreNuovo,
    });
  }
  return squadre.sort((p, q) => q.atletiUltima - p.atletiUltima);
}

/* ---------- tutto insieme ---------- */

export function calcolaTutto(atleti, log = () => {}) {
  const record = recordDi(atleti);
  log(`Stagioni-atleta da Categoria: ${record.length}.`);
  const { K, info: infoK } = calcolaK(record);
  const senzaK = aggiungiPuntiForza(record, K);
  const esistenti = [...new Set(record.map((r) => r.st))].sort((p, q) => p - q);
  const primi = primiPerEta(record);

  // Stagioni con pochi dati: si usano i riferimenti della stagione più vicina che ne ha abbastanza.
  const conta = new Map();
  for (const r of record) conta.set(`${r.st}|${r.a.sx}`, (conta.get(`${r.st}|${r.a.sx}`) ?? 0) + 1);
  const mediaK = (sx) => media(STAGIONI_K.map((s) => conta.get(`${s}|${sx}`) ?? 0));
  const abbastanza = (s) => ['M', 'F'].every((sx) => (conta.get(`${s}|${sx}`) ?? 0) >= 0.4 * mediaK(sx));
  const buone = esistenti.filter(abbastanza);
  const rif = new Map();
  const daStagione = {};
  for (const s of esistenti) {
    const usa = abbastanza(s) ? s : [...buone].sort((p, q) => Math.abs(p - s) - Math.abs(q - s) || q - p)[0];
    if (usa !== s) daStagione[s] = usa;
    if (!rif.has(usa)) rif.set(usa, riferimentiStagione(usa, primi, esistenti));
    rif.set(s, rif.get(usa));
  }

  const perChiave = new Map();
  for (const r of record) {
    const x = {
      vecchio: indiceVecchio(r), nuovo: indiceNuovo(r, rif.get(r.st)), sx: r.a.sx, eta: r.eta,
    };
    r.vecchio = x.vecchio;
    r.nuovo = x.nuovo;
    perChiave.set(`${r.a.k}|${r.st}`, x);
  }
  const misurati = record.filter((r) => STAGIONI.includes(r.st) && r.vecchio && r.nuovo);
  const misure = {
    M1: misuraM1(perChiave, record),
    M2: misuraM2(misurati),
    M3: misuraM3(misurati),
    M4: misuraM4(perChiave, record),
    M5: misuraM5(misurati),
  };
  const lazio = listeLazio(record, perChiave);

  // Sensibilità al peso dell'età (per la taratura): M2 e M3 con il bonus a 1/2, 3/4 e 1.
  const sensibilita = {};
  for (const quota of [0.5, 0.75, 1]) {
    const rq = new Map();
    for (const s of [...new Set(STAGIONI.map((x) => daStagione[x] ?? x))]) rq.set(s, riferimentiStagione(s, primi, esistenti, quota));
    const mq = misurati.map((r) => ({ ...r, nuovo: indiceNuovo(r, rq.get(daStagione[r.st] ?? r.st)) }));
    const m2 = misuraM2(mq).nuovo.tutti;
    const m3 = misuraM3(mq);
    sensibilita[quota] = {
      M2: Object.fromEntries(['400SL', '800SL', '1500SL', '50DO', '50RA', '50FA', '100SL'].map((c) => [c, m2[c].rapporto])),
      M3: Object.fromEntries(['M', 'F'].map((sx) => [sx, Object.fromEntries(Object.entries(m3[sx].nuovo).map(([e, y]) => [e, y.rapporto]))])),
    };
  }
  misure.sensibilitaEta = sensibilita;
  return {
    record, K, infoK, senzaK, rif, daStagione, conta, misure, lazio, esistenti,
  };
}

/* ---------- uscite ---------- */

function csvK(K) {
  const righe = ['sesso,fascia,gara,vasca,K,atleti'];
  for (const [chiave, m] of [...K].sort()) {
    const [sx, fa] = chiave.split('|');
    for (const [combo, x] of [...m].sort((p, q) => GARE.indexOf(p[0].split('|')[0]) - GARE.indexOf(q[0].split('|')[0]) || p[0].localeCompare(q[0]))) {
      const [c, v] = combo.split('|');
      righe.push([sx, `"${fa}"`, c, v, arrotonda(x.k), x.n].join(','));
    }
  }
  return `${righe.join('\n')}\n`;
}

function csvR(rif, stagioni, daStagione) {
  const righe = ['stagione,stagioni_usate,sesso,gara,eta,R_grezzo,atleti,fonte,R_livellato,R_adulti,eta_adulta,bonus_eta'];
  for (const s of stagioni) {
    const m = rif.get(s);
    if (!m) continue;
    for (const [chiave, x] of [...m].sort((p, q) => p[0].split('|')[0].localeCompare(q[0].split('|')[0]) || GARE.indexOf(p[0].split('|')[1]) - GARE.indexOf(q[0].split('|')[1]))) {
      const [sx, c] = chiave.split('|');
      for (let a = ETA_MIN; a <= ETA_MAX; a++) {
        const g = x.grezzo.get(a);
        righe.push([s, `"${x.finestra.join(' ')}${daStagione[s] ? ` (da ${daStagione[s]})` : ''}"`, sx, c, a, arrotonda(g?.r), g?.n ?? 0, `"${x.fonte.get(a)}"`,
          arrotonda(x.livellato.get(a)), arrotonda(x.adulti), x.adulta, arrotonda(x.bonus.get(a))].join(','));
      }
    }
  }
  return `${righe.join('\n')}\n`;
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
  log(`Letti ${letti} atleti (${atleti.length} con tempi da Categoria), ${Math.round(scaricati / 1e6)} MB scaricati in ${secondiLettura} s.`);

  const t0 = Date.now();
  const x = calcolaTutto(atleti, log);
  const secondiCalcolo = Math.round((Date.now() - t0) / 1000);

  // Quanto pesano K e i bonus di una stagione, se l'app li dovesse leggere.
  const rifUltima = x.rif.get(ULTIMA_CONCLUSA);
  const doc = {
    K: Object.fromEntries([...x.K].map(([k, m]) => [k, Object.fromEntries([...m].map(([c, y]) => [c, Math.round(y.k * 10) / 10]))])),
    B: Object.fromEntries([...rifUltima].map(([k, y]) => [k, [...y.bonus.values()].map((b) => Math.round(b))])),
  };
  const fattibilita = {
    atletiLetti: letti,
    atletiConCategoria: atleti.length,
    stagioniAtleta: x.record.length,
    megabyteScaricati: arrotonda(scaricati / 1e6),
    secondiLettura,
    secondiCalcolo,
    byteDocumentoKeBonus: JSON.stringify(doc).length,
    giriK: x.infoK,
    combinazioniSenzaK: x.senzaK,
    stagioniConRiferimentiPresiDaAltre: x.daStagione,
    stagioniAtletaPerStagione: Object.fromEntries([...x.conta].sort()),
  };
  writeFileSync(join(cartella, 'misure.json'), JSON.stringify({ fattibilita, misure: x.misure }, null, 1));
  writeFileSync(join(cartella, 'K.csv'), csvK(x.K));
  writeFileSync(join(cartella, 'R.csv'), csvR(x.rif, [STAGIONI[0] - 1, ...STAGIONI], x.daStagione));
  writeFileSync(join(cartella, 'R-tutte-le-stagioni.csv'), csvR(x.rif, x.esistenti, x.daStagione));
  writeFileSync(join(cartella, 'squadre-lazio.json'), JSON.stringify(x.lazio, null, 1));
  const m = x.misure;
  const riassunto = `M1 stessa gara: vecchio ${m.M1.stessaGara.vecchio}% · nuovo ${m.M1.stessaGara.nuovo}% (${m.M1.stessaGara.coppieNuovo} coppie); `
    + `M4 ${Object.entries(m.M4).map(([k, y]) => `${k} ${y.vecchio.pearson}/${y.nuovo.pearson}`).join(', ')}; `
    + `${Math.round(scaricati / 1e6)} MB scaricati, ${secondiLettura + secondiCalcolo} s.`;
  console.log(process.env.GITHUB_ACTIONS ? `::notice title=Prova indice::${riassunto}` : riassunto);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  principale().catch((e) => {
    console.log(`::error title=Prova indice::${String(e.message).slice(0, 300)}`);
    process.exit(1);
  });
}
