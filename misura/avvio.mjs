// Misura l'apertura di Cloro dal sito vero (senza accesso): da zero e con l'app già sul telefono,
// con rete e telefono rallentati come un telefono medio. Solo tempi e pesi, niente dati personali.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const INDIRIZZO = 'https://cloro.web.app/';
const PROFILI = [
  { nome: '4G', rtt: 80, giu: 9e6 / 8, su: 1.5e6 / 8, cpu: 4 },
  { nome: '3G buono', rtt: 150, giu: 1.6e6 / 8, su: 0.75e6 / 8, cpu: 4 },
];
const uscita = process.argv[2];
const esiti = [];

const iniziale = () => {
  Object.defineProperty(Navigator.prototype, 'standalone', { get: () => true, configurable: true });
  window.__lunghi = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lunghi.push([Math.round(e.startTime), Math.round(e.duration)]); })
      .observe({ type: 'longtask', buffered: true });
  } catch { /* niente */ }
};

const host = (u) => { try { const x = new URL(u); return x.host + x.pathname.replace(/\/[^/]*\.(js|css|woff2|png)$/, (m) => m).slice(0, 80); } catch { return u.slice(0, 80); } };

async function misura(context, profilo, etichetta, { nuovaPagina = true, pagina = null } = {}) {
  const page = nuovaPagina ? await context.newPage() : pagina;
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: profilo.rtt, downloadThroughput: profilo.giu, uploadThroughput: profilo.su,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profilo.cpu });
  const richieste = [];
  const suRichiesta = (r) => richieste.push({ u: r.url(), t: Date.now() });
  context.on('request', suRichiesta);
  const t0 = Date.now();
  if (nuovaPagina) await page.goto(INDIRIZZO, { waitUntil: 'commit' });
  else await page.reload({ waitUntil: 'commit' });
  let login = null;
  try {
    await page.waitForSelector('[data-azione="google"]', { timeout: 60000 });
    login = await page.evaluate(() => Math.round(performance.now()));
  } catch { /* non arrivato */ }
  const istantanea = await page.evaluate(() => document.documentElement.classList.contains('istantanea'));
  await page.waitForTimeout(10000);
  const dati = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const paint = Object.fromEntries(performance.getEntriesByType('paint').map((p) => [p.name, Math.round(p.startTime)]));
    const risorse = performance.getEntriesByType('resource').map((r) => ({
      n: r.name.split('?')[0], tipo: r.initiatorType, da: Math.round(r.startTime), a: Math.round(r.responseEnd),
      byte: r.transferSize, corpo: r.encodedBodySize, vero: r.decodedBodySize,
    }));
    return {
      nav: nav ? { risposta: Math.round(nav.responseEnd), dom: Math.round(nav.domContentLoadedEventEnd), carico: Math.round(nav.loadEventEnd), byte: nav.transferSize } : null,
      paint, risorse, lunghi: window.__lunghi,
    };
  });
  context.off('request', suRichiesta);
  const perHost = {};
  for (const r of richieste) { const h = new URL(r.u).host; perHost[h] = (perHost[h] ?? 0) + 1; }
  const lunghiTot = dati.lunghi.reduce((s, [, d]) => s + d, 0);
  esiti.push({
    profilo: profilo.nome, quale: etichetta, msTotali: Date.now() - t0, login, istantanea, ...dati, lunghiTot, richiestePerHost: perHost,
  });
  console.log(`${profilo.nome} · ${etichetta}: accesso pronto a ${login} ms; FCP ${dati.paint['first-contentful-paint']} ms; compiti lunghi ${dati.lunghi.length} (${lunghiTot} ms); richieste ${richieste.length}`);
  await cdp.detach().catch(() => {});
  return page;
}

const browser = await chromium.launch();
for (const profilo of PROFILI) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
  await context.addInitScript(iniziale);
  const p1 = await misura(context, profilo, 'prima volta');
  // Lascia finire il service worker (copia dell'app sul telefono).
  await p1.evaluate(async () => { try { await navigator.serviceWorker.ready; } catch { /* */ } });
  await p1.waitForTimeout(8000);
  await p1.close();
  const p2 = await misura(context, profilo, 'riapertura (app già sul telefono)');
  await p2.close();
  await misura(context, profilo, 'riapertura 2');
  await context.close();
}
await browser.close();
writeFileSync(`${uscita}/avvio.json`, JSON.stringify(esiti, null, 1));
