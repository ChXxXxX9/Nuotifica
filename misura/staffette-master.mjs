// Indagine (una tantum): come sono scritte le categorie delle staffette nelle pagine delle squadre (sqr/), per
// riconoscere quelle dei master. Legge solo le chiavi di sqr e le staffette delle squadre "vites*" più un campione.
// Nei log solo numeri; esiti cifrati (le squadre sono società, non atleti).
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { trovaUrlRtdb, creaRtdb } from '../controller/src/rtdb.js';
import { creaFirestore } from '../controller/src/firestore.js';

const uscita = process.argv[2] ?? 'esiti';
mkdirSync(uscita, { recursive: true });
const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const chiama = creaClientGoogle(creaGestoreToken(account));
const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
const db = creaFirestore(chiama, account.project_id);
const chiavi = Object.keys((await rtdb.chiavi('sqr')) ?? {});
const scelte = chiavi.filter((k) => /vites|vita/i.test(k)).slice(0, 6);
const campione = chiavi.filter((_, i) => i % Math.max(1, Math.floor(chiavi.length / 60)) === 0).slice(0, 60);
const etichette = {};
const perSquadra = {};
const gareViste = new Set();
for (const k of [...new Set([...scelte, ...campione])]) {
  const v = Object.values((await rtdb.leggi(`sqr/${k}`)) ?? {});
  perSquadra[k] = v;
  for (const riga of v) {
    const [c, sx, vasca, t, d, g, cat] = String(riga).split('|');
    etichette[cat ?? '(nessuna)'] = (etichette[cat ?? '(nessuna)'] ?? 0) + 1;
    if (g) gareViste.add(g);
  }
}
// Nomi delle gare delle squadre scelte (per vedere se dicono "master").
const nomiGare = {};
for (const k of scelte) for (const riga of perSquadra[k]) {
  const g = String(riga).split('|')[5];
  if (g && !(g in nomiGare)) {
    const doc = await db.leggi(`gare/${g}`).catch(() => null);
    nomiGare[g] = doc ? { nome: doc.nome, master: doc.master ?? null, categorie: (doc.categorie ?? []).map((x) => x.nome) } : null;
  }
}
writeFileSync(`${uscita}/staffette.json`, JSON.stringify({ chiavi: chiavi.length, scelte, etichette, perSquadra: Object.fromEntries(scelte.map((k) => [k, perSquadra[k]])), nomiGare }, null, 1));
console.log(`Squadre con staffette: ${chiavi.length}. Scelte: ${scelte.length}. Campione: ${campione.length}. Etichette diverse: ${Object.keys(etichette).length}. Gare lette: ${Object.keys(nomiGare).length}.`);
