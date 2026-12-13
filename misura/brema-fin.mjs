// Coppa Brema 2025 del Lazio dai risultati ufficiali della federazione (la diretta tiene solo le ultime settimane).
// Solo la fonte, nessuna lettura di Firestore. Nei log solo numeri; righe e nomi solo negli esiti cifrati.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiFonti, scarica } from '../controller/src/fonti.js';
import { leggiCalendario, leggiEvento, leggiClassifica } from '../controller/src/nazionali.js';

const cartella = process.argv[2] ?? 'esiti';
mkdirSync(`${cartella}/brema-fin`, { recursive: true });
const fonti = leggiFonti();
const pausa = (ms) => new Promise((r) => { setTimeout(r, ms); });
let richieste = 0;
const chiedi = async (vista, campi) => {
  await pausa(300);
  richieste++;
  return scarica(`${fonti.naz}&currentpage=${campi.pagina ?? 1}&format=json&view=${vista}`, {
    metodo: 'POST',
    modulo: Object.fromEntries(Object.entries({ 'solr[settore]': 'NUO', ...campi.solr }).filter(([, v]) => v !== undefined)),
  });
};

const trovate = [];
for (let pagina = 1; pagina <= 14; pagina++) {
  const voci = leggiCalendario(await chiedi('calendario', { pagina, solr: { 'solr[stagione]': '2025' } }));
  if (!voci.length) break;
  trovate.push(...voci.filter((v) => /brema/i.test(v.nome)));
  if (voci[voci.length - 1].dal > '2026-01-15') break;
}
const esito = { richieste: 0, brema: trovate.map((v) => ({ fid: v.fid, nome: v.nome, dal: v.dal, al: v.al, luogo: v.luogo, risultati: v.risultati })), lazio: [] };
for (const v of trovate) {
  const ev = leggiEvento(await chiedi('risultati', { solr: { 'solr[id_evento]': v.fid } }));
  if (!/lazio/i.test(ev.comitato) && !/lazio/i.test(v.nome) && !/\((RM|LT|FR|RI|VT)\)/.test(v.luogo)) continue;
  const voce = { comitato: ev.competizione + ' | ' + ev.comitato, fid: v.fid, nome: v.nome, dal: v.dal, sede: ev.sede, impianto: ev.impianto, vasca: ev.vasca, categorie: ev.categorieAmmesse, classifiche: ev.classifiche.length, righe: 0, stati: {}, staffette: 0, gare: [], categorieClassifiche: [] };
  const tutte = [];
  for (const c of ev.classifiche) {
    let righe;
    try {
      righe = leggiClassifica(await chiedi('dettagliorisultati', {
        solr: {
          'solr[id_evento]': c.idEvento, 'solr[codice_gara]': c.codice, 'solr[id_categoria]': c.idCategoria, 'solr[sesso]': c.sesso,
        },
      }));
    } catch (e) {
      continue;
    }
    for (const r of righe) {
      tutte.push({ ...r, codice: c.gara.codice, staffetta: Boolean(c.gara.staffetta), sesso: c.sesso, categoria: c.categoria });
      voce.righe++;
      if (r.stato) voce.stati[r.stato] = (voce.stati[r.stato] ?? 0) + 1;
      if (c.gara.staffetta) voce.staffette++;
    }
    voce.gare.push(`${c.sesso} ${c.gara.codice}`);
    voce.categorieClassifiche.push(c.categoria);
  }
  voce.gare = [...new Set(voce.gare)].sort();
  voce.categorieClassifiche = [...new Set(voce.categorieClassifiche)];
  voce.societa = new Set(tutte.map((r) => r.societa)).size;
  writeFileSync(`${cartella}/brema-fin/${v.fid}.json`, JSON.stringify(tutte));
  esito.lazio.push(voce);
}
esito.richieste = richieste;
writeFileSync(`${cartella}/brema-fin/esito.json`, JSON.stringify(esito, null, 1));
console.log(`Brema nel calendario 2025/26: ${trovate.length} gare; del Lazio: ${esito.lazio.length}; richieste alla fonte: ${richieste}. Letture di Firestore: 0.`);
for (const x of esito.lazio) console.log(`Lazio: ${x.classifiche} classifiche, ${x.righe} righe, ${x.societa} società, ${x.staffette} righe di staffetta, ${Object.keys(x.stati).length} stati diversi.`);
