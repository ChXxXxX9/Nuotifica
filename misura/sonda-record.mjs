// Sonda delle liste dei record (solo lettura, non scrive niente in Firebase).
// Gli indirizzi arrivano dal secret FONTI_RECORD (JSON): "indice" = una pagina con il menu delle liste,
// "prove" = altri indirizzi da guardare. Nei log solo numeri; pagine e tabelle escono solo cifrate.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scarica } from '../controller/src/fonti.js';

const cartella = process.argv[2] ?? 'esiti';
mkdirSync(cartella, { recursive: true });
const scrivi = (nome, testo) => writeFileSync(join(cartella, nome), testo);
let fonti;
try { fonti = JSON.parse(process.env.FONTI_RECORD || 'null'); } catch { fonti = null; }
if (!fonti?.indice) {
  scrivi('record.txt', 'FONTI_RECORD mancante o senza "indice"\n');
  console.log('FONTI_RECORD mancante: niente da provare.');
  process.exit(0);
}
const pulisci = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'")
  .replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
function tabelle(html) {
  return [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map((t) => [...t[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)]
    .map((r) => [...r[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => pulisci(c[1]))));
}
const riassunto = [];
const indice = await scarica(fonti.indice).catch((e) => { riassunto.push(`indice: ${e.message}`); return ''; });
scrivi('indice.html', indice);
const base = new URL(fonti.indice);
const cartellaListe = base.pathname.split('/').slice(0, -2).join('/') + '/';
const liste = new Map();
for (const m of indice.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
  const url = new URL(m[1], base);
  if (url.host !== base.host || !url.pathname.startsWith(cartellaListe) || !url.pathname.endsWith('.html')) continue;
  const gruppo = url.pathname.slice(cartellaListe.length).split('/')[0];
  liste.set(url.href, { gruppo, testo: pulisci(m[2]) });
}
riassunto.push(`liste nel menu: ${liste.size}`);
const tutte = [];
let i = 0;
for (const [url, l] of liste) {
  i++;
  // eslint-disable-next-line no-await-in-loop
  const html = await scarica(url).catch(() => null);
  if (!html) { riassunto.push(`lista ${i}: non letta`); continue; }
  scrivi(`lista-${i}.html`, html);
  const t = tabelle(html);
  tutte.push({ i, gruppo: l.gruppo, testo: l.testo, titolo: pulisci(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? ''), tabelle: t });
  riassunto.push(`lista ${i}: ${t.length} tabelle, ${t.reduce((n, x) => n + x.length, 0)} righe`);
  // eslint-disable-next-line no-await-in-loop
  await new Promise((ok) => { setTimeout(ok, 800); });
}
scrivi('liste.json', JSON.stringify(tutte, null, 1));
for (const [j, url] of (fonti.prove ?? []).entries()) {
  // eslint-disable-next-line no-await-in-loop
  const corpo = await scarica(url).catch((e) => `ERRORE ${e.message}`);
  scrivi(`prova-${j + 1}.txt`, corpo);
  riassunto.push(`prova ${j + 1}: ${corpo.length} caratteri`);
  // Script della pagina (stesso sito) e quelli dei "widget" nominati in data-script: dove prendono i dati?
  const pagina = new URL(url);
  const script = new Set([...corpo.matchAll(/<script[^>]+src="([^"]+)"/gi)].map((m) => new URL(m[1], pagina))
    .filter((u) => u.host === pagina.host).map((u) => u.href));
  const comune = [...script].find((u) => /\/widgets\/[^/]+\.js/.test(u));
  if (comune) {
    for (const m of corpo.matchAll(/data-script="([^"]+)"/gi)) {
      for (const nome of m[1].split(',')) script.add(comune.replace(/[^/]+\.js(\?.*)?$/, `${nome.trim()}.min.js`));
    }
  }
  const trovati = [];
  let k = 0;
  for (const s of script) {
    k++;
    // eslint-disable-next-line no-await-in-loop
    const js = await scarica(s, { tentativi: 1 }).catch(() => '');
    scrivi(`prova-${j + 1}-script-${k}.txt`, `${s}\n\n${js}`);
    for (const x of js.matchAll(/["'`]([^"'`\s]{0,200}record[^"'`\s]{0,200})["'`]/gi)) trovati.push(`${k}: ${x[1]}`);
    for (const x of js.matchAll(/["'`](https?:\/\/[^"'`\s]{3,200})["'`]/gi)) trovati.push(`${k}: ${x[1]}`);
  }
  scrivi(`prova-${j + 1}-trovati.txt`, [...new Set(trovati)].join('\n'));
  riassunto.push(`prova ${j + 1}: ${script.size} script, ${trovati.length} stringhe`);
}
for (const [j, x] of (fonti.json ?? []).entries()) {
  // eslint-disable-next-line no-await-in-loop
  const corpo = await scarica(x.url).catch((e) => `ERRORE ${e.message}`);
  scrivi(`json-${j + 1}-${x.tipo}-${x.sx}-${x.v}.txt`, corpo);
  let n = '?';
  try { n = JSON.parse(corpo)?.records?.length ?? 0; } catch { /* non è JSON */ }
  riassunto.push(`json ${j + 1}: ${corpo.length} caratteri, ${n} record`);
}
scrivi('record.txt', `${riassunto.join('\n')}\n`);
console.log(`Liste: ${liste.size}; prove: ${(fonti.prove ?? []).length}.`);
