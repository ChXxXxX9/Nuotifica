// Coppa Brema: classifiche calcolate dal controllore e salvate in un solo documento (brema/classifica), che
// l'app legge una volta. Si ricalcola solo quando una delle gare della Brema è stata aggiornata in questo giro,
// quando l'admin cambia tabelle o impostazioni, o quando lo chiede ("Ricalcola"). Le gare possono essere più di
// una (nel Lazio 2026 la diretta ne fa una per giorno): la classifica le mette insieme. Costo: 1 lettura a giro
// (config) e, per ogni ricalcolo, i documenti delle gare (una lettura per categoria e concentramento) più
// 1 scrittura.
import { leggiTabelle, calcolaBrema, documentoBrema, gareScelte } from './brema.js';
import { comeData } from './firestore.js';

/** Cosa mostra il banner in Home (null = spento). */
export function bannerBrema(config, oggi) {
  if (!config?.attiva || !gareScelte(config).length) return null;
  if (config.fino && oggi > config.fino) return null;
  return { nome: config.nome || 'Coppa Brema', ...(config.fino ? { fino: config.fino } : {}) };
}

/** Righe per il calcolo dai documenti delle categorie di una gara (diretta o tutta Italia). */
export function righeDaDocumenti(docs) {
  const righe = [];
  for (const doc of docs) {
    for (const ev of doc.eventi ?? []) {
      for (const b of ev.b ?? []) {
        for (const r of b.r ?? []) {
          righe.push({
            sede: doc.sede ?? '',
            sx: doc.sx === 'F' ? 'F' : 'M',
            c: ev.c,
            staffetta: /^\dx/.test(ev.c),
            t: r.t ?? null,
            x: r.x ?? null,
            k: r.k ?? null,
            n: r.n ?? '',
            s: r.s || r.n || '',
            y: r.y ?? null,
            cat: doc.nome ?? '',
          });
        }
      }
    }
  }
  return righe;
}

/**
 * Atleti nascosti (Parte F della Legale): nella classifica restano i loro punti per la squadra, ma senza nome
 * e senza chiave ("Atleta nascosto"), anche se vengono nascosti dopo la gara o a sezione spenta.
 */
export function nascondi(righe, eNascosto = () => false) {
  return righe.map((r) => (r.k && eNascosto(r.k) ? { ...r, k: null, n: NOME_NASCOSTO, y: null } : r));
}
const NOME_NASCOSTO = 'Atleta nascosto';

export async function aggiornaBrema({
  db, config, toccate = [], adesso = new Date().toISOString(), oggi = adesso.slice(0, 10), log = console.log,
  eNascosto = () => false, firmaNascosti = '',
}) {
  if (!config) return { saltato: true };
  const esito = {};

  // 1. Banner in Home: si scrive nell'elenco delle gare (già letto dall'app) solo quando cambia.
  const banner = bannerBrema(config, oggi);
  const testoBanner = JSON.stringify(banner);
  if ((config.pubblicato ?? 'null') !== testoBanner) {
    await db.aggiorna('meta/gare-diretta', { brema: banner });
    await db.aggiorna('config/brema', { pubblicato: testoBanner });
    esito.banner = banner ? 'acceso' : 'spento';
  }

  // 2. Classifica: solo se serve.
  const ids = gareScelte(config);
  if (!ids.length || !config.tabelle) return esito;
  const versione = String(config.versione ?? '');
  // (anche quando cambiano gli atleti nascosti: spariscono anche dalla Brema, accesa o spenta)
  const serve = ids.some((id) => toccate.includes(id)) || config.calcolato !== versione || (config.firmaNascosti ?? '') !== firmaNascosti;
  if (!serve) return esito;
  const { tabelle, errori } = leggiTabelle(config.tabelle);
  if (!tabelle) {
    log(`Brema: tabelle non valide (${errori.length} errori).`);
    return esito;
  }
  const lette = await Promise.all(ids.map(async (id) => {
    const [gara, docs] = await Promise.all([db.leggi(`gare/${id}`), db.elenca(`gare/${id}/categorie`)]);
    return { id, gara, docs };
  }));
  // (la sezione Coppa Brema è solo del Lazio: una gara di un'altra regione scelta per sbaglio non conta)
  const fuori = lette.filter((x) => x.gara && (x.gara.regione ?? 'Lazio') !== 'Lazio').length;
  if (fuori) log(`Brema: ${fuori} gare scelte in Admin non sono del Lazio, non contano.`);
  const trovate = lette.filter((x) => x.gara && (x.gara.regione ?? 'Lazio') === 'Lazio').sort((a, b) => (a.gara.dal ?? '').localeCompare(b.gara.dal ?? ''));
  if (trovate.length < ids.length) log(`Brema: ${ids.length - trovate.length} gare su ${ids.length} scelte in Admin non ci sono (ancora).`);
  if (!trovate.length) return esito;
  const docs = trovate.flatMap((x) => x.docs);
  const righe = nascondi(righeDaDocumenti(docs), eNascosto);
  const calcolo = calcolaBrema({ righe, tabelle });
  const doc = documentoBrema({
    calcolo,
    gare: trovate.map((x) => ({ id: x.id, dal: x.gara.dal ?? '', sedi: x.gara.sedi ?? [] })),
    nome: config.nome || trovate[0].gara.nome,
    adesso: comeData(adesso),
    tabelle,
  });
  await db.scrivi('brema/classifica', {
    ...doc, versione, tabelleNome: tabelle.nome, soglia: tabelle.soglia,
  });
  if (config.calcolato !== versione || (config.firmaNascosti ?? '') !== firmaNascosti) {
    await db.aggiorna('config/brema', { calcolato: versione, firmaNascosti });
  }
  esito.prestazioni = calcolo.prestazioni.length;
  esito.squadre = calcolo.squadre.M.length + calcolo.squadre.F.length;
  log(`Brema: ${trovate.length} gare, ${esito.prestazioni} prestazioni, ${esito.squadre} squadre (${docs.length + trovate.length} documenti letti).`);
  return esito;
}
