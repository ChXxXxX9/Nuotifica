// Diagnosi (sola lettura): 1) gare di tutta Italia senza risultati; 2) tempi corretti dalla fonte rimasti
// vecchi nelle schede degli atleti. Nei log solo numeri; i dettagli escono cifrati.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore } from '../controller/src/firestore.js';
import { leggiFonti, scarica } from '../controller/src/fonti.js';
import { leggiCalendario, leggiEvento } from '../controller/src/nazionali.js';
import { stagione } from '../controller/src/gare.js';

const cartella = process.argv[2] ?? 'esiti';
mkdirSync(cartella, { recursive: true });
const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const db = creaFirestore(creaClientGoogle(creaGestoreToken(account)), account.project_id);
const fonti = leggiFonti();
const oggi = new Date().toISOString().slice(0, 10);
const righe = [];
const scrivi = (n, x) => writeFileSync(`${cartella}/${n}`, typeof x === 'string' ? x : JSON.stringify(x, null, 1));

// ---- 1. Gare di tutta Italia ----
const italia = (await db.leggi('meta/italia')) ?? {};
const passate = Object.values(italia.gare ?? {}).filter((g) => g.al < oggi && g.al >= '2026-10-15');
const conta = {};
for (const g of passate) {
  const f = italia.fatte?.[g.id];
  const chiave = `risultati=${g.risultati ? 'si' : 'no'} fatta=${!f ? 'no' : String(f).startsWith('errore') ? 'errore' : 'si'}`;
  conta[chiave] = (conta[chiave] ?? 0) + 1;
}
righe.push(`Gare passate dal 15/10 in meta/italia: ${passate.length} ${JSON.stringify(conta)}; calendario letto ${italia.calendario ?? '-'}`);
const chiedi = async (vista, campi) => {
  await new Promise((ok) => { setTimeout(ok, 300); });
  return scarica(`${fonti.naz}&currentpage=${campi.pagina ?? 1}&format=json&view=${vista}`, {
    metodo: 'POST',
    modulo: Object.fromEntries(Object.entries({ 'solr[settore]': 'NUO', ...campi.solr }).filter(([, v]) => v !== undefined)),
  });
};
const pagine = [];
const calendario = new Map();
for (let pagina = 1; pagina <= 40; pagina++) {
  let voci = [];
  try { voci = leggiCalendario(await chiedi('calendario', { pagina, solr: { 'solr[stagione]': stagione(oggi) } })); } catch (e) { pagine.push({ pagina, errore: e.message }); break; }
  pagine.push({ pagina, n: voci.length, dal: voci[0]?.dal, al: voci[voci.length - 1]?.dal });
  for (const v of voci) calendario.set(v.id, v);
  if (!voci.length) break;
}
righe.push(`Calendario: ${pagine.length} pagine lette; ${calendario.size} gare; ${JSON.stringify(pagine.map((p) => `${p.pagina}:${p.n ?? 'x'}:${p.dal ?? ''}>${p.al ?? ''}`))}`);
// Per le gare senza risultati letti: cosa dice ora il calendario, e il dettaglio della gara.
const senza = passate.filter((g) => !italia.fatte?.[g.id] || String(italia.fatte[g.id]).startsWith('errore'));
const dettagli = [];
let conClassifiche = 0;
for (const g of senza.slice(0, 15)) {
  let n = null;
  try { n = leggiEvento(await chiedi('risultati', { solr: { 'solr[id_evento]': g.fid } })).classifiche.length; } catch (e) { n = `errore ${e.message}`; }
  if (typeof n === 'number' && n > 0) conClassifiche++;
  dettagli.push({ id: g.id, nome: g.nome, al: g.al, risultatiStato: g.risultati, risultatiCalendario: calendario.get(g.id)?.risultati ?? 'non nel calendario', fatta: italia.fatte?.[g.id] ?? null, classifiche: n });
}
righe.push(`Senza risultati letti: ${senza.length}; provate ${Math.min(15, senza.length)}, con classifiche già pubblicate: ${conClassifiche}`);
scrivi('italia.json', { dettagli, pagine });

// ---- 2. Tempi corretti rimasti vecchi nelle schede ----
const live = (await db.leggi('meta/live')) ?? {};
const gare = Object.entries(live.gare ?? {}).filter(([, g]) => g.dal >= '2026-11-01' && g.tipo !== 'naz');
const attuale = new Map(); // i -> t (tempo di adesso nel documento della gara)
const atletiGara = new Set();
for (const [id] of gare) {
  const docs = await db.elenca(`gare/${id}/categorie`).catch(() => []);
  for (const d of docs) for (const ev of d.eventi ?? []) for (const b of ev.b ?? []) for (const r of b.r ?? []) if (r.k) atletiGara.add(r.k);
}
const schede = await db.leggiTanti([...atletiGara].map((k) => `atleti/${k}`));
const ids = new Set(gare.map(([id]) => id));
let doppie = 0;
let atletiDoppie = 0;
const esempi = [];
for (const [p, doc] of schede) {
  const perI = new Map();
  for (const x of doc?.r ?? []) {
    const g = String(x.i ?? '').split('|')[0];
    if (!ids.has(g)) continue;
    if (!perI.has(x.i)) perI.set(x.i, []);
    perI.get(x.i).push(x);
  }
  const multiple = [...perI.values()].filter((v) => v.length > 1 && new Set(v.map((x) => x.t)).size > 1);
  if (multiple.length) {
    atletiDoppie++;
    doppie += multiple.length;
    if (esempi.length < 40) esempi.push({ k: p.slice(7), voci: multiple.map((v) => v.map((x) => ({ i: x.i, c: x.c, v: x.v, t: x.t, d: x.d, b: x.b }))) });
  }
}
righe.push(`Schede: ${schede.size} lette; atleti con un risultato di gara salvato due volte con tempi diversi: ${atletiDoppie} (${doppie} risultati)`);
scrivi('schede.json', esempi);
scrivi('diagnosi.txt', `${righe.join('\n')}\n`);
console.log(righe.map((r) => r.replace(/\{.*\}|\[.*\]/g, '…')).join('\n'));
