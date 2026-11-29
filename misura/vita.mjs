// Prova dell'indice di squadra "di sempre" sulla squadra della prova (Vita SSD): il valore salvato (isq) è
// uguale a quello ricalcolato dai dati? E rispetto alla media di prima (ic3)? Solo numeri, niente nomi di atleti.
import { writeFileSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore } from '../controller/src/firestore.js';
import { trovaUrlRtdb, creaRtdb } from '../controller/src/rtdb.js';
import { leggiIndice } from '../controller/src/indice-dati.js';
import { riassuntoSquadra } from '../controller/src/dati-italia.js';

const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const chiama = creaClientGoogle(creaGestoreToken(account));
const db = creaFirestore(chiama, account.project_id);
const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
const out = [];
const squadre = (await db.leggi('meta/squadre'))?.squadre ?? {};
const trovate = Object.entries(squadre).filter(([, r]) => /\bvita\b/i.test(String(r).split('|')[0]));
out.push(`Squadre con "vita" nel nome: ${trovate.map(([id, r]) => `${id} = ${String(r).split('|').slice(0, 2).join(' (attivi ')})`).join(' ; ')}`);
const indice = await leggiIndice(rtdb);
for (const [id] of trovate) {
  const sqs = await rtdb.leggi(`sqs/${id}`);
  const sqx = await rtdb.leggi(`sqx/${id}`);
  const rifatto = riassuntoSquadra(sqs, { ...indice, conclusa: indice.rif.conclusa });
  const righe = (t) => String(t ?? '').split('~').filter(Boolean);
  const salvato = righe(sqx?.isq);
  const nuovo = righe(rifatto?.isq);
  const uguali = salvato.length === nuovo.length && salvato.every((r, i) => r === nuovo[i]);
  const perK = (rr) => new Map(rr.map((r) => { const [k, , v, , i] = r.split('|'); return [k, { v: Number(v), completo: i !== 'i' }]; }));
  const isq = perK(salvato);
  const ic3 = perK(righe(sqx?.ic3));
  const diff = [...isq].filter(([k]) => ic3.has(k)).map(([k, x]) => x.v - ic3.get(k).v);
  const ord = (m) => [...m].filter(([, x]) => x.completo).sort((a, b) => b[1].v - a[1].v).map(([k]) => k);
  const oIsq = ord(isq);
  const oIc3 = ord(ic3);
  const primi10 = oIsq.slice(0, 10).filter((k) => oIc3.slice(0, 10).includes(k)).length;
  const media = diff.length ? diff.reduce((a, b) => a + b, 0) / diff.length : 0;
  const scesi = diff.filter((d) => d < 0).length;
  const stagioni = Object.keys(sqs ?? {}).filter((x) => /^s\d{4}$/.test(x)).length;
  out.push(`${id}: stagioni ${stagioni}; isq salvato = ricalcolato: ${uguali ? 'sì' : `NO (${salvato.length} contro ${nuovo.length} righe)`}; atleti di sempre ${isq.size} (con 3 gare diverse ${[...isq.values()].filter((x) => x.completo).length}, prima ${[...ic3.values()].filter((x) => x.completo).length}); rispetto alla media di prima: in media ${media.toFixed(1)} punti, da ${diff.length ? Math.min(...diff) : '-'} a ${diff.length ? Math.max(...diff) : '-'}, scesi ${scesi} su ${diff.length}; primi 10 in comune ${primi10}/10`);
}
writeFileSync(`${process.argv[2]}/vita.txt`, out.join('\n'));
console.log('fatto');
