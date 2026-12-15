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
import { giornoQuota } from '../controller/src/tempi.js';

// MODO (spostata da Christian il 13/12 alle 7:51):
//  - elenco  (domenica 9:10): solo lettura; scrive public/dati/avviso-schede.json con le impronte delle schede
//            da sistemare, per l'avviso nella scheda (nessuna scrittura su Firestore);
//  - ripara  (lunedì 1:05): la ripulitura vera, se nel giorno di Firestore c'è spazio, altrimenti si rimanda;
//  - rilette (lunedì 3:05): secondo giro, solo le gare già rilette (badge), se c'è spazio;
//  - riserva (lunedì 9:05, giorno di Firestore nuovo): fa quello che di notte non si è potuto fare.
//  - prova: conta soltanto.
//  - rilette2 (a mano, 15/12): rifà il giro dei badge delle gare rilette (il 14/12 era partito prima che il
//            controllore finisse di rileggere 3 sedi) e conta, solo in lettura, i doppioni rimasti nelle gare in
//            diretta più vecchie, che la ripulitura non toccava. Legge tutte le schede una volta sola.
let MODO = process.env.MODO || 'prova';
const IMPRONTE = ['14a98f8baf6e87d9a2de', '3f81b02ca16a44790511'];
const cartella = process.argv[2] ?? 'esiti';
mkdirSync(cartella, { recursive: true });
const account0 = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const db0 = creaFirestore(creaClientGoogle(creaGestoreToken(account0)), account0.project_id);
const segno = (await db0.leggi('meta/ripara-schede')) ?? {};
// lavoro (a mano, 14/12): "Rileggi la gara" per una gara senza risultati tolti ma con PB e SB calcolati sui
// primati di prima della ripulitura (la Brema del 13/12); poi "rilette" allinea i badge anche lì.
if (MODO === 'lavoro') {
  const live = (await db0.leggi('meta/live')) ?? {};
  let n = 0;
  for (const id of String(process.env.GARE ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const g = live.gare?.[id];
    if (!g || (g.al ?? '') >= new Date().toISOString().slice(0, 10)) continue;
    const pl = `lavori/ripara-${id}`.slice(0, 400);
    if (await db0.leggi(pl)) continue;
    await db0.scrivi(pl, { tipo: 'gara', gara: id, stato: 'da-fare', creato: comeData(new Date().toISOString()) });
    n++;
  }
  console.log(`Gare da rileggere aggiunte: ${n}.`);
  process.exit(0);
}
if (MODO === 'riserva') MODO = !segno.primo ? 'ripara' : !segno.secondo ? 'rilette' : 'niente';
if ((MODO === 'ripara' && segno.primo) || (MODO === 'rilette' && segno.secondo) || (MODO === 'rilette2' && segno.terzo)) MODO = 'niente';
if ((MODO === 'rilette' || MODO === 'rilette2') && !segno.primo) MODO = 'niente';
if (MODO === 'niente') {
  console.log('Niente da fare (già fatta, o primo giro non ancora fatto).');
  process.exit(0);
}
// Spazio nel giorno di Firestore (scritture del controllore e delle graduatorie; 20.000 al giorno).
if (MODO === 'ripara' || MODO === 'rilette' || MODO === 'rilette2') {
  const giorno = giornoQuota(new Date().toISOString());
  const [b, bg] = [...(await db0.leggiTanti(['meta/budget', 'meta/budget-grad'])).values()].map((x) => x ?? {});
  const scritte = (b.giorno === giorno ? b.scritture ?? 0 : 0) + (bg.giorno === giorno ? bg.scritture ?? 0 : 0);
  const lette = b.giorno === giorno ? b.letture ?? 0 : 0;
  const servono = MODO === 'ripara' ? 5_000 : 1_500;
  console.log(`Giorno di Firestore ${giorno}: ${scritte} scritture e ${lette} letture del controllore finora.`);
  if (scritte + servono > 18_000 || lette > 30_000) {
    console.log(`Rimandata: non c'è abbastanza spazio oggi (servono circa ${servono} scritture). Riprova alle 9:05.`);
    process.exit(0);
  }
}
const SCRIVI = MODO === 'ripara' || MODO === 'rilette' || MODO === 'rilette2';
// Secondo giro: solo le gare già rilette dopo il primo giro, per allineare i badge. Legge poco.
const SOLO_RILETTE = MODO === 'rilette' || MODO === 'rilette2';
const TUTTE = MODO === 'rilette2';
const ELENCO = MODO === 'elenco';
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
const attivi = new Set(); // (solo per l'esito) atleti in gare di ieri
let saltate = 0;
const rilette = new Set();
if (SOLO_RILETTE) {
  const lavori = await db.leggiTanti(Object.keys(live.gare ?? {}).map((id) => `lavori/ripara-${id}`.slice(0, 400)));
  for (const [percorso, l] of lavori) if (l?.stato === 'fatto') rilette.add(percorso.slice('lavori/ripara-'.length));
}
for (const [id, g] of Object.entries(live.gare ?? {})) {
  // Le gare di oggi le tiene in ordine il controllore mentre le legge: qui non si toccano.
  if ((g.al ?? '') >= oggi) {
    saltate++;
    continue;
  }
  if (SOLO_RILETTE && !rilette.has(id)) { saltate++; continue; }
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
  const perKC = new Map(); // "k|c" -> righe di adesso dell'atleta in quella gara
  for (const doc of docs) {
    for (const ev of doc.eventi ?? []) {
      for (const b of ev.b ?? []) {
        for (const r of b.r ?? []) {
          if (!r.k) continue;
          chiavi.add(r.k);
          if (g.al >= ieri) attivi.add(r.k);
          const chiave = `${r.k}|${ev.c}`;
          if (!perKC.has(chiave)) perKC.set(chiave, []);
          perKC.get(chiave).push({
            v: valore(r), t: r.t, x: r.x, b: r.b, dp: r.dp, pt: r.pt, sp: r.sp,
          });
        }
      }
    }
  }
  gare.set(id, { perKC, ids, vasca: Number(g.vasca), tipo: g.tipo ?? '' });
}

// 2. Cosa cambia in una scheda (pura: si rifà sulla scheda riletta prima di scrivere).
//    Per ogni gara e gara nuotata (100 SL…), i risultati della scheda si abbinano alle righe di adesso per tempo:
//    abbinati = restano (con badge come nella pagina della gara e id di adesso); un tempo che nella gara non c'è
//    più prende il posto di una riga di adesso rimasta senza risultato (tempo corretto), altrimenti si toglie.
const CAMPI = ['t', 'x', 'b', 'dp', 'pt', 'sp'];
function sistema(k, r) {
  const perGC = new Map(); // "g|c" -> [indici]
  r.forEach((x, n) => {
    const g = x?.g && gare.get(x.g);
    if (!g || !String(x.i ?? '').startsWith(`${x.g}|`)) return;
    const chiave = `${x.g}|${x.c}`;
    if (!perGC.has(chiave)) perGC.set(chiave, []);
    perGC.get(chiave).push(n);
  });
  const togli = new Map(); // n -> tipo
  const nuovo = new Map(); // n -> voce cambiata
  const conta = {
    rinominati: 0, aggiornati: 0, badge: 0, date: 0,
  };
  const sostituiti = []; // tempi sbagliati sostituiti da quello di adesso (contano come tolti per i personali)
  const presiPerGara = new Map();
  for (const [chiave, indici] of perGC) {
    const gid = chiave.slice(0, chiave.lastIndexOf('|'));
    const c = chiave.slice(chiave.lastIndexOf('|') + 1);
    const g = gare.get(gid);
    if (!presiPerGara.has(gid)) presiPerGara.set(gid, new Set());
    const presi = presiPerGara.get(gid);
    const righe = g.perKC.get(`${k}|${c}`) ?? [];
    const libere = righe.map((_, j) => j);
    const idDi = (n) => String(r[n].i).slice(gid.length + 1);
    const esatto = (n) => g.ids.get(idDi(n))?.v === valore(r[n]);
    const ordine = [...indici].sort((a, b) => (esatto(b) - esatto(a)) || ((r[b].b ? 1 : 0) - (r[a].b ? 1 : 0)) || a - b);
    const abbina = (n, riga, aggiornaTempo) => {
      const x = r[n];
      const dopo = { ...x };
      // Id di adesso: il suo se è già giusto, altrimenti quello dell'atleta con lo stesso tempo (unico).
      let id = idDi(n);
      if (!(g.ids.get(id)?.v === riga.v && !presi.has(id))) {
        const suoi = [...g.ids].filter(([rid, y]) => !presi.has(rid) && y.v === riga.v && y.k === k).map(([rid]) => rid);
        const senza = suoi.length ? [] : [...g.ids].filter(([rid, y]) => !presi.has(rid) && y.v === riga.v && !y.k).map(([rid]) => rid);
        const scelto = suoi[0] ?? (senza.length === 1 ? senza[0] : null);
        if (scelto) id = scelto;
      }
      presi.add(id);
      if (id !== idDi(n)) { dopo.i = `${gid}|${id}`; conta.rinominati++; }
      const campi = aggiornaTempo ? CAMPI : ['b', 'dp'];
      let cambiato = dopo.i !== x.i;
      for (const f of campi) {
        const v = riga[f];
        if (JSON.stringify(v ?? null) === JSON.stringify(x[f] ?? null)) continue;
        if (v === undefined || v === null || v === '') delete dopo[f]; else dopo[f] = v;
        cambiato = true;
        if (!aggiornaTempo) conta.badge++;
      }
      if (aggiornaTempo) { conta.aggiornati++; sostituiti.push({ ...x, tipo: 'aggiornato' }); }
      if (cambiato) nuovo.set(n, dopo);
    };
    const avanzi = [];
    for (const n of ordine) {
      const v = valore(r[n]);
      const pos = libere.findIndex((j) => righe[j].v === v);
      if (pos >= 0) abbina(n, righe[libere.splice(pos, 1)[0]], false);
      else avanzi.push(n);
    }
    for (const n of avanzi) {
      const v = valore(r[n]);
      if (righe.some((y) => y.v === v)) { togli.set(n, 'doppione'); continue; }
      if (libere.length) { abbina(n, righe[libere.shift()], true); continue; }
      togli.set(n, righe.length ? 'corretto' : 'sparito');
    }
  }
  // Date sbagliate (1° gennaio 1970, da una lettura di luglio): la data della gara.
  r.forEach((x, n) => {
    const base = nuovo.get(n) ?? x;
    const dal = x?.g && live.gare?.[x.g]?.dal;
    if (!togli.has(n) && dal && base.d && base.d < '2000') { nuovo.set(n, { ...base, d: dal }); conta.date++; }
  });
  const via = [];
  const resto = [];
  r.forEach((x, n) => {
    if (togli.has(n)) via.push({ ...x, tipo: togli.get(n) });
    else resto.push(nuovo.get(n) ?? x);
  });
  return {
    via, resto, sostituiti, ...conta, cambia: via.length > 0 || nuovo.size > 0,
  };
}

// rilette2: tutte le schede in una volta (servono per contare i doppioni vecchi), da cui si prendono anche
// quelle degli atleti delle gare rilette.
const tutte = TUTTE ? await db.elenca('atleti') : [];
const schede = TUTTE
  ? new Map(tutte.filter((d) => chiavi.has(d.id)).map(({ id, ...d }) => [`atleti/${id}`, d]))
  : await db.leggiTanti([...chiavi].map((k) => `atleti/${k}`));
let letture = 0; // (solo per l'esito: schede lette)
letture += TUTTE ? tutte.length : schede.size;
// Doppioni rimasti nelle gare in diretta (soprattutto le più vecchie, non più nell'elenco): stessa gara, gara nuotata,
// tempo e data, id diversi. Solo conti.
const vecchiDoppioni = { schede: 0, doppioni: 0, gare: {}, mesi: {}, conBadge: 0, nellElenco: 0 };
for (const d of tutte) {
  const gruppi = new Map();
  for (const x of d.r ?? []) {
    if (!x?.g || !String(x.g).startsWith('l') || !String(x.i ?? '').startsWith(`${x.g}|`)) continue;
    const chiave = [x.g, x.c, x.v, valore(x), x.d].join('|');
    if (!gruppi.has(chiave)) gruppi.set(chiave, []);
    gruppi.get(chiave).push(x);
  }
  let suoi = 0;
  for (const xs of gruppi.values()) {
    if (new Set(xs.map((x) => x.i)).size < 2) continue;
    const extra = xs.length - 1;
    suoi += extra;
    const g = xs[0].g;
    vecchiDoppioni.gare[g] = (vecchiDoppioni.gare[g] ?? 0) + extra;
    const mese = String(xs[0].d ?? '').slice(0, 7) || '?';
    vecchiDoppioni.mesi[mese] = (vecchiDoppioni.mesi[mese] ?? 0) + extra;
    if (xs.some((x) => x.b)) vecchiDoppioni.conBadge++;
    if (live.gare?.[g]) vecchiDoppioni.nellElenco += extra;
  }
  if (suoi) { vecchiDoppioni.schede++; vecchiDoppioni.doppioni += suoi; }
}
const uscita = {
  modo: MODO, scrivi: SCRIVI, soloRilette: SOLO_RILETTE, rilette: rilette.size, gare: gare.size, saltate, atleti: chiavi.size, attivi: attivi.size, schede: 0, tolti: 0, rinominati: 0, aggiornati: 0, badge: 0, dateSistemate: 0, primati: 0, lavori: 0,
  date1970: {}, perGara: {}, tipi: {}, tipiPerGara: {}, dettaglio: [], verifiche: [], vecchiDoppioni,
};
for (const [, doc] of schede) {
  for (const x of doc?.r ?? []) if (x.d && x.d < '2000') uscita.date1970[x.g ?? '?'] = (uscita.date1970[x.g ?? '?'] ?? 0) + 1;
}

// 3. Schede sistemate e personali ricalcolati (solo quelli che venivano da un tempo tolto).
const primatiCache = new Map();
const avviso = { c: [], d: [] };
// Impronta come nell'app (public/js/impronta.js): prime 16 cifre esadecimali dello SHA-256 della chiave.
const improntaApp = (k) => createHash('sha256').update(String(k)).digest('hex').slice(0, 16);
const cambiPrimati = new Map(); // percorso -> Map(k -> nuovo valore | null)
const toccateGare = new Map();
for (const [percorso, letta] of schede) {
  const k = percorso.slice(7);
  if (!letta?.r?.length) continue;
  if (!sistema(k, letta.r).cambia) continue;
  // (riletta subito prima di scriverla: un risultato di oggi può arrivare in qualsiasi momento)
  const doc = SCRIVI ? await db.leggi(percorso) : letta;
  if (SCRIVI) letture++;
  if (!doc?.r) continue;
  const esito = sistema(k, doc.r);
  if (!esito.cambia) continue;
  const { via, resto, sostituiti } = esito;
  const vecchi = [...via, ...sostituiti];
  // Per l'avviso nella scheda: "c" = c'è un tempo sbagliato; "d" = doppioni, etichette o date (solo id: niente).
  const sbagliato = sostituiti.length || via.some((x) => x.tipo !== 'doppione');
  const altro = via.length || esito.badge || esito.date;
  if (sbagliato) avviso.c.push(improntaApp(k)); else if (altro) avviso.d.push(improntaApp(k));
  uscita.schede++;
  uscita.tolti += via.length;
  uscita.rinominati += esito.rinominati;
  uscita.aggiornati += esito.aggiornati;
  uscita.badge += esito.badge;
  uscita.dateSistemate += esito.date;
  for (const x of vecchi) {
    uscita.perGara[x.g] = (uscita.perGara[x.g] ?? 0) + 1;
    uscita.tipi[x.tipo] = (uscita.tipi[x.tipo] ?? 0) + 1;
    uscita.tipiPerGara[`${x.g}|${x.tipo}`] = (uscita.tipiPerGara[`${x.g}|${x.tipo}`] ?? 0) + 1;
    if (x.tipo !== 'doppione') toccateGare.set(x.g, true);
  }
  if (SCRIVI) await db.aggiorna(percorso, { r: resto, agg: comeData(adesso) });
  // (il campo "tipo" serve solo all'esito: nelle schede non entra)

  const cambi = [];
  if (vecchi.length && !ELENCO) {
    const it = leggiAtletaItalia(await rtdb.leggi(`a/${k}`).catch(() => null));
    const valido = (x) => x && x.c && Number(x.t) > 0 && x.d && x.tp !== 'p';
    const storia = [
      ...(it?.r ?? []).filter(valido).map((x) => ({ c: x.c, v: Number(x.v), t: Number(x.t), d: x.d })),
      ...resto.filter(valido).map((x) => ({ c: x.c, v: Number(x.v), t: Number(x.t), d: x.d })),
    ];
    const sx = doc.sx === 'F' ? 'F' : 'M';
    const toccate = new Map();
    for (const x of vecchi) {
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
      via: vecchi.map((x) => ({ g: x.g, i: x.i, c: x.c, v: x.v, t: x.t, x: x.x, d: x.d, b: x.b ?? null, tipo: x.tipo })),
      // risultati della stessa gara rimasti, per controllo
      resto: resto.filter((x) => vecchi.some((y) => y.g === x.g && y.c === x.c)).map((x) => ({ g: x.g, c: x.c, t: x.t, b: x.b ?? null, d: x.d })),
      aggiornati: esito.aggiornati,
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
if (ELENCO) {
  // Solo impronte, mai nomi. L'avviso sparisce da solo dopo "fino" (lunedì 14/12 all'1:30).
  mkdirSync('public/dati', { recursive: true });
  writeFileSync('public/dati/avviso-schede.json', JSON.stringify({ fino: '2026-12-14T00:30:00Z', c: avviso.c.sort(), d: avviso.d.sort() }));
  console.log(`Avviso: ${avviso.c.length} schede con un tempo sbagliato, ${avviso.d.length} con doppioni, etichette o date.`);
}
if (SCRIVI) await db.scrivi('meta/ripara-schede', { ...segno, [MODO === 'ripara' ? 'primo' : MODO === 'rilette2' ? 'terzo' : 'secondo']: comeData(adesso) });
const date1970 = Object.values(uscita.date1970).reduce((a, b) => a + b, 0);
console.log(`Tolti per tipo: ${JSON.stringify(uscita.tipi)}.`);
console.log(`Schede lette: ${letture}; atleti in gare di ieri: ${attivi.size}${SOLO_RILETTE ? `; gare rilette: ${rilette.size}` : ''}.`);
console.log(`Modo: ${MODO}. Scrive: ${SCRIVI ? 'sì' : 'no'}; gare: ${uscita.gare} (saltate ${saltate}); atleti: ${uscita.atleti}; schede da sistemare: ${uscita.schede}; risultati tolti: ${uscita.tolti}; id aggiornati: ${uscita.rinominati}; tempi corretti nella scheda: ${uscita.aggiornati}; badge allineati: ${uscita.badge}; date sistemate: ${uscita.dateSistemate}; primati cambiati: ${uscita.primati}; gare da rileggere: ${uscita.lavori}; date prima del 2000: ${date1970}.`);
if (TUTTE) console.log(`Doppioni nelle gare in diretta più vecchie (solo contati): ${vecchiDoppioni.doppioni} in ${vecchiDoppioni.schede} schede, ${Object.keys(vecchiDoppioni.gare).length} gare (${vecchiDoppioni.nellElenco} in gare ancora nell'elenco); per mese ${JSON.stringify(vecchiDoppioni.mesi)}.`);
console.log(`Firestore in questa corsa: ${db0.conta.letture + db.conta.letture} letture, ${db0.conta.scritture + db.conta.scritture} scritture.`);
