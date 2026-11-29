// Gare in diretta con più sedi (concentramenti): nomi, date, sedi e date delle batterie. Sola lettura.
import { writeFileSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore } from '../controller/src/firestore.js';

const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const db = creaFirestore(creaClientGoogle(creaGestoreToken(account)), account.project_id);
const live = await db.leggi('meta/live');
const righe = [];
for (const [id, g] of Object.entries(live?.gare ?? {})) {
  if ((g.sedi ?? []).length < 2) continue;
  righe.push(`GARA ${id} | ${g.nome} | ${g.luogo} | ${g.dal} → ${g.al} | sedi: ${g.sedi.map((s) => `${s} = ${live.sedi?.[s]?.piscina ?? '?'}`).join(' ; ')}`);
  const doc = await db.leggi(`gare/${id}`);
  righe.push(`   doc: sedi ${JSON.stringify(doc?.sedi)} · categorie ${doc?.categorie?.length} · prima cat docs ${JSON.stringify(doc?.categorie?.[0]?.docs)}`);
  const c = doc?.categorie?.[0];
  for (const d of c?.docs ?? []) {
    const cd = await db.leggi(`gare/${id}/categorie/${d}`);
    const date = [...new Set((cd?.eventi ?? []).flatMap((e) => (e.b ?? []).map((b) => b.d)))].sort();
    righe.push(`   ${d}: sede ${cd?.sede} · date batterie ${date.join(',')} · eventi ${(cd?.eventi ?? []).map((e) => `${e.c}(${(e.b ?? []).length})`).join(' ')}`);
  }
}
const el = await db.leggi('meta/gare-diretta');
righe.push(`ELENCO: ${(el?.gare ?? []).slice(0, 25).map((g) => `${g.id} | ${g.nome} | ${g.dal}→${g.al} | ${g.luogo}`).join('\n')}`);
writeFileSync(`${process.argv[2]}/sedi.txt`, righe.join('\n'));
console.log(`gare con più sedi: ${righe.filter((r) => r.startsWith('GARA')).length}`);
