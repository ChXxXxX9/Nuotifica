// Pesi e tempi delle letture che fa l'app (Realtime Database e Firestore), con e senza compressione.
// Solo numeri ed etichette generiche: niente chiavi, nomi o contenuti.
import https from 'node:https';
import zlib from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { trovaUrlRtdb } from '../controller/src/rtdb.js';

const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const token = creaGestoreToken(account);
const chiama = creaClientGoogle(token);
const rtdb = await trovaUrlRtdb(chiama, account.project_id);
const FS = `https://firestore.googleapis.com/v1/projects/${account.project_id}/databases/(default)/documents`;

function prendi(url, gzip) {
  return new Promise(async (ok, ko) => {
    const t0 = performance.now();
    const req = https.get(url, { headers: { authorization: `Bearer ${await token()}`, 'accept-encoding': gzip ? 'gzip, deflate, br' : 'identity' } }, (r) => {
      const pezzi = [];
      let primo = null;
      r.on('data', (d) => { if (primo === null) primo = performance.now() - t0; pezzi.push(d); });
      r.on('end', () => {
        const corpo = Buffer.concat(pezzi);
        const enc = r.headers['content-encoding'] ?? '';
        let vero = corpo;
        try {
          if (enc === 'gzip') vero = zlib.gunzipSync(corpo);
          else if (enc === 'br') vero = zlib.brotliDecompressSync(corpo);
          else if (enc === 'deflate') vero = zlib.inflateSync(corpo);
        } catch { /* */ }
        ok({ stato: r.statusCode, ms: Math.round(performance.now() - t0), primoByte: Math.round(primo ?? 0), byte: corpo.length, vero: vero.length, enc, testo: vero.toString('utf8') });
      });
    });
    req.on('error', ko);
  });
}

const esiti = [];
async function prova(etichetta, url) {
  const a = await prendi(url, true);
  const b = await prendi(url, true);
  const c = await prendi(url, false);
  esiti.push({ etichetta, stato: a.stato, msPrima: a.ms, msSeconda: b.ms, primoByte: b.primoByte, byteCompressi: b.byte, byteVeri: b.vero, compressione: b.enc || 'nessuna', msSenzaCompressione: c.ms, byteSenza: c.byte });
  console.log(`${etichetta}: ${b.stato} ${b.ms} ms, ${b.byte} B (${b.enc || 'non compresso'}) su ${b.vero} B veri`);
  return a.testo;
}

// Realtime Database
if (process.env.SOLO_AVVIO) process.exit(0);
await prova('rtdb ic/v', `${rtdb}/ic/v.json`);
await prova('rtdb ic/rif', `${rtdb}/ic/rif.json`);
await prova('rtdb annata 2026', `${rtdb}/ann/s2026.json`);
await prova('rtdb annata 2025', `${rtdb}/ann/s2025.json`);
const sqx = Object.keys(JSON.parse(await prova('rtdb sqx (solo chiavi)', `${rtdb}/sqx.json?shallow=true`)));
let atleti = [];
for (const [i, id] of [sqx[10], sqx[500], sqx[1500]].entries()) {
  await prova(`rtdb staffette squadra ${i + 1}`, `${rtdb}/sqr/${encodeURIComponent(id)}.json`);
  await prova(`rtdb stagione 2026 squadra ${i + 1}`, `${rtdb}/sqs/${encodeURIComponent(id)}/s2026.json`);
  const t = await prova(`rtdb riassunto squadra ${i + 1}`, `${rtdb}/sqx/${encodeURIComponent(id)}.json`);
  try { atleti.push(...String(JSON.parse(t).m ?? '').split('~').map((x) => x.split('|')[0]).filter(Boolean).slice(0, 2)); } catch { /* */ }
}
for (const [i, k] of atleti.slice(0, 4).entries()) {
  await prova(`rtdb atleta Italia ${i + 1}`, `${rtdb}/a/${encodeURIComponent(k)}.json`);
  await prova(`rtdb storico ${i + 1}`, `${rtdb}/st/${encodeURIComponent(k)}.json`);
}
const cl = Object.keys(JSON.parse(await prova('rtdb classifiche (solo chiavi)', `${rtdb}/cl.json?shallow=true`)) ?? {});
for (const [i, id] of [cl[0], cl[Math.floor(cl.length / 2)], cl[cl.length - 1]].filter(Boolean).entries()) {
  await prova(`rtdb classifica su richiesta ${i + 1}`, `${rtdb}/cl/${encodeURIComponent(id)}.json`);
}
await prova('rtdb ricerca (3 lettere)', `${rtdb}/c.json?orderBy=%22$key%22&startAt=%22ros%22&endAt=%22ros%EF%A3%BF%22&limitToFirst=100`);

// Firestore
for (const d of ['meta/gare-diretta', 'meta/gare-italia', 'meta/squadre', 'meta/stato', 'meta/nascosti', 'meta/categorie']) {
  await prova(`firestore ${d}`, `${FS}/${d}`);
}
const lista = JSON.parse(await prova('firestore classifiche (elenco 20)', `${FS}/classifiche?pageSize=20&mask.fieldPaths=st`));
const cls = (lista.documents ?? []).map((d) => d.name.split('/documents/')[1]);
for (const [i, d] of cls.slice(0, 3).entries()) await prova(`firestore classifica Lazio ${i + 1}`, `${FS}/${d}`);
const at = JSON.parse(await prova('firestore atleti (elenco 3)', `${FS}/atleti?pageSize=3`));
for (const [i, d] of (at.documents ?? []).map((x) => x.name.split('/documents/')[1]).entries()) await prova(`firestore scheda Lazio ${i + 1}`, `${FS}/${d}`);
const ga = JSON.parse(await prova('firestore gare (elenco 3)', `${FS}/gare?pageSize=3`));
for (const [i, d] of (ga.documents ?? []).map((x) => x.name.split('/documents/')[1]).entries()) await prova(`firestore gara ${i + 1}`, `${FS}/${d}`);
const posts = JSON.parse(await prova('firestore avvisi (20)', `${FS}/posts?pageSize=20`));

writeFileSync(`${process.argv[2]}/dati.json`, JSON.stringify(esiti, null, 1));
