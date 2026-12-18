// Indagine (una tantum): com'è fatta la fonte della Toscana (pagine delle città). Poche richieste, con il nostro
// nome (fonti.js). Nessuna lettura né scrittura su Firestore. Nei log solo numeri; pagine ed esiti cifrati.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiFonti, scarica } from '../controller/src/fonti.js';
import { pagineCandidate, leggiPaginaToscana } from '../controller/src/toscana.js';

const uscita = process.argv[2] ?? 'esiti';
mkdirSync(uscita, { recursive: true });
const f = leggiFonti(process.env.FONTI_TOSCANA);
if (!f.elenco && !f.pagine?.length) {
  console.log('Secret FONTI_TOSCANA vuoto.');
  process.exit(0);
}
const esito = { chiavi: Object.keys(f), richieste: 0, pagine: [] };
let elenco = '';
if (f.elenco) {
  esito.richieste++;
  elenco = await scarica(f.elenco).catch((e) => { esito.erroreElenco = e.message; return ''; });
  esito.elencoForma = { http: /^https?:\/\//.test(f.elenco), stessoSito: f.sito ? f.elenco.startsWith(f.sito.replace(/\/$/, '')) : null, asp: /\.asp/i.test(f.elenco) };
  writeFileSync(`${uscita}/elenco.html`, elenco);
  esito.elencoTipo = { htm: /\.html?(\?|#|$)/i.test(f.elenco), lunghezza: elenco.length, link: (elenco.match(/<a\b/gi) ?? []).length };
}
const candidati = pagineCandidate(f, elenco);
esito.candidati = candidati.length;
let n = 0;
for (const url of candidati.slice(0, 24)) {
  try {
    esito.richieste++;
    const html = await scarica(url);
    const p = leggiPaginaToscana(html);
    n++;
    if (p.righe.length || (f.pagine ?? []).some((x) => url.endsWith(x))) writeFileSync(`${uscita}/pagina-${n}.html`, html);
    esito.pagine.push({
      n, url, titolo: p.titolo, citta: p.citta, data: p.data, righe: p.righe.length, conTempo: p.righe.filter((r) => r.ms).length,
      stati: p.righe.filter((r) => r.stato).length, gare: [...new Set(p.righe.map((r) => r.gara.codice))].length,
      categorie: [...new Set(p.righe.map((r) => r.categoria))].slice(0, 20),
      esempi: p.righe.slice(0, 5).map((r) => [r.posizione, r.atleta.nome, r.atleta.anno, r.societa, r.ms, r.stato, r.categoria, r.turno]),
    });
  } catch (e) {
    esito.pagine.push({ url, errore: e.message });
  }
}
writeFileSync(`${uscita}/toscana.json`, JSON.stringify(esito, null, 1));
console.log(`Richieste: ${esito.richieste}. Pagine candidate: ${esito.candidati}. Lette: ${n}. Righe per pagina: ${esito.pagine.map((p) => p.righe ?? 'x').join(', ')}.`);
