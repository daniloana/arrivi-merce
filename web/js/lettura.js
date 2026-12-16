// Elaborazione delle foto in coda: codice a barre letto dal telefono, poi IA.
// Gira in sottofondo finché l'app è aperta; riprova da sola se manca la rete.
import * as coda from './coda.js';
import { leggiCodici } from './codici.js';
import { apriImmagine, ridimensiona, inBase64, chiudi } from './immagini.js';
import { unisciRisultati } from './unione.js';

const IN_PARALLELO = 2;
let attive = 0;
let store = null;
let timer = null;
let utente = null;
const inCorso = new Set();

export function impostaUtente(u) { utente = u; }

async function elabora(voce) {
  attive++;
  inCorso.add(voce.id);
  try {
    await coda.aggiorna(voce.id, { stato: 'in_lettura', errore: null });
    const img = await apriImmagine(voce.foto);
    let { codici, gs1 } = voce.codici ? { codici: voce.codici, gs1: voce.gs1 } : await leggiCodici(img);
    await coda.aggiorna(voce.id, { codici, gs1 });
    const piccola = await ridimensiona(img, 1568, 0.85);
    chiudi(img);
    const risposta = await store.leggiEtichetta({
      immagine: await inBase64(piccola),
      tipo: 'image/jpeg',
      codici,
    });
    const dati = unisciRisultati(risposta.risultato || {}, gs1);
    await coda.aggiorna(voce.id, { stato: 'letta', dati, errore: null, uso: risposta.uso || null });
  } catch (e) {
    const tentativi = (voce.tentativi || 0) + 1;
    if (e.ripetibile !== false && tentativi < 8) {
      const attesa = Math.min(60000, 2000 * 2 ** tentativi);
      await coda.aggiorna(voce.id, { stato: 'in_attesa', tentativi, prossimo: Date.now() + attesa, errore: e.message });
    } else {
      await coda.aggiorna(voce.id, { stato: 'errore', tentativi, errore: e.message || 'Lettura non riuscita' });
    }
  } finally {
    attive--;
    inCorso.delete(voce.id);
    pianifica(100);
  }
}

// Una riga confermata: foto compressa nel database + dati.
export async function salva(voce) {
  inCorso.add(voce.id);
  try {
    await salvaOra(voce);
  } finally {
    inCorso.delete(voce.id);
  }
}

async function salvaOra(voce) {
  const img = await apriImmagine(voce.foto);
  const foto = await ridimensiona(img, 1024, 0.6);
  chiudi(img);
  const d = voce.dati;
  const riga = {
    id: voce.id,
    data_arrivo: voce.dataArrivo,
    prodotto: (d.prodotto || '').trim(),
    lotto: d.lotto?.trim() || null,
    lotto_alternativo: d.lotto_alternativo?.trim() || null,
    scadenza: d.scadenza || null,
    scadenza_testo: d.scadenza_testo || null,
    colli: Number.isFinite(d.colli) ? d.colli : null,
    peso_kg: Number.isFinite(d.peso_kg) ? d.peso_kg : null,
    confezione: d.confezione || null,
    fornitore: d.fornitore || null,
    gtin: d.gtin || null,
    note: d.note?.trim() || null,
    letto_da: d.letto_da || 'testo',
    affidabilita: d.affidabilita || null,
    problemi: d.problemi || [],
    inserito_da_nome: utente?.nome || utente?.email || null,
  };
  await store.salvaArrivo(riga, foto);
  await coda.elimina(voce.id);
}

async function giro() {
  timer = null;
  if (!store) return;
  const voci = await coda.tutte();
  const adesso = Date.now();
  const online = navigator.onLine !== false;
  for (const v of voci) {
    if (inCorso.has(v.id) || !online) continue;
    if (v.stato === 'da_salvare' && (!v.prossimo || v.prossimo <= adesso)) {
      // Conferma fatta senza rete: si riprova a salvare.
      salva(v).catch(async (e) => {
        await coda.aggiorna(v.id, { prossimo: Date.now() + 30000, errore: e.message });
      });
      continue;
    }
    if (attive >= IN_PARALLELO) continue;
    if (v.stato === 'in_attesa' && (!v.prossimo || v.prossimo <= adesso)) elabora(v);
  }
  if (voci.some((v) => ['in_attesa', 'in_lettura', 'da_salvare'].includes(v.stato))) pianifica(3000);
}

export function pianifica(ms = 0) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(giro, ms);
}

export async function avvia(s) {
  store = s;
  // Foto rimaste "in lettura" quando l'app è stata chiusa: si ricomincia.
  for (const v of await coda.tutte()) {
    if (v.stato === 'in_lettura') await coda.aggiorna(v.id, { stato: 'in_attesa', prossimo: 0 });
  }
  window.addEventListener('online', () => pianifica(0));
  pianifica(0);
}

export async function riprova(id) {
  await coda.aggiorna(id, { stato: 'in_attesa', tentativi: 0, prossimo: 0, errore: null });
  pianifica(0);
}
