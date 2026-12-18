// Indagine (una tantum): come sono fatte le voci dell'elenco delle gare (regione, luogo, nazionali), per
// scegliere il filtro per regione nella sezione Gare. 3 letture di Firestore. Nei log solo numeri; esiti cifrati.
import { writeFileSync, mkdirSync } from 'node:fs';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from '../controller/src/google.js';
import { creaFirestore } from '../controller/src/firestore.js';

const uscita = process.argv[2] ?? 'esiti';
mkdirSync(uscita, { recursive: true });
const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
const db = creaFirestore(creaClientGoogle(creaGestoreToken(account)), account.project_id);

const [italia, diretta, stato] = await Promise.all([db.leggi('meta/gare-italia'), db.leggi('meta/gare-diretta'), db.leggi('meta/italia')]);
const conta = (xs, f) => xs.reduce((m, x) => { const k = f(x) ?? '(manca)'; m[k] = (m[k] ?? 0) + 1; return m; }, {});
const gi = italia?.gare ?? [];
const gd = diretta?.gare ?? [];
const cal = Object.values(stato?.gare ?? {});
const prov = (l) => String(l ?? '').match(/\(([A-Z]{2})\)/)?.[1] ?? null;
const esito = {
  italia: { n: gi.length, regioni: conta(gi, (g) => g.regione), chiavi: [...new Set(gi.flatMap((g) => Object.keys(g)))] },
  diretta: { n: gd.length, regioni: conta(gd, (g) => g.regione), chiavi: [...new Set(gd.flatMap((g) => Object.keys(g)))] },
  calendario: {
    n: cal.length,
    chiavi: [...new Set(cal.flatMap((g) => Object.keys(g)))],
    regioni: conta(cal, (g) => g.regione),
    federale: conta(cal, (g) => String(Boolean(g.federale))),
    conProvincia: cal.filter((g) => prov(g.luogo)).length,
    province: conta(cal, (g) => prov(g.luogo)),
    senzaRegioneLuoghi: cal.filter((g) => !g.regione).slice(0, 60).map((g) => [g.dal, g.nome, g.luogo, g.federale]),
    nazionali: cal.filter((g) => /italian|assolut|criteria|nazional|brema|giovanil|categoria|trofeo|coppa|meeting|grand prix|settecolli/i.test(g.nome))
      .map((g) => [g.dal, g.nome, g.luogo, g.regione ?? null, g.federale, g.comitato ?? null]),
    regioniStrane: cal.filter((g) => g.regione && !/^(piemonte|valle d'aosta|lombardia|veneto|friuli|liguria|emilia|toscana|umbria|marche|lazio|abruzzo|molise|campania|puglia|basilicata|calabria|sicilia|sardegna|trentino|bolzano|trento|alto adige)/i.test(g.regione))
      .map((g) => [g.dal, g.nome, g.luogo, g.regione, g.federale]),
    esempiLuogo: cal.slice(0, 40).map((g) => g.luogo),
  },
  direttaVoci: gd.map((g) => [g.dal, g.nome, g.luogo, g.regione, g.fonte]),
};
writeFileSync(`${uscita}/gare-regioni.json`, JSON.stringify(esito, null, 1));
console.log(`Elenco Italia: ${gi.length} gare, ${gi.filter((g) => !g.regione).length} senza regione. Diretta: ${gd.length}. Calendario: ${cal.length}, con provincia nel luogo ${esito.calendario.conProvincia}. Letture: ${db.conta.letture}.`);
