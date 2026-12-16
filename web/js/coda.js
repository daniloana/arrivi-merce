// Coda delle foto scattate, salvata nel telefono (IndexedDB).
// Le foto restano qui finché non vengono lette e confermate: se manca la rete
// o si chiude l'app non si perde niente.

const NOME_DB = 'arrivi-coda';
const TABELLA = 'foto';
let dbPromessa = null;

function db() {
  if (!dbPromessa) {
    dbPromessa = new Promise((ok, ko) => {
      const r = indexedDB.open(NOME_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(TABELLA, { keyPath: 'id' });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
  }
  return dbPromessa;
}

async function operazione(modo, fn) {
  const d = await db();
  return new Promise((ok, ko) => {
    const tx = d.transaction(TABELLA, modo);
    const st = tx.objectStore(TABELLA);
    let risultato;
    Promise.resolve(fn(st)).then((r) => { risultato = r; });
    tx.oncomplete = () => ok(risultato);
    tx.onerror = () => ko(tx.error);
    tx.onabort = () => ko(tx.error);
  });
}

const richiesta = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });

function avvisa() {
  window.dispatchEvent(new CustomEvent('coda-cambiata'));
}

export async function tutte() {
  const voci = await operazione('readonly', (st) => richiesta(st.getAll()));
  return (voci || []).sort((a, b) => a.creato - b.creato);
}

export async function prendi(id) {
  return operazione('readonly', (st) => richiesta(st.get(id)));
}

export async function aggiungi(voce) {
  await operazione('readwrite', (st) => richiesta(st.put(voce)));
  avvisa();
}

export async function aggiorna(id, modifiche) {
  let nuova = null;
  await operazione('readwrite', async (st) => {
    const voce = await richiesta(st.get(id));
    if (!voce) return;
    nuova = { ...voce, ...modifiche };
    await richiesta(st.put(nuova));
  });
  avvisa();
  return nuova;
}

export async function elimina(id) {
  await operazione('readwrite', (st) => richiesta(st.delete(id)));
  avvisa();
}

export function nuovoId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
