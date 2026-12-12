// Una volta sola: rimette in ordine i risultati delle gare in diretta nelle schede degli atleti.
// La fonte a volte ripubblica le righe con un id nuovo (stesso tempo) e a volte corregge un tempo sbagliato
// (riga nuova o tempo cambiato): nelle schede erano rimasti doppioni e tempi sbagliati, anche come PB.
// Per ogni gara e atleta, i risultati giusti sono quelli che ci sono adesso nei documenti della gara:
//  - un risultato con un tempo che nella gara non c'è più si toglie (tempo sbagliato poi corretto);
//  - i doppioni dello stesso tempo si tolgono (se ne tengono tanti quante sono le righe nella gara);
//  - un risultato giusto con un id vecchio prende l'id di adesso.
// Poi si ricalcolano i personali che venivano proprio da un tempo tolto e si chiede "Rileggi la gara".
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
const oggi = adesso.slice(0, 10);
const ieri = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const st = stagione(oggi);
const valore = (x) => `${x.t ?? x.x ?? ''}`;

// 1. Per ogni gara in diretta: righe di adesso (documenti della gara) e id di adesso (stato delle sedi).
const live = (await db.leggi('meta/live')) ?? {};
const gare = new Map(); // id -> { righe: Map("k|c|valore" -> n), ids: Map(id -> { v, k }), vasca, tipo }
const chiavi = new Set();
const attivi = new Set(); // atleti in gare di oggi o ieri (la scheda si rilegge subito prima di scriverla)
let saltate = 0;
for (const [id, g] of Object.entries(live.gare ?? {})) {
  const sedi = g.sedi ?? [];
  const stati = sedi.length ? await db.leggiTanti(sedi.map((sd) => `stato-live/${sd}`)) : new Map();
  const docs = await db.elenca(`gare/${id}/categorie`).catch(() => null);
  // Una sede mai letta, senza righe o una gara senza documenti: la gara non si tocca.
  if (!sedi.length || !docs?.length || [...stati.values()].some((d) => !d?.righe || !Object.keys(d.righe).length)) { saltate++; continue; }
  const ids = new Map();
  for (const d of stati.values()) {
    for (const [rid, testo] of Object.entries(d.righe)) {
      const [v, , , k] = String(testo).split('|');
      ids.set(rid, { v, k: k || '' });
    }
  }
  const righe = new Map();
  for (const doc of docs) {
    for (const ev of doc.eventi ?? []) {
      for (const b of ev.b ?? []) {
        for (const r of b.r ?? []) {
          if (!r.k) continue;
          chiavi.add(r.k);
          if (g.al >= ieri) attivi.add(r.k);
          const chiave = `${r.k}|${ev.c}|${valore(r)}`;
          righe.set(chiave, (righe.get(chiave) ?? 0) + 1);
          righe.set(`${r.k}|${ev.c}`, (righe.get(`${r.k}|${ev.c}`) ?? 0) + 1);
        }
      }
    }
  }
  gare.set(id, { righe, ids, vasca: Number(g.vasca), tipo: g.tipo ?? '' });
}

// 2. Cosa cambia in una scheda (pura: si rifà sulla scheda riletta prima di scrivere).
function sistema(k, r) {
  const via = [];
  const rinominati = [];
  const perGruppo = new Map(); // "g|c|valore" -> [indici]
  r.forEach((x, n) => {
    const g = x?.g && gare.get(x.g);
    if (!g || !String(x.i ?? '').startsWith(`${x.g}|`)) return;
    const chiave = `${x.g}|${x.c}|${valore(x)}`;
    if (!perGruppo.has(chiave)) perGruppo.set(chiave, []);
    perGruppo.get(chiave).push(n);
  });
  const togli = new Set();
  const tipi = new Map();
  const nuovoId = new Map();
  const presi = new Set(); // id di adesso già usati in questa scheda
  for (const [chiave, indici] of perGruppo) {
    const [gid, c, v] = [chiave.slice(0, chiave.indexOf('|')), ...chiave.slice(chiave.indexOf('|') + 1).split('|')];
    const g = gare.get(gid);
    const quante = g.righe.get(`${k}|${c}|${v}`) ?? 0;
    const idDi = (n) => String(r[n].i).slice(gid.length + 1);
    const esatto = (n) => g.ids.get(idDi(n))?.v === v;
    // Prima quelli con l'id di adesso, poi quelli con il badge, poi in ordine.
    const ordine = [...indici].sort((a, b) => (esatto(b) - esatto(a)) || ((r[b].b ? 1 : 0) - (r[a].b ? 1 : 0)) || a - b);
    ordine.forEach((n, pos) => {
      if (pos >= quante) {
        togli.add(n);
        // (per l'esito: doppione, tempo corretto dalla fonte, o atleta che in quella gara non c'è più)
        tipi.set(n, quante ? 'doppione' : (g.righe.get(`${k}|${c}`) ? 'corretto' : 'sparito'));
        return;
      }
      if (esatto(n) && !presi.has(idDi(n))) { presi.add(idDi(n)); return; }
      // Id vecchio: si cerca l'id di adesso di questo atleta con lo stesso valore (unico).
      const candidati = [...g.ids].filter(([rid, x]) => !presi.has(rid) && x.v === v && x.k === k).map(([rid]) => rid);
      const senzaChiave = candidati.length ? [] : [...g.ids].filter(([rid, x]) => !presi.has(rid) && x.v === v && !x.k).map(([rid]) => rid);
      const scelto = candidati[0] ?? (senzaChiave.length === 1 ? senzaChiave[0] : null);
      if (scelto) {
        presi.add(scelto);
        if (scelto !== idDi(n)) nuovoId.set(n, `${gid}|${scelto}`);
      }
    });
  }
  const resto = [];
  r.forEach((x, n) => {
    if (togli.has(n)) { via.push({ ...x, tipo: tipi.get(n) }); return; }
    if (nuovoId.has(n)) { rinominati.push({ da: x.i, a: nuovoId.get(n) }); resto.push({ ...x, i: nuovoId.get(n) }); return; }
    resto.push(x);
  });
  return { via, rinominati, resto };
}

const schede = await db.leggiTanti([...chiavi].map((k) => `atleti/${k}`));
const uscita = {
  scrivi: SCRIVI, gare: gare.size, saltate, atleti: chiavi.size, attivi: attivi.size, schede: 0, tolti: 0, rinominati: 0, primati: 0, lavori: 0,
  date1970: {}, perGara: {}, tipi: {}, tipiPerGara: {}, dettaglio: [], verifiche: [],
};
for (const [, doc] of schede) {
  for (const x of doc?.r ?? []) if (x.d && x.d < '2000') uscita.date1970[x.g ?? '?'] = (uscita.date1970[x.g ?? '?'] ?? 0) + 1;
}

// 3. Schede sistemate e personali ricalcolati (solo quelli che venivano da un tempo tolto).
const primatiCache = new Map();
const cambiPrimati = new Map(); // percorso -> Map(k -> nuovo valore | null)
const toccateGare = new Map();
for (const [percorso, letta] of schede) {
  const k = percorso.slice(7);
  if (!letta?.r?.length) continue;
  if (!sistema(k, letta.r).via.length && !sistema(k, letta.r).rinominati.length) continue;
  const doc = SCRIVI && attivi.has(k) ? await db.leggi(percorso) : letta;
  if (!doc?.r) continue;
  const { via, rinominati, resto } = sistema(k, doc.r);
  if (!via.length && !rinominati.length) continue;
  uscita.schede++;
  uscita.tolti += via.length;
  uscita.rinominati += rinominati.length;
  for (const x of via) {
    uscita.perGara[x.g] = (uscita.perGara[x.g] ?? 0) + 1;
    uscita.tipi[x.tipo] = (uscita.tipi[x.tipo] ?? 0) + 1;
    uscita.tipiPerGara[`${x.g}|${x.tipo}`] = (uscita.tipiPerGara[`${x.g}|${x.tipo}`] ?? 0) + 1;
    toccateGare.set(x.g, true);
  }
  if (SCRIVI) await db.aggiorna(percorso, { r: resto, agg: comeData(adesso) });
  // (il campo "tipo" serve solo all'esito: nelle schede non entra)

  const cambi = [];
  if (via.length) {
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
    for (const { v, c, tempi } of toccate.values()) {
      const pp = `primati/${v}-${c}-${sx}`;
      if (!primatiCache.has(pp)) primatiCache.set(pp, (await db.leggi(pp))?.atleti ?? {});
      const ora = leggiPrimato(primatiCache.get(pp)[k]);
      if (!ora || (!tempi.has(ora.p) && !tempi.has(ora.s))) continue;
      const suoi = storia.filter((x) => x.c === c && x.v === v);
      const minimo = (xs) => (xs.length ? Math.min(...xs.map((x) => x.t)) : null);
      const pStoria = minimo(suoi);
      const sStoria = minimo(suoi.filter((x) => stagione(x.d) === st));
      const p = tempi.has(ora.p) ? pStoria : Math.min(ora.p ?? Infinity, pStoria ?? Infinity);
      const sb = tempi.has(ora.s) || ora.st !== st ? sStoria : Math.min(ora.s ?? Infinity, sStoria ?? Infinity);
      const dopo = Number.isFinite(p) && p > 0 ? [p, Number.isFinite(sb) ? sb : '', Number.isFinite(sb) ? st : ''].join('|') : null;
      const prima = primatiCache.get(pp)[k];
      if (dopo === prima) continue;
      if (!cambiPrimati.has(pp)) cambiPrimati.set(pp, new Map());
      cambiPrimati.get(pp).set(k, dopo);
      uscita.primati++;
      cambi.push({ pp, prima, dopo });
    }
  }
  if (uscita.dettaglio.length < 400 || IMPRONTE.includes(impronta(k))) {
    uscita.dettaglio.push({
      h: impronta(k),
      via: via.map((x) => ({ g: x.g, i: x.i, c: x.c, v: x.v, t: x.t, x: x.x, d: x.d, b: x.b ?? null, tipo: x.tipo })),
      // risultati della stessa gara rimasti, per controllo
      resto: resto.filter((x) => via.some((y) => y.g === x.g && y.c === x.c)).map((x) => ({ g: x.g, c: x.c, t: x.t, b: x.b ?? null, d: x.d })),
      rinominati: rinominati.length,
      cambi,
    });
  }
}
if (SCRIVI) {
  for (const [pp, cambi] of cambiPrimati) {
    const ora = (await db.leggi(pp)) ?? {};
    const atleti = { ...(ora.atleti ?? {}) };
    for (const [k, dopo] of cambi) { if (dopo) atleti[k] = dopo; else delete atleti[k]; }
    await db.scrivi(pp, { ...ora, atleti, aggiornato: comeData(adesso) });
  }
}

// 4. "Rileggi la gara" per le gare con risultati tolti (non le nazionali): PB e SB delle righe ricalcolati.
for (const id of toccateGare.keys()) {
  if (gare.get(id)?.tipo === 'naz') continue;
  const pl = `lavori/ripara-${id}`.slice(0, 400);
  if (SCRIVI && !(await db.leggi(pl))) await db.scrivi(pl, { tipo: 'gara', gara: id, stato: 'da-fare', creato: comeData(adesso) });
  uscita.lavori++;
}

// 5. Verifica sulle due atlete segnalate (200 SL).
for (const k of [...chiavi].filter((x) => IMPRONTE.includes(impronta(x)))) {
  const doc = SCRIVI ? await db.leggi(`atleti/${k}`) : schede.get(`atleti/${k}`);
  const r = SCRIVI ? doc?.r ?? [] : sistema(k, doc?.r ?? []).resto;
  const primati = {};
  for (const v of [25, 50]) primati[v] = cambiPrimati.get(`primati/${v}-200SL-F`)?.get(k) ?? (await db.leggi(`primati/${v}-200SL-F`))?.atleti?.[k] ?? null;
  uscita.verifiche.push({
    h: impronta(k),
    scheda200: r.filter((x) => x.c === '200SL').map((x) => ({ g: x.g, i: x.i, t: x.t, d: x.d, b: x.b ?? null, v: x.v })),
    primati,
  });
}

writeFileSync(`${cartella}/ripara-schede.json`, JSON.stringify(uscita, null, 1));
const date1970 = Object.values(uscita.date1970).reduce((a, b) => a + b, 0);
console.log(`Tolti per tipo: ${JSON.stringify(uscita.tipi)}.`);
console.log(`Scrive: ${SCRIVI ? 'sì' : 'no'}; gare: ${uscita.gare} (saltate ${saltate}); atleti: ${uscita.atleti}; schede da sistemare: ${uscita.schede}; risultati tolti: ${uscita.tolti}; id aggiornati: ${uscita.rinominati}; primati cambiati: ${uscita.primati}; gare da rileggere: ${uscita.lavori}; date prima del 2000: ${date1970}.`);
