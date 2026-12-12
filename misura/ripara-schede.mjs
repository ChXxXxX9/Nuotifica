// Una volta sola: toglie dalle schede degli atleti i risultati delle gare in diretta che la fonte ha poi
// sostituito o tolto (un tempo sbagliato corretto dopo, con una riga nuova), ricalcola i personali che venivano
// proprio da quei tempi e chiede "Rileggi la gara" per le gare toccate (PB e SB delle righe ricalcolati).
// Con RIPARA=1 scrive, altrimenti conta soltanto. Nei log solo numeri; il dettaglio solo negli esiti cifrati.
import { writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore, comeData } from '../controller/src/firestore.js';
import { trovaUrlRtdb, creaRtdb } from '../controller/src/rtdb.js';
import { leggiAtletaItalia } from '../controller/src/dati-italia.js';
import { stagione, leggiPrimato } from '../controller/src/gare.js';

const SCRIVI = process.env.RIPARA === '1';
const IMPRONTE = ['14a98f8baf6e87d9a2de', '3f81b02ca16a44790511'];
const cartella = process.argv[2] ?? 'esiti';
mkdirSync(cartella, { recursive: true });
const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const chiama = creaClientGoogle(creaGestoreToken(account));
const db = creaFirestore(chiama, account.project_id);
const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
const impronta = (k) => createHash('sha256').update(k.replace(/-\d{4}$/, '')).digest('hex').slice(0, 20);
const adesso = new Date().toISOString();
const st = stagione(adesso.slice(0, 10));

// 1. Righe attuali di ogni gara in diretta (quelle dell'ultima lettura di ogni sede).
const live = (await db.leggi('meta/live')) ?? {};
const gare = new Map(); // id -> { attuali: Map(id riga -> valore), vasca }
const chiavi = new Set();
let saltate = 0;
for (const [id, g] of Object.entries(live.gare ?? {})) {
  const sedi = g.sedi ?? [];
  if (!sedi.length) { saltate++; continue; }
  const stati = await db.leggiTanti(sedi.map((sd) => `stato-live/${sd}`));
  // Una sede mai letta o senza righe: la gara non si tocca.
  if ([...stati.values()].some((d) => !d?.righe || !Object.keys(d.righe).length)) { saltate++; continue; }
  const attuali = new Map();
  for (const d of stati.values()) {
    for (const [rid, testo] of Object.entries(d.righe)) {
      attuali.set(rid, String(testo).split('|')[0]);
      const k = String(testo).split('|')[3];
      if (k) chiavi.add(k);
    }
  }
  gare.set(id, { attuali, vasca: Number(g.vasca), tipo: g.tipo ?? '' });
  // Anche gli atleti nei documenti della gara (righe vecchie senza chiave nello stato).
  const docs = await db.elenca(`gare/${id}/categorie`).catch(() => []);
  for (const doc of docs) for (const ev of doc.eventi ?? []) for (const b of ev.b ?? []) for (const r of b.r ?? []) if (r.k) chiavi.add(r.k);
}

// 2. Schede: risultati di quelle gare con una riga che non c'è più, o con un tempo diverso da quello di adesso
//    (la riga è rimasta ma la fonte ha corretto il tempo: il risultato vecchio era rimasto accanto al nuovo).
const vecchia = (x) => {
  const g = x?.g && gare.get(x.g);
  if (!g || !String(x.i ?? '').startsWith(`${x.g}|`)) return false;
  const v = g.attuali.get(String(x.i).slice(x.g.length + 1));
  if (v === undefined) return true;
  return `${x.t ?? x.x ?? ''}` !== v;
};
const schede = await db.leggiTanti([...chiavi].map((k) => `atleti/${k}`));
const daSistemare = [];
let date1970 = 0;
for (const [percorso, doc] of schede) {
  const r = doc?.r ?? [];
  date1970 += r.filter((x) => x.d && x.d < '2000').length;
  const via = r.filter(vecchia);
  if (via.length) daSistemare.push({ k: percorso.slice(7), via });
}

// 3. Si tolgono (rileggendo la scheda subito prima, per non perdere un risultato appena aggiunto).
const perGara = new Map();
const uscita = {
  scrivi: SCRIVI, gare: gare.size, saltate, atleti: chiavi.size, schede: daSistemare.length, date1970, tolti: 0, primati: 0, lavori: 0, dettaglio: [], verifiche: [],
};
const primatiCache = new Map();
const primatiToccati = new Set();
for (const { k, via } of daSistemare) {
  const doc = SCRIVI ? await db.leggi(`atleti/${k}`) : schede.get(`atleti/${k}`);
  if (!doc?.r) continue;
  const resto = doc.r.filter((x) => !vecchia(x));
  const tolti = doc.r.length - resto.length;
  if (!tolti) continue;
  uscita.tolti += tolti;
  for (const x of via) perGara.set(x.g, (perGara.get(x.g) ?? 0) + 1);
  if (SCRIVI) await db.aggiorna(`atleti/${k}`, { r: resto, agg: comeData(adesso) });

  // Personali e stagionali che venivano proprio da un tempo tolto: ricalcolati da tutta Italia + scheda pulita.
  const it = leggiAtletaItalia(await rtdb.leggi(`a/${k}`).catch(() => null));
  const valido = (x) => x && x.c && Number(x.t) > 0 && x.d && x.tp !== 'p';
  const storia = [
    ...(it?.r ?? []).filter(valido).map((x) => ({ c: x.c, v: Number(x.v), t: Number(x.t), d: x.d })),
    ...resto.filter(valido).map((x) => ({ c: x.c, v: Number(x.v), t: Number(x.t), d: x.d })),
  ];
  const sx = doc.sx === 'F' ? 'F' : 'M';
  const toccate = new Map();
  for (const x of via) {
    const chiave = `${Number(x.v)}-${x.c}`;
    if (!toccate.has(chiave)) toccate.set(chiave, { v: Number(x.v), c: x.c, tempi: new Set() });
    if (x.t) toccate.get(chiave).tempi.add(Number(x.t));
  }
  const cambi = [];
  for (const { v, c, tempi } of toccate.values()) {
    const percorso = `primati/${v}-${c}-${sx}`;
    if (!primatiCache.has(percorso)) primatiCache.set(percorso, (await db.leggi(percorso))?.atleti ?? {});
    const tabella = primatiCache.get(percorso);
    const ora = leggiPrimato(tabella[k]);
    if (!ora || (!tempi.has(ora.p) && !tempi.has(ora.s))) continue;
    const suoi = storia.filter((x) => x.c === c && x.v === v);
    const minimo = (xs) => (xs.length ? Math.min(...xs.map((x) => x.t)) : null);
    const pStoria = minimo(suoi);
    const sStoria = minimo(suoi.filter((x) => stagione(x.d) === st));
    const p = tempi.has(ora.p) ? pStoria : Math.min(ora.p ?? Infinity, pStoria ?? Infinity);
    const sb = tempi.has(ora.s) || ora.st !== st ? sStoria : Math.min(ora.s ?? Infinity, sStoria ?? Infinity);
    const prima = tabella[k];
    if (Number.isFinite(p) && p > 0) tabella[k] = [p, Number.isFinite(sb) ? sb : '', Number.isFinite(sb) ? st : ''].join('|');
    else delete tabella[k];
    primatiToccati.add(percorso);
    uscita.primati++;
    cambi.push({ percorso, prima, dopo: tabella[k] ?? null });
  }
  uscita.dettaglio.push({
    h: impronta(k), via: via.map((x) => ({ g: x.g, i: x.i, c: x.c, v: x.v, t: x.t, d: x.d, b: x.b ?? null })), cambi,
  });
}
if (SCRIVI) {
  for (const p of primatiToccati) {
    const ora = (await db.leggi(p)) ?? {};
    // (si riapplicano solo le chiavi cambiate, sopra la versione appena riletta)
    const atleti = { ...(ora.atleti ?? {}) };
    for (const d of uscita.dettaglio) for (const c of d.cambi) if (c.percorso === p) {
      const k = [...chiavi].find((x) => impronta(x) === d.h);
      if (k) { if (c.dopo) atleti[k] = c.dopo; else delete atleti[k]; }
    }
    await db.scrivi(p, { ...ora, atleti, aggiornato: comeData(adesso) });
  }
}

// 4. "Rileggi la gara" per le gare toccate (non le nazionali).
uscita.perGara = Object.fromEntries(perGara);
for (const id of perGara.keys()) {
  if (gare.get(id)?.tipo === 'naz') continue;
  const percorso = `lavori/ripara-${id}`.slice(0, 400);
  if (SCRIVI && !(await db.leggi(percorso))) {
    await db.scrivi(percorso, { tipo: 'gara', gara: id, stato: 'da-fare', creato: comeData(adesso) });
  }
  uscita.lavori++;
}

// 5. Verifica sulle due atlete segnalate (200 SL).
for (const k of [...chiavi].filter((x) => IMPRONTE.includes(impronta(x)))) {
  const doc = SCRIVI ? await db.leggi(`atleti/${k}`) : schede.get(`atleti/${k}`);
  const primati = {};
  for (const v of [25, 50]) primati[v] = (await db.leggi(`primati/${v}-200SL-F`))?.atleti?.[k] ?? null;
  uscita.verifiche.push({
    h: impronta(k),
    scheda200: (doc?.r ?? []).filter((x) => x.c === '200SL').map((x) => ({ g: x.g, i: x.i, t: x.t, d: x.d, b: x.b ?? null, v: x.v })),
    primati,
  });
}

writeFileSync(`${cartella}/ripara-schede.json`, JSON.stringify(uscita, null, 1));
console.log(`Scrive: ${SCRIVI ? 'sì' : 'no'}; gare: ${uscita.gare} (saltate ${saltate}); atleti: ${uscita.atleti}; schede da sistemare: ${uscita.schede}; risultati tolti: ${uscita.tolti}; primati ricalcolati: ${uscita.primati}; gare da rileggere: ${uscita.lavori}; date 1970: ${date1970}.`);
