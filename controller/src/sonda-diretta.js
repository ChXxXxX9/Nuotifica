// Sonda della fonte delle gare in diretta: perché l'elenco risulta vuoto? Non scrive niente.
// Nei log solo numeri; risposte e intestazioni escono solo cifrate.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { leggiFonti, USER_AGENT } from './fonti.js';
import { leggiElenco, leggiRisultati } from './live.js';
import { leggiAccountServizio, creaGestoreToken, creaClientGoogle } from './google.js';
import { creaFirestore } from './firestore.js';

const esegui = promisify(execFile);
const cartella = process.argv[2] ?? 'esiti';
mkdirSync(cartella, { recursive: true });

async function prova(url, nome, ua = USER_AGENT) {
  const args = ['-sS', '--compressed', '--max-time', '30', '-A', ua, '-D', '-', '-w', '\n%{http_code} %{time_total}', '--http2', url];
  try {
    const { stdout } = await esegui('curl', args, { maxBuffer: 64 * 1024 * 1024 });
    const a = stdout.lastIndexOf('\n');
    const [stato, tempo] = stdout.slice(a + 1).split(' ');
    const resto = stdout.slice(0, a);
    const fine = resto.indexOf('\r\n\r\n');
    const intestazioni = resto.slice(0, fine);
    const corpo = resto.slice(fine + 4);
    writeFileSync(join(cartella, `${nome}.txt`), `${intestazioni}\n\n${corpo}`);
    return { stato: Number(stato), tempo: Number(tempo), byte: corpo.length, corpo };
  } catch (e) {
    return { errore: `curl ${e.code ?? ''}` };
  }
}

const fonti = leggiFonti();
const esito = {};
const elenco = await prova(fonti.live, 'elenco');
esito.elenco = {
  stato: elenco.stato, byte: elenco.byte, tempo: elenco.tempo, errore: elenco.errore,
  voci: elenco.corpo ? leggiElenco(elenco.corpo).length : null,
  dataIdGare: elenco.corpo ? (elenco.corpo.match(/data-id-gare/gi) ?? []).length : null,
  nomePool: elenco.corpo ? (elenco.corpo.match(/nome-pool/gi) ?? []).length : null,
};
// Lo stesso con un browser normale, per capire se la risposta cambia con chi la chiede.
const browser = await prova(fonti.live, 'elenco-browser', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36');
esito.elencoBrowser = {
  stato: browser.stato, byte: browser.byte, voci: browser.corpo ? leggiElenco(browser.corpo).length : null,
  dataIdGare: browser.corpo ? (browser.corpo.match(/data-id-gare/gi) ?? []).length : null,
};
// Le sedi che il controllore conosceva oggi (meta/live): rispondono ancora?
try {
  const account = leggiAccountServizio(process.env.FIREBASE_SERVICE_ACCOUNT);
  const db = creaFirestore(creaClientGoogle(creaGestoreToken(account)), account.project_id);
  const stato = (await db.leggi('meta/live')) ?? {};
  const oggi = new Date().toISOString().slice(0, 10);
  const sedi = Object.entries(stato.sedi ?? {}).filter(([, x]) => String(x.letto ?? x.agg ?? '').startsWith(oggi) || true)
    .sort((a, b) => String(b[1].letto ?? b[1].agg ?? '').localeCompare(String(a[1].letto ?? a[1].agg ?? ''))).slice(0, 6);
  esito.sedi = [];
  for (const [i, [sede, x]] of sedi.entries()) {
    const r = await prova(fonti.liveGara + sede, `sede-${i}`);
    let righe = null;
    try { righe = r.corpo ? leggiRisultati(r.corpo).length : null; } catch (e) { righe = `non leggibili: ${e.message}`; }
    esito.sedi.push({
      n: i, stato: r.stato, byte: r.byte, righe, ultimaLettura: x.letto ?? x.agg ?? null, chiavi: Object.keys(x),
    });
  }
  esito.gare = Object.entries(stato.gare ?? {}).map(([id, g]) => ({ dal: g.dal, al: g.al, sedi: (g.sedi ?? []).length, chiavi: Object.keys(g) })).slice(-6);
} catch (e) {
  esito.erroreStato = e.message;
}
writeFileSync(join(cartella, 'esito.json'), JSON.stringify(esito, null, 1));
const riassunto = `elenco ${esito.elenco.stato} (${esito.elenco.byte} byte, ${esito.elenco.voci} voci, data-id-gare ${esito.elenco.dataIdGare}); browser ${esito.elencoBrowser.stato} (${esito.elencoBrowser.voci} voci); sedi ${(esito.sedi ?? []).map((s) => `${s.stato}/${s.righe}`).join(' ')}`;
console.log(`::notice title=Sonda diretta::${riassunto}`);
