// Lettura dei codici GS1 (GS1-128 e GS1 DataMatrix).
// Un codice GS1 è una sequenza di "Application Identifier" (AI): un prefisso numerico
// che dice cosa segue. Quelli che ci interessano:
//   (00) SSCC del bancale       (01)/(02) GTIN del prodotto
//   (10) lotto                  (11) data di produzione
//   (15) da consumarsi pref.    (17) da consumare entro (scadenza)
//   (310n) peso netto in kg con n decimali   (37) numero di pezzi
// Il file non dipende dal browser: si può provare anche con Node (vedi test/).

const AI_LUNGHEZZA_FISSA = {
  '00': 18, '01': 14, '02': 14, '11': 6, '12': 6, '13': 6, '15': 6, '16': 6, '17': 6, '20': 2,
};
const AI_VARIABILI = new Set(['10', '21', '22', '30', '37', '90', '91', '92', '93', '94', '95', '96', '97', '98', '99']);
const GS = '\u001d';

// Controlla la cifra di controllo di un GTIN (8, 12, 13 o 14 cifre).
export function gtinValido(codice) {
  if (!/^\d{8}$|^\d{12,14}$/.test(codice)) return false;
  const cifre = codice.split('').map(Number);
  const controllo = cifre.pop();
  let somma = 0;
  cifre.reverse().forEach((c, i) => { somma += c * (i % 2 === 0 ? 3 : 1); });
  return (10 - (somma % 10)) % 10 === controllo;
}

// AAMMGG -> "AAAA-MM-GG". Se il giorno è 00 vale l'ultimo giorno del mese (regola GS1).
export function dataGS1(aammgg) {
  if (!/^\d{6}$/.test(aammgg)) return null;
  const anno = 2000 + Number(aammgg.slice(0, 2));
  const mese = Number(aammgg.slice(2, 4));
  let giorno = Number(aammgg.slice(4, 6));
  if (mese < 1 || mese > 12) return null;
  const ultimo = new Date(Date.UTC(anno, mese, 0)).getUTCDate();
  if (giorno === 0) giorno = ultimo;
  if (giorno > ultimo) return null;
  return `${anno}-${String(mese).padStart(2, '0')}-${String(giorno).padStart(2, '0')}`;
}

// Testo con le parentesi, come stampato sotto il codice: "(01)0800...(15)280222(10)ABC"
function leggiConParentesi(testo) {
  const campi = {};
  const re = /\((\d{2,4})\)([^(]*)/g;
  let m;
  while ((m = re.exec(testo)) !== null) campi[m[1]] = m[2].trim();
  return Object.keys(campi).length ? campi : null;
}

// Testo "grezzo" senza parentesi: "0108000430919721152611251 0L26C295".
// Funziona solo se i campi variabili sono separati dal carattere GS o stanno in fondo.
function leggiGrezzo(testo) {
  let s = testo.replace(/^\]C1|^\]d2|^\]Q3|^\]e0/, '');
  const campi = {};
  let i = 0;
  while (i < s.length) {
    if (s[i] === GS) { i++; continue; }
    const due = s.slice(i, i + 2);
    const quattro = s.slice(i, i + 4);
    if (/^3[1-6]\d\d$/.test(quattro)) {
      const valore = s.slice(i + 4, i + 10);
      if (!/^\d{6}$/.test(valore)) return null;
      campi[quattro] = valore;
      i += 10;
    } else if (AI_LUNGHEZZA_FISSA[due]) {
      const lunghezza = AI_LUNGHEZZA_FISSA[due];
      const valore = s.slice(i + 2, i + 2 + lunghezza);
      if (valore.length !== lunghezza || !/^\d+$/.test(valore)) return null;
      campi[due] = valore;
      i += 2 + lunghezza;
    } else if (AI_VARIABILI.has(due)) {
      const fine = s.indexOf(GS, i + 2);
      const valore = s.slice(i + 2, fine === -1 ? s.length : fine);
      if (!valore) return null;
      campi[due] = valore;
      i = fine === -1 ? s.length : fine + 1;
    } else {
      return null; // AI sconosciuto: meglio non indovinare
    }
  }
  return Object.keys(campi).length ? campi : null;
}

// Restituisce i dati utili, oppure null se il testo non è un codice GS1 riconoscibile.
export function leggiGS1(testo) {
  if (!testo || typeof testo !== 'string') return null;
  const t = testo.trim();
  const campi = t.startsWith('(') ? leggiConParentesi(t) : leggiGrezzo(t);
  if (!campi) return null;

  const gtin = campi['01'] || campi['02'] || null;
  // Per il testo grezzo pretendiamo un GTIN valido: evita di scambiare per GS1 un codice qualsiasi.
  if (!t.startsWith('(') && !(gtin && gtinValido(gtin)) && !campi['00']) return null;

  let pesoKg = null;
  const aiPeso = Object.keys(campi).find((k) => /^310\d$/.test(k));
  if (aiPeso) pesoKg = Number(campi[aiPeso]) / 10 ** Number(aiPeso[3]);

  const risultato = {
    campi,
    gtin,
    sscc: campi['00'] || null,
    lotto: campi['10'] || null,
    scadenza: dataGS1(campi['17'] || '') || dataGS1(campi['15'] || ''),
    tipoScadenza: campi['17'] ? 'scadenza' : campi['15'] ? 'tmc' : null,
    dataProduzione: dataGS1(campi['11'] || ''),
    pesoKg,
    pezzi: campi['37'] ? Number(campi['37']) : campi['30'] ? Number(campi['30']) : null,
  };
  // Un codice che contiene solo l'SSCC del bancale non dice nulla sul prodotto.
  const utile = risultato.gtin || risultato.lotto || risultato.scadenza;
  return utile ? risultato : null;
}

// Riassunto leggibile, da passare all'IA come aiuto.
export function descriviGS1(dati) {
  if (!dati) return '';
  const parti = [];
  if (dati.gtin) parti.push(`GTIN ${dati.gtin}`);
  if (dati.lotto) parti.push(`lotto ${dati.lotto}`);
  if (dati.scadenza) parti.push(`${dati.tipoScadenza === 'tmc' ? 'da consumarsi preferibilmente entro' : 'scadenza'} ${dati.scadenza}`);
  if (dati.pesoKg != null) parti.push(`peso netto ${dati.pesoKg} kg`);
  if (dati.pezzi != null) parti.push(`pezzi ${dati.pezzi}`);
  return parti.join(', ');
}
