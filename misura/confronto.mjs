// Confronto dell'apertura tra la versione pubblicata (prima) e quella nuova (dopo), servite in locale
// con il Firebase vero (senza accesso). Telefono e rete rallentati. Solo tempi, niente dati personali.
import { chromium, webkit } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';

const [cartellaPrima, cartellaDopo, uscita] = process.argv.slice(2);
const TIPI = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml',
};
function servi(cartella, porta) {
  return new Promise((ok) => {
    const s = createServer(async (req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      try {
        const corpo = await readFile(join(cartella, p));
        res.writeHead(200, { 'content-type': TIPI[extname(p)] ?? 'application/octet-stream', 'cache-control': p === '/sw.js' ? 'no-cache' : 'max-age=3600' });
        res.end(corpo);
      } catch {
        res.writeHead(404);
        res.end('no');
      }
    });
    s.listen(porta, () => ok(s));
  });
}

const esiti = [];
const log = (...x) => { console.log(...x); };
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const COPIA = {
  v: 3,
  utente: { uid: 'prova-misura', email: null, nome: 'Prova', verificata: true, conGoogle: true },
  profilo: { settori: [], gruppi: [], tipi: [], seguiti: [], squadre: [], pushOn: false, tokens: [], accettato: { v: '2026-11-18', eta: true } },
  posts: [], statoSito: null, gare: [], seguitiDati: [],
};
const iniziale = (copia) => {
  Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });
  try {
    localStorage.setItem('nuotifica.benvenuto-cloro', 'true');
    if (copia) localStorage.setItem('nuotifica.copia', copia);
  } catch { /* */ }
};

async function apri(context, indirizzo, { cpu = 4, rete = true } = {}) {
  const page = await context.newPage();
  const richieste = [];
  page.on('request', (r) => richieste.push(r.url()));
  if (context.browser()?.browserType().name() === 'chromium') {
    const cdp = await context.newCDPSession(page);
    if (rete) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 80, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  }
  await page.goto(indirizzo, { waitUntil: 'commit' });
  let login = null;
  try {
    await page.waitForSelector('[data-azione="google"]', { timeout: 30000 });
    login = await page.evaluate(() => Math.round(performance.now()));
  } catch { /* */ }
  const marca = await page.evaluate(() => Math.round(performance.getEntriesByName('cloro:accesso')[0]?.startTime ?? -1));
  const google = richieste.filter((u) => /apis\.google\.com|\/__\/auth\/iframe/.test(u)).length;
  return { page, login, marca, googlePrimaDelLogin: google, richieste };
}

async function scenario(nome, base, browserType, { copia = null } = {}) {
  const browser = await browserType.launch();
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: browserType === chromium, hasTouch: true, userAgent: browserType === chromium ? UA : undefined });
  await context.addInitScript(iniziale, copia ? JSON.stringify(copia) : null);
  // Prima apertura: si installa la copia dell'app (service worker), poi si misura la riapertura 3 volte.
  const prima = await apri(context, base, { rete: false, cpu: 1 });
  await prima.page.evaluate(async () => { try { await navigator.serviceWorker.ready; } catch { /* */ } });
  await prima.page.waitForTimeout(4000);
  await prima.page.close();
  const tempi = [];
  for (let i = 0; i < 3; i++) {
    const x = await apri(context, base);
    tempi.push({ login: x.login, accesso: x.marca, google: x.googlePrimaDelLogin });
    await x.page.close();
  }
  // Tasto "Continua con Google": deve aprire la finestra subito.
  const y = await apri(context, base, { rete: false, cpu: 1 });
  let finestra = null;
  if (y.login) {
    await y.page.waitForTimeout(300);
    await y.page.check('[data-eta]').catch(() => {});
    const attesa = context.waitForEvent('page', { timeout: 6000 }).catch(() => null);
    await y.page.click('[data-azione="google"]').catch(() => {});
    const p = await attesa;
    if (p) {
      await p.waitForLoadState('domcontentloaded', { timeout: 6000 }).catch(() => {});
      finestra = new URL(p.url()).host || p.url().slice(0, 40);
    } else {
      finestra = (await y.page.$eval('[data-errore-google]', (x) => x.hidden ? 'nessuna finestra' : x.textContent).catch(() => 'nessuna finestra')).slice(0, 120);
    }
  }
  await browser.close();
  const r = { nome, tempi, finestra };
  esiti.push(r);
  log(`${nome}: ${tempi.map((t) => `login ${t.login} ms (accesso ${t.accesso}, google ${t.google})`).join(' · ')} · tasto Google: ${finestra}`);
}

const sPrima = await servi(cartellaPrima, 8081);
const sDopo = await servi(cartellaDopo, 8082);
for (const [nome, base] of [['prima', 'http://localhost:8081/'], ['dopo', 'http://localhost:8082/']]) {
  await scenario(`${nome} · uscito (Chromium)`, base, chromium);
  await scenario(`${nome} · con copia di chi è entrato (Chromium)`, base, chromium, { copia: COPIA });
  await scenario(`${nome} · uscito (WebKit)`, base, webkit);
  await scenario(`${nome} · con copia (WebKit)`, base, webkit, { copia: COPIA });
}
sPrima.close();
sDopo.close();

// I nomi interni di Firebase che usa la versione nuova ci sono davvero nel file di Firebase?
const auth = await (await fetch('https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js')).text();
const nomi = ['_shouldInitProactively', '_initialize', 'authStateReady', 'browserPopupRedirectResolver', 'initializeAuth', 'indexedDBLocalPersistence', 'browserSessionPersistence'];
const trovati = Object.fromEntries(nomi.map((n) => [n, auth.split(n).length - 1]));
log('nomi in firebase-auth.js:', JSON.stringify(trovati));
esiti.push({ nomi: trovati });
writeFileSync(`${uscita}/confronto.json`, JSON.stringify(esiti, null, 1));
