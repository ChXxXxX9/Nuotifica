// Coppa Brema (13/12/2026): la diretta del Lazio ha la Brema? Con i concentramenti? Squalifiche e staffette?
// Solo la fonte della diretta, nessuna lettura di Firestore. Nei log solo numeri; il resto negli esiti cifrati.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiFonti, scarica } from '../controller/src/fonti.js';
import { leggiElenco, raggruppa, leggiRisultati } from '../controller/src/live.js';

const cartella = process.argv[2] ?? 'esiti';
mkdirSync(`${cartella}/brema`, { recursive: true });
const fonti = leggiFonti();
const html = await scarica(fonti.live);
writeFileSync(`${cartella}/brema/elenco.html`, html);
const voci = leggiElenco(html);
const tutte = [...html.matchAll(/nome-competizione='([^']*)'/gi)].map((m) => m[1]);
// Nessuna Brema nell'elenco (tiene solo le ultime settimane): si guardano tutte le gare dell'elenco per sapere
// come la diretta scrive squalifiche e staffette.
const brema = voci.filter((v) => /brema/i.test(v.titolo));
const daGuardare = brema.length ? brema : voci;
const gruppi = raggruppa(daGuardare);
const esito = {
  voci: voci.length,
  titoliGrezzi: tutte.length,
  dal: voci.map((v) => v.dal).sort()[0] ?? null,
  al: voci.map((v) => v.al).sort().at(-1) ?? null,
  bremaGrezze: tutte.filter((t) => /brema/i.test(t)).length,
  brema: gruppi.map((g) => ({ id: g.id, nome: g.nome, dal: g.dal, al: g.al, vasca: g.vasca, sedi: g.sedi })),
  titoli: [...new Set(voci.map((v) => `${v.dal} ${v.titolo}`))].sort(),
  sedi: [],
};

for (const g of gruppi) {
  for (const s of g.sedi) {
    let corpo;
    try {
      corpo = await scarica(fonti.liveGara + s.sede);
    } catch (e) {
      esito.sedi.push({ sede: s.sede, errore: e.message });
      continue;
    }
    if (brema.length) writeFileSync(`${cartella}/brema/${s.sede}.json`, corpo);
    let dati;
    try { dati = JSON.parse(corpo); } catch { esito.sedi.push({ sede: s.sede, errore: 'non JSON' }); continue; }
    const chiaviA = new Map();
    const chiaviTeam = new Map();
    const tempiNonNumeri = new Map();
    const altriCampi = new Map();
    const staffette = { righe: 0, conFrazionisti: 0, campiConPersone: new Map() };
    let righeGrezze = 0;
    for (const [, gareCat] of Object.entries(dati?.results ?? {})) {
      for (const [nomeGara, batt] of Object.entries(gareCat ?? {})) {
        for (const [, atleti] of Object.entries(batt ?? {})) {
          for (const a of atleti ?? []) {
            righeGrezze++;
            for (const k of Object.keys(a)) chiaviA.set(k, (chiaviA.get(k) ?? 0) + 1);
            for (const k of Object.keys(a.team ?? {})) chiaviTeam.set(k, (chiaviTeam.get(k) ?? 0) + 1);
            const t = String(a.time ?? '');
            if (!/\d[:.,]\d/.test(t)) tempiNonNumeri.set(t, (tempiNonNumeri.get(t) ?? 0) + 1);
            for (const k of ['status', 'dsq', 'dq', 'note', 'notes', 'reason', 'penalty', 'info', 'res', 'esito', 'disq']) {
              if (a[k] !== undefined && a[k] !== null && a[k] !== '') altriCampi.set(`${k}=${String(a[k]).slice(0, 40)}`, (altriCampi.get(`${k}=${String(a[k]).slice(0, 40)}`) ?? 0) + 1);
            }
            if (/4\s*x|staff/i.test(nomeGara)) {
              staffette.righe++;
              let persone = false;
              for (const [k, v] of Object.entries(a)) {
                if (Array.isArray(v) && v.some((x) => x && typeof x === 'object' && (x.firstname || x.lastname || x.athlete))) {
                  persone = true;
                  staffette.campiConPersone.set(k, (staffette.campiConPersone.get(k) ?? 0) + 1);
                }
              }
              if (persone) staffette.conFrazionisti++;
            }
          }
        }
      }
    }
    const righe = leggiRisultati(corpo);
    esito.sedi.push({
      sede: s.sede,
      piscina: s.piscina,
      righeGrezze,
      righe: righe.length,
      categorie: [...new Set(righe.map((r) => r.categoria))].sort(),
      gare: [...new Set(righe.map((r) => `${r.sesso} ${r.gara.codice}`))].sort(),
      stati: Object.fromEntries([...new Set(righe.map((r) => r.stato).filter(Boolean))].map((x) => [x, righe.filter((r) => r.stato === x).length])),
      tempiNonNumeri: Object.fromEntries(tempiNonNumeri),
      chiaviRiga: Object.fromEntries(chiaviA),
      chiaviSquadra: Object.fromEntries(chiaviTeam),
      altriCampi: Object.fromEntries(altriCampi),
      staffette: { ...staffette, campiConPersone: Object.fromEntries(staffette.campiConPersone) },
      societa: new Set(righe.map((r) => r.societa)).size,
      turni: [...new Set(righe.map((r) => r.turno))],
    });
  }
}
writeFileSync(`${cartella}/brema/esito.json`, JSON.stringify(esito, null, 1));
console.log(`Elenco della diretta: ${esito.voci} voci (dal ${esito.dal} al ${esito.al}); gare Brema: ${gruppi.length} (${brema.length} sedi); sedi lette: ${esito.sedi.filter((x) => !x.errore).length}. Letture di Firestore: 0.`);
for (const x of esito.sedi) console.log(`Sede: ${x.righe ?? 0} righe, ${x.societa ?? 0} società, ${Object.keys(x.stati ?? {}).length} stati diversi, staffette ${x.staffette?.righe ?? 0} (con frazionisti ${x.staffette?.conFrazionisti ?? 0}).`);
