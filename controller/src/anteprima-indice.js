// Anteprima dell'Indice Cloro sulle squadre del Lazio, solo per l'admin (privato/anteprimaIndice): per ogni squadra
// l'indice della stagione conclusa e quello "di sempre" (migliori prestazioni di sempre con la squadra), con il
// codice dell'app e i riferimenti del Realtime Database (ic/). I nomi stanno solo lì, mai nei log.
// La rifà il workflow "Indice Cloro" quando ricalcola i riferimenti; da sola (pochi MB) con:
//   node src/anteprima-indice.js ["Nome squadra, altra-squadra"]   (squadre in più, mostrate per intero)
import { pathToFileURL } from 'node:url';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from './google.js';
import { trovaUrlRtdb, creaRtdb } from './rtdb.js';
import { creaFirestore, comeData } from './firestore.js';
import { stagione } from './gare.js';
import { oggiRoma } from './tempi.js';
import { chiaveSquadra } from './ricerca.js';
import { caricaPrivato, eNascosto } from './nascosti.js';
import { squadraDaStagioni, indiciSquadraSempre, indiciSquadraDiSempre } from './dati-italia.js';
import { indiciSquadraStagione, bonusStagione } from './indice-cloro.js';
import { leggiIndice } from './indice-dati.js';

const RIGHE = 20;
export const SQUADRE_ANTEPRIMA = 8;
const LAZIO = '12';

/** Le squadre del Lazio con più atleti attivi (dall'elenco meta/squadre: "nome|attivi|totale|ultima|regione"). */
export function squadreLazio(elenco, quante = SQUADRE_ANTEPRIMA) {
  return Object.entries(elenco ?? {}).map(([id, riga]) => {
    const [n, attivi, , , reg] = String(riga).split('|');
    return { id, n, attivi: Number(attivi) || 0, reg };
  }).filter((x) => x.reg === LAZIO).sort((a, b) => b.attivi - a.attivi).slice(0, quante);
}

/**
 * Le liste per l'anteprima. `scelte`: [{ id, intera }] (intera = tutti gli atleti, per il confronto con una lista
 * fatta a mano); `indice`: { rif, bonus }; `conclusa`: ultima stagione conclusa.
 */
export async function anteprimaSquadre({
  rtdb, scelte, indice, conclusa, adesso,
}) {
  const squadre = [];
  for (const { id, intera } of scelte) {
    const sq = squadraDaStagioni(await rtdb.leggi(`sqs/${id}`));
    if (!sq) continue;
    const membri = new Map(sq.m.map((r) => {
      const [k, n, y, sx] = String(r).split('|');
      return [k, { n, y: Number(y) || null, sx }];
    }));
    const st = String(conclusa);
    const tab = sq.stagioni[st]?.t ?? {};
    const visibili = (voci) => voci.filter((v) => !eNascosto(v.k));
    const stagioneVoci = visibili(indiciSquadraStagione(tab, membri, st, indice.rif, bonusStagione(indice.rif, st, indice.bonus)));
    const sempreVoci = visibili(indiciSquadraDiSempre(sq, indice));
    // Accanto, l'indice di sempre di prima del 29/11 (media delle stagioni piene), per confrontare.
    const media = new Map(indiciSquadraSempre(sq, indice, conclusa).map((v) => [v.k, v.valore]));
    const riga = (v, confronto) => ({
      n: membri.get(v.k)?.n ?? v.k,
      y: membri.get(v.k)?.y ?? null,
      sx: v.sx,
      valore: v.valore,
      completo: v.completo,
      gare: (v.gare ?? []).join(' '),
      ...(confronto ? { vecchio: confronto.get(v.k) ?? null } : {}),
    });
    const elenco = (voci, confronto) => (intera ? voci.map((v) => riga(v, confronto)) : [
      ...voci.filter((v) => v.completo).slice(0, RIGHE).map((v) => riga(v, confronto)),
      ...voci.filter((v) => !v.completo).slice(0, 3).map((v) => riga(v, confronto)),
    ]);
    squadre.push({
      n: sq.n,
      intera: Boolean(intera),
      stagione: {
        st, atleti: stagioneVoci.length, senzaMinimo: stagioneVoci.filter((v) => !v.completo).length, righe: elenco(stagioneVoci),
      },
      sempre: {
        atleti: sempreVoci.length, senzaMinimo: sempreVoci.filter((v) => !v.completo).length, righe: elenco(sempreVoci, media),
      },
    });
  }
  return {
    agg: comeData(adesso), stagione: String(conclusa), confronto: 'media delle stagioni', squadre,
  };
}

/** Le squadre chieste in più, per nome o per chiave ("Nome squadra, altra-squadra"). */
export const squadreChieste = (testo = '') => String(testo).split(',').map((x) => x.trim()).filter(Boolean)
  .map((x) => (/^[a-z0-9-]+$/.test(x) ? x : chiaveSquadra(x)));

async function principale() {
  const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
  const chiama = creaClientGoogle(creaGestoreToken(account));
  const rtdb = creaRtdb(chiama, await trovaUrlRtdb(chiama, account.project_id));
  const db = creaFirestore(chiama, account.project_id);
  await caricaPrivato(db);
  const indice = await leggiIndice(rtdb);
  if (!indice) throw new Error('Mancano i riferimenti dell\'Indice Cloro (ic/rif): prima il calcolo completo.');
  const conclusa = Number(stagione(oggiRoma(new Date().toISOString()))) - 1;
  const extra = squadreChieste(process.argv[2] ?? process.env.SQUADRE ?? '');
  const lazio = squadreLazio((await db.leggi('meta/squadre'))?.squadre).map((x) => x.id);
  const scelte = [...extra.map((id) => ({ id, intera: true })), ...lazio.filter((id) => !extra.includes(id)).map((id) => ({ id }))];
  const anteprima = await anteprimaSquadre({
    rtdb, scelte, indice, conclusa, adesso: new Date().toISOString(),
  });
  await db.scrivi('privato/anteprimaIndice', anteprima);
  const testo = `Anteprima scritta: ${anteprima.squadre.length} squadre (${anteprima.squadre.filter((s) => s.intera).length} per intero), ${Math.round(chiama.scaricati.rtdb / 1e6)} MB scaricati.`;
  console.log(process.env.GITHUB_ACTIONS ? `::notice title=Anteprima Indice Cloro::${testo}` : testo);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  principale().catch((e) => {
    console.log(`::error title=Anteprima Indice Cloro::${String(e.message).slice(0, 300)}`);
    process.exit(1);
  });
}
