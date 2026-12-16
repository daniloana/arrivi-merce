// Lettura dei codici a barre direttamente nel telefono (zxing-wasm, nessun servizio esterno).
import { leggiGS1, descriviGS1 } from './gs1.js';
import { pixel } from './immagini.js';

let pronto = null;

function caricaScript(src) {
  return new Promise((ok, ko) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => ko(new Error(`Impossibile caricare ${src}`));
    document.head.appendChild(s);
  });
}

async function lettore() {
  if (!pronto) {
    pronto = (async () => {
      await caricaScript('vendor/zxing-reader.js');
      window.ZXingWASM.prepareZXingModule({
        overrides: {
          locateFile: (path, prefix) => (path.endsWith('.wasm') ? new URL('vendor/zxing_reader.wasm', document.baseURI).href : prefix + path),
        },
      });
      return window.ZXingWASM;
    })();
  }
  return pronto;
}

// Restituisce { codici: [{formato, testo, gs1}], gs1: dati del miglior codice GS1 o null }.
// Non fallisce mai: se qualcosa va storto si torna senza codici e ci pensa l'IA.
export async function leggiCodici(img) {
  try {
    const zx = await lettore();
    const dati = pixel(img, 2400);
    const risultati = await zx.readBarcodes(dati, {
      tryHarder: true,
      tryRotate: true,
      tryDownscale: true,
      textMode: 'HRI',
      maxNumberOfSymbols: 8,
      formats: [],
    });
    const codici = [];
    let migliore = null;
    for (const r of risultati) {
      if (!r.isValid || !r.text) continue;
      const gs1 = leggiGS1(r.text);
      codici.push({ formato: r.format, testo: r.text, gs1: gs1 ? descriviGS1(gs1) : null });
      const punti = gs1 ? (gs1.lotto ? 2 : 0) + (gs1.scadenza ? 2 : 0) + (gs1.gtin ? 1 : 0) : 0;
      if (gs1 && (!migliore || punti > migliore.punti)) migliore = { punti, gs1 };
    }
    return { codici, gs1: migliore ? migliore.gs1 : null };
  } catch (e) {
    console.warn('Lettura codici non riuscita', e);
    return { codici: [], gs1: null };
  }
}
