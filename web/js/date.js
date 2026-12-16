// Date in formato "AAAA-MM-GG" (come nel database) e conversioni per mostrarle in italiano.

const pad = (n) => String(n).padStart(2, '0');

export function isoDaData(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function oggi() {
  return isoDaData(new Date());
}

export function dataDaIso(iso) {
  const [a, m, g] = iso.split('-').map(Number);
  return new Date(a, m - 1, g);
}

export function aggiungiGiorni(iso, giorni) {
  const d = dataDaIso(iso);
  d.setDate(d.getDate() + giorni);
  return isoDaData(d);
}

export function isoValida(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = dataDaIso(iso);
  return isoDaData(d) === iso;
}

// "2026-12-16" -> "16/12/2026"
export function breve(iso) {
  if (!iso) return '';
  const [a, m, g] = iso.split('-');
  return `${g}/${m}/${a}`;
}

// "2026-12-16" -> "mercoledì 16 dicembre"
export function lunga(iso, conAnno = false) {
  const opz = { weekday: 'long', day: 'numeric', month: 'long' };
  if (conAnno) opz.year = 'numeric';
  return dataDaIso(iso).toLocaleDateString('it-IT', opz);
}

export function nomeMese(iso) {
  return dataDaIso(iso).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
}

export function giorniTra(daIso, aIso) {
  return Math.round((dataDaIso(aIso) - dataDaIso(daIso)) / 86400000);
}

// Stato della scadenza rispetto al giorno di arrivo.
export function statoScadenza(scadenza, dataArrivo) {
  if (!scadenza) return null;
  const giorni = giorniTra(dataArrivo, scadenza);
  if (giorni < 0) return 'scaduto';
  if (giorni <= 3) return 'vicina';
  return 'ok';
}

// Prima e ultima data della griglia del calendario (settimane da lunedì a domenica).
export function grigliaMese(isoNelMese) {
  const d = dataDaIso(isoNelMese);
  const primo = new Date(d.getFullYear(), d.getMonth(), 1);
  const ultimo = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  const inizio = new Date(primo);
  inizio.setDate(primo.getDate() - ((primo.getDay() + 6) % 7));
  const fine = new Date(ultimo);
  fine.setDate(ultimo.getDate() + (6 - ((ultimo.getDay() + 6) % 7)));
  const giorni = [];
  for (const g = new Date(inizio); g <= fine; g.setDate(g.getDate() + 1)) giorni.push(isoDaData(g));
  return { giorni, mese: d.getMonth(), primo: isoDaData(primo), ultimo: isoDaData(ultimo) };
}
