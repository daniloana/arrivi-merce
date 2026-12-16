// Unisce la risposta dell'IA con il codice GS1 letto dal telefono.
// Senza dipendenze dal browser: si prova anche con Node (test/unione.test.mjs).
import { isoValida } from './date.js';

const normalizza = (s) => (s || '').toString().toUpperCase().replace(/[^A-Z0-9]/g, '');

// Il codice GS1 letto dal telefono è esatto: vince sui dati dell'IA quando non coincidono.
export function unisciRisultati(ia, gs1) {
  const d = {
    prodotto: ia.prodotto || '',
    fornitore: ia.fornitore || null,
    lotto: ia.lotto || null,
    lotto_alternativo: ia.lotto_alternativo || null,
    scadenza: isoValida(ia.scadenza) ? ia.scadenza : null,
    scadenza_testo: ia.scadenza_testo || null,
    peso_kg: typeof ia.peso_kg === 'number' ? ia.peso_kg : null,
    confezione: ia.confezione || null,
    gtin: ia.gtin || null,
    note: ia.note || null,
    letto_da: ['gs1', 'codice_semplice', 'testo'].includes(ia.letto_da) ? ia.letto_da : 'testo',
    affidabilita: ['alta', 'media', 'bassa'].includes(ia.affidabilita) ? ia.affidabilita : 'media',
    problemi: Array.isArray(ia.problemi) ? [...new Set(ia.problemi)] : [],
    colli: null,
  };
  if (gs1 && (gs1.lotto || gs1.scadenza)) {
    d.letto_da = 'gs1_telefono';
    if (gs1.lotto) {
      if (!d.lotto) {
        d.lotto = gs1.lotto;
      } else if (normalizza(d.lotto) !== normalizza(gs1.lotto) && normalizza(d.lotto_alternativo) !== normalizza(gs1.lotto)) {
        d.lotto_alternativo = gs1.lotto;
        if (!d.problemi.includes('lotto_diverso_dal_codice')) d.problemi.push('lotto_diverso_dal_codice');
      }
      d.problemi = d.problemi.filter((p) => p !== 'lotto_mancante');
    }
    if (gs1.scadenza) {
      if (d.scadenza && d.scadenza !== gs1.scadenza) {
        d.note = [d.note, `La data stampata (${d.scadenza_testo || d.scadenza}) sembra diversa da quella del codice: usata quella del codice.`].filter(Boolean).join(' ');
        if (d.affidabilita === 'alta') d.affidabilita = 'media';
      }
      d.scadenza = gs1.scadenza;
      d.problemi = d.problemi.filter((p) => p !== 'scadenza_mancante');
    }
    if (d.peso_kg == null && gs1.pesoKg != null) d.peso_kg = gs1.pesoKg;
    if (!d.gtin && gs1.gtin) d.gtin = gs1.gtin;
  }
  if (!d.prodotto && !d.problemi.includes('nome_mancante')) d.problemi.push('nome_mancante');
  if (!d.lotto && !d.problemi.includes('lotto_mancante')) d.problemi.push('lotto_mancante');
  if (!d.scadenza && !d.problemi.includes('scadenza_mancante')) d.problemi.push('scadenza_mancante');
  if (d.problemi.length && d.affidabilita === 'alta') d.affidabilita = 'media';
  return d;
}
