// Perché alcuni personali non hanno l'etichetta PB nelle gare? Confronto, per le gare in diretta delle ultime
// settimane, tra l'etichetta salvata e i migliori tempi di tutta Italia di prima (a/{chiave}). Solo numeri.
import { writeFileSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore } from '../controller/src/firestore.js';
import { trovaUrlRtdb, creaRtdb } from '../controller/src/rtdb.js';
import { leggiAtletaItalia } from '../controller/src/dati-italia.js';
import { leggiPrimato } from '../controller/src/gare.js';

const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const chiama = creaClientGoogle(creaGestoreToken(account));
const db = creaFirestore(chiama, account.project_id);
const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
const out = [];
const live = await db.leggi('meta/live');
const gare = Object.entries(live?.gare ?? {}).filter(([, g]) => g.dal >= '2026-11-01' && g.tipo !== 'naz');
const italia = new Map();
const leggiItalia = async (k) => {
  if (!italia.has(k)) italia.set(k, leggiAtletaItalia(await rtdb.leggi(`a/${k}`).catch(() => null)));
  return italia.get(k);
};
const primati = new Map();
const leggiPrimati = async (p) => {
  if (!primati.has(p)) primati.set(p, (await db.leggi(p))?.atleti ?? {});
  return primati.get(p);
};
const tot = {};
const conta = (x) => { tot[x] = (tot[x] ?? 0) + 1; };
const esempi = [];
for (const [id, g] of gare) {
  const doc = await db.leggi(`gare/${id}`);
  for (const c of doc?.categorie ?? []) {
    for (const d of c.docs ?? []) {
      const cd = await db.leggi(`gare/${id}/categorie/${d}`);
      if (!['M', 'F'].includes(cd?.sx)) continue;
      for (const e of cd?.eventi ?? []) {
        if (/x/.test(e.c)) continue;
        for (const b of e.b ?? []) {
          for (const r of b.r ?? []) {
            if (!r.k || !r.t) continue;
            const a = await leggiItalia(r.k);
            const data = b.d ?? g.dal;
            const prima = (a?.r ?? []).filter((x) => x.c === e.c && Number(x.v) === Number(doc.vasca) && x.t > 0 && x.d && x.d < data);
            const pbItalia = prima.length ? Math.min(...prima.map((x) => x.t)) : null;
            const tab = await leggiPrimati(`primati/${doc.vasca}-${e.c}-${cd.sx}`);
            const pr = leggiPrimato(tab[r.k]);
            const stato = !pbItalia ? 'senza tempi di prima in Italia' : r.t < pbItalia ? 'PB secondo Italia' : r.t === pbItalia ? 'uguale al PB Italia' : 'non PB secondo Italia';
            conta(`${stato} → ${r.b ?? 'nessuna'}`);
            if (stato === 'PB secondo Italia' && r.b !== 'PB') {
              conta(`  mancati: primati ${pr ? (pr.p ? (pr.p <= r.t ? 'con un personale migliore o uguale' : 'con un personale peggiore') : 'senza personale') : 'senza la voce'}`);
              if (pr?.p && pr.p <= r.t && esempi.length < 12) esempi.push(`${e.c} v${doc.vasca} ${data}: tempo ${r.t}, PB Italia prima ${pbItalia} (${prima.find((x) => x.t === pbItalia)?.d}), primati ${pr.p} (stagione ${pr.st}, stag. ${pr.s})`);
            }
          }
        }
      }
    }
  }
}
out.push(`Gare: ${gare.length}`);
for (const [k, v] of Object.entries(tot).sort()) out.push(`${k}: ${v}`);
out.push('Esempi (mancati, primati con un personale migliore o uguale):', ...esempi);
writeFileSync(`${process.argv[2]}/pb.txt`, out.join('\n'));
console.log('fatto');
