// Testi compressi (gzip, scritti in base64) che il controllore mette nel Realtime Database: lì le risposte
// non arrivano compresse, così una classifica pesa circa un quinto. Il telefono li apre con il suo
// DecompressionStream; i telefoni vecchi che non lo hanno usano la versione qui sotto (come "puff" di
// zlib, di Mark Adler: lenta ma piccola e corretta).

const MAXBIT = 15;
const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073,
  4097, 6145, 8193, 12289, 16385, 24577];
const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDINE = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Tabella di Huffman canonica dalle lunghezze dei codici. */
function costruisci(lunghezze) {
  const conta = new Uint16Array(MAXBIT + 1);
  for (const l of lunghezze) conta[l]++;
  conta[0] = 0;
  const posto = new Uint16Array(MAXBIT + 2);
  for (let l = 1; l <= MAXBIT; l++) posto[l + 1] = posto[l] + conta[l];
  const simboli = new Uint16Array(lunghezze.length);
  for (let s = 0; s < lunghezze.length; s++) if (lunghezze[s]) simboli[posto[lunghezze[s]]++] = s;
  return { conta, simboli };
}

let FISSA = null;
function tabelleFisse() {
  if (!FISSA) {
    const l = new Array(288);
    for (let s = 0; s < 144; s++) l[s] = 8;
    for (let s = 144; s < 256; s++) l[s] = 9;
    for (let s = 256; s < 280; s++) l[s] = 7;
    for (let s = 280; s < 288; s++) l[s] = 8;
    FISSA = { lung: costruisci(l), dist: costruisci(new Array(30).fill(5)) };
  }
  return FISSA;
}

/** DEFLATE grezzo (RFC 1951) da `dati` a partire da `inizio`. */
export function inflate(dati, inizio = 0) {
  let pos = inizio;
  let buf = 0;
  let nbit = 0;
  let out = new Uint8Array(Math.max(1024, (dati.length - inizio) * 4));
  let n = 0;
  const spazio = (k) => {
    if (n + k <= out.length) return;
    let m = out.length * 2;
    while (m < n + k) m *= 2;
    const nuovo = new Uint8Array(m);
    nuovo.set(out.subarray(0, n));
    out = nuovo;
  };
  const bits = (k) => {
    while (nbit < k) {
      if (pos >= dati.length) throw new Error('dati compressi incompleti');
      buf |= dati[pos++] << nbit;
      nbit += 8;
    }
    const v = buf & ((1 << k) - 1);
    buf >>>= k;
    nbit -= k;
    return v;
  };
  const decodifica = (t) => {
    let codice = 0;
    let primo = 0;
    let indice = 0;
    for (let l = 1; l <= MAXBIT; l++) {
      codice |= bits(1);
      const c = t.conta[l];
      if (codice - c < primo) return t.simboli[indice + (codice - primo)];
      indice += c;
      primo += c;
      primo <<= 1;
      codice <<= 1;
    }
    throw new Error('codice non valido');
  };
  const blocco = (lung, dist) => {
    for (;;) {
      let s = decodifica(lung);
      if (s < 256) {
        spazio(1);
        out[n++] = s;
      } else if (s === 256) {
        return;
      } else {
        s -= 257;
        if (s >= 29) throw new Error('lunghezza non valida');
        const len = LBASE[s] + bits(LEXT[s]);
        const d = decodifica(dist);
        if (d >= 30) throw new Error('distanza non valida');
        const distanza = DBASE[d] + bits(DEXT[d]);
        if (distanza > n) throw new Error('distanza troppo lunga');
        spazio(len);
        for (let i = 0; i < len; i++, n++) out[n] = out[n - distanza];
      }
    }
  };
  let ultimo = 0;
  while (!ultimo) {
    ultimo = bits(1);
    const tipo = bits(2);
    if (tipo === 0) {
      buf = 0;
      nbit = 0;
      if (pos + 4 > dati.length) throw new Error('dati compressi incompleti');
      const len = dati[pos] | (dati[pos + 1] << 8);
      const nlen = dati[pos + 2] | (dati[pos + 3] << 8);
      pos += 4;
      if (len !== (~nlen & 0xffff)) throw new Error('blocco non valido');
      if (pos + len > dati.length) throw new Error('dati compressi incompleti');
      spazio(len);
      out.set(dati.subarray(pos, pos + len), n);
      n += len;
      pos += len;
    } else if (tipo === 1) {
      const f = tabelleFisse();
      blocco(f.lung, f.dist);
    } else if (tipo === 2) {
      const nlung = bits(5) + 257;
      const ndist = bits(5) + 1;
      const ncod = bits(4) + 4;
      if (nlung > 286 || ndist > 30) throw new Error('blocco non valido');
      const l = new Array(19).fill(0);
      for (let i = 0; i < ncod; i++) l[ORDINE[i]] = bits(3);
      const codici = costruisci(l);
      const lunghezze = new Array(nlung + ndist).fill(0);
      for (let i = 0; i < nlung + ndist;) {
        const s = decodifica(codici);
        if (s < 16) {
          lunghezze[i++] = s;
        } else {
          let ripeti;
          let valore = 0;
          if (s === 16) {
            if (i === 0) throw new Error('ripetizione senza valore');
            valore = lunghezze[i - 1];
            ripeti = 3 + bits(2);
          } else if (s === 17) {
            ripeti = 3 + bits(3);
          } else {
            ripeti = 11 + bits(7);
          }
          if (i + ripeti > nlung + ndist) throw new Error('troppe lunghezze');
          while (ripeti--) lunghezze[i++] = valore;
        }
      }
      blocco(costruisci(lunghezze.slice(0, nlung)), costruisci(lunghezze.slice(nlung)));
    } else {
      throw new Error('tipo di blocco non valido');
    }
  }
  return out.subarray(0, n);
}

/** gzip (RFC 1952): salta l'intestazione e apre il contenuto. */
export function gunzip(dati) {
  if (dati[0] !== 0x1f || dati[1] !== 0x8b || dati[2] !== 8) throw new Error('non è gzip');
  const flag = dati[3];
  let pos = 10;
  if (flag & 4) pos += 2 + (dati[pos] | (dati[pos + 1] << 8));
  if (flag & 8) while (dati[pos++] !== 0);
  if (flag & 16) while (dati[pos++] !== 0);
  if (flag & 2) pos += 2;
  return inflate(dati, pos);
}

const daBase64 = (b64) => {
  const s = atob(b64);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
};

/** Testo compresso dal controllore (gzip in base64) → testo. */
export async function scomprimiTesto(b64) {
  const dati = daBase64(b64);
  if (typeof DecompressionStream === 'function') {
    try {
      const flusso = new Blob([dati]).stream().pipeThrough(new DecompressionStream('gzip'));
      return await new Response(flusso).text();
    } catch { /* si prova con quella qui sopra */ }
  }
  return new TextDecoder().decode(gunzip(dati));
}
