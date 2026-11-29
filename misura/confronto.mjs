// Confronto dell'apertura tra la versione pubblicata (prima) e quella nuova (dopo), come sul sito vero:
// le pagine di cloro.web.app arrivano dalle due cartelle locali, tutto il resto (Firebase, App Check,
// reCAPTCHA, la finestra di Google) dalla rete vera. Telefono e rete rallentati. Senza accesso: "con copia"
// simula chi è entrato (copia sul telefono) finché Firebase non dice che non c'è nessuno.
import { chromium, webkit } from 'playwright';
import { readFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';

const [cartellaPrima, cartellaDopo, uscita, fileScomprimi] = process.argv.slice(2);
const SITO = 'https://cloro.web.app';
const TIPI = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml',
};
const esiti = [];
const log = (...x) => console.log(...x);
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const COPIA = JSON.stringify({
  v: 3,
  utente: { uid: 'prova-misura', email: null, nome: 'Prova', verificata: true, conGoogle: true },
  profilo: { settori: [], gruppi: [], tipi: [], seguiti: [], squadre: [], pushOn: false, tokens: [], accettato: { v: '2026-11-18', eta: true } },
  posts: [], statoSito: null, gare: [], seguitiDati: [],
});
const iniziale = (copia) => {
  Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });
  try {
    localStorage.setItem('nuotifica.benvenuto-cloro', 'true');
    localStorage.removeItem('nuotifica.istantanea');
    if (copia) localStorage.setItem('nuotifica.copia', copia);
  } catch { /* */ }
};

async function nuovoContesto(browserType, cartella, copia) {
  const browser = await browserType.launch();
  const chromiumQui = browserType === chromium;
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: chromiumQui, hasTouch: true, userAgent: chromiumQui ? UA : undefined, serviceWorkers: 'block',
  });
  await context.addInitScript(iniziale, copia);
  await context.route(`${SITO}/**`, async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p.startsWith('/__/')) return route.continue();
    try {
      const file = p === '/' ? 'index.html' : p.slice(1);
      const corpo = await readFile(join(cartella, file));
      return route.fulfill({ status: 200, body: corpo, headers: { 'content-type': TIPI[extname(file)] ?? 'application/octet-stream' } });
    } catch {
      return route.fulfill({ status: 404, body: 'no' });
    }
  });
  return { browser, context };
}

async function apri(context, { cpu = 4, rete = true } = {}) {
  const page = await context.newPage();
  const richieste = [];
  page.on('request', (r) => richieste.push(r.url()));
  if (context.browser()?.browserType().name() === 'chromium') {
    const cdp = await context.newCDPSession(page);
    if (rete) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 80, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  }
  await page.goto(`${SITO}/`, { waitUntil: 'commit' });
  let login = null;
  try {
    await page.waitForSelector('[data-azione="google"]', { timeout: 30000 });
    login = await page.evaluate(() => Math.round(performance.now()));
  } catch { /* */ }
  await page.waitForTimeout(300);
  const marca = await page.evaluate(() => Math.round(performance.getEntriesByName('cloro:accesso')[0]?.startTime ?? -1));
  const google = richieste.filter((u) => /apis\.google\.com|\/__\/auth\/iframe/.test(u)).length;
  return { page, login, marca, google };
}

async function scenario(nome, cartella, { copia = null, volte = 5 } = {}) {
  const { browser, context } = await nuovoContesto(chromium, cartella, copia);
  // Una prima apertura per riempire la memoria del browser (come chi ha già usato l'app).
  const prima = await apri(context, { rete: false, cpu: 1 });
  await prima.page.waitForTimeout(3000);
  await prima.page.close();
  const tempi = [];
  for (let i = 0; i < volte; i++) {
    const x = await apri(context);
    tempi.push({ login: x.login, accesso: x.marca, google: x.google });
    await x.page.close();
  }
  await browser.close();
  const media = (k) => Math.round(tempi.map((t) => t[k]).filter((v) => v > 0).sort((a, b) => a - b)[Math.floor(tempi.length / 2)] ?? -1);
  esiti.push({ nome, tempi, medianaAccesso: media('accesso'), medianaLogin: media('login') });
  log(`${nome}: accesso pronto (mediana) ${media('accesso')} ms, pagina di accesso ${media('login')} ms · ${tempi.map((t) => `${t.accesso}/${t.login}${t.google ? ' g' : ''}`).join(' ')}`);
}

async function tastoGoogle(nome, browserType, cartella, copia) {
  const { browser, context } = await nuovoContesto(browserType, cartella, copia);
  const y = await apri(context, { rete: false, cpu: 1 });
  let finestra = 'pagina di accesso non arrivata';
  if (y.login) {
    await y.page.check('[data-eta]').catch(() => {});
    const attesa = context.waitForEvent('page', { timeout: 8000 }).catch(() => null);
    await y.page.click('[data-azione="google"]').catch(() => {});
    const p = await attesa;
    if (p) {
      await p.waitForLoadState('domcontentloaded', { timeout: 8000 }).catch(() => {});
      finestra = `finestra aperta (${new URL(p.url()).host})`;
    } else {
      await y.page.waitForTimeout(1500);
      finestra = `nessuna finestra; errore: ${await y.page.$eval('[data-errore-google]', (x) => (x.hidden ? 'nessuno' : x.textContent)).catch(() => '?')}; indirizzo: ${new URL(y.page.url()).host}`;
    }
  }
  await browser.close();
  esiti.push({ nome, finestra });
  log(`${nome}: ${finestra}`);
}

for (const [nome, cartella] of [['prima', cartellaPrima], ['dopo', cartellaDopo]]) {
  await scenario(`${nome} · chi è entrato (con copia)`, cartella, { copia: COPIA });
  await scenario(`${nome} · chi non è entrato`, cartella);
}
for (const [nome, cartella] of [['prima', cartellaPrima], ['dopo', cartellaDopo]]) {
  for (const [nb, b] of [['Chromium', chromium], ['WebKit', webkit]]) {
    await tastoGoogle(`${nome} · tasto Google, chi non è entrato (${nb})`, b, cartella, null);
    await tastoGoogle(`${nome} · tasto Google, dopo una copia scaduta (${nb})`, b, cartella, COPIA);
  }
}
// Classifiche compresse: si aprono uguali in Chromium e WebKit (con DecompressionStream e con il ripiego)?
{
  const zlib = await import('node:zlib');
  const testo = Array.from({ length: 8000 }, (_, i) => `rossi-mario-${i}|Mario Rossì ${i}|2010|Società Nuoto Città ${i % 50}|${60000 + i}|2026-11-08`).join('~');
  const doc = JSON.stringify({ righe: testo, b: { 'rossi-mario-1': 3 }, p: { 'rossi-mario-1': 2 }, bd: 'x', parziale: false });
  const z = zlib.gzipSync(Buffer.from(doc), { level: 9 }).toString('base64');
  const codice = await readFile(fileScomprimi);
  for (const [nb, b] of [['Chromium', chromium], ['WebKit', webkit]]) {
    const browser = await b.launch();
    const context = await browser.newContext();
    await context.route(`${SITO}/**`, (route) => (new URL(route.request().url()).pathname === '/prova-scomprimi.js'
      ? route.fulfill({ status: 200, body: codice, headers: { 'content-type': 'text/javascript' } })
      : route.fulfill({ status: 200, body: '<!doctype html><title>x</title>', headers: { 'content-type': 'text/html' } })));
    const page = await context.newPage();
    await page.goto(`${SITO}/`);
    const r = await page.evaluate(async ({ z, atteso }) => {
      const m = await import('/prova-scomprimi.js');
      const a = await m.scomprimiTesto(z);
      const salva = window.DecompressionStream;
      window.DecompressionStream = undefined;
      const b = await m.scomprimiTesto(z);
      window.DecompressionStream = salva;
      return { nativo: a === atteso, ripiego: b === atteso, conDecompressionStream: typeof salva === 'function' };
    }, { z, atteso: doc }).catch((e) => ({ errore: e.message }));
    await browser.close();
    esiti.push({ nome: `scomprimi (${nb})`, ...r });
    log(`scomprimi (${nb}): ${JSON.stringify(r)}`);
  }
}
writeFileSync(`${uscita}/confronto.json`, JSON.stringify(esiti, null, 1));
