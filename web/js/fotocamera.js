// Fotocamera a raffica: resta aperta, ogni tocco del pulsante scatta una foto e la mette in coda.
import { apriImmagine, ridimensiona, chiudi } from './immagini.js';

const LATO_MASSIMO = 2560; // abbastanza per leggere etichette e codici, senza riempire il telefono

async function comprimi(blob) {
  const img = await apriImmagine(blob);
  const ridotta = await ridimensiona(img, LATO_MASSIMO, 0.9);
  chiudi(img);
  return ridotta;
}

// Apre la fotocamera a schermo intero. alloScatto(blob) viene chiamata per ogni foto.
// Restituisce una promessa che si risolve quando l'utente preme "Fine".
export function apriFotocamera(alloScatto) {
  return new Promise((fine) => {
    const el = document.createElement('div');
    el.className = 'camera';
    el.innerHTML = `
      <video playsinline muted autoplay></video>
      <div class="camera-mirino" aria-hidden="true"></div>
      <div class="camera-avviso" hidden></div>
      <div class="camera-alto">
        <button type="button" class="camera-btn" data-c="torcia" hidden aria-label="Torcia">🔦</button>
        <span class="camera-conta">0 foto</span>
        <button type="button" class="camera-btn camera-fine" data-c="fine">Fine</button>
      </div>
      <div class="camera-basso">
        <label class="camera-btn camera-galleria" aria-label="Scegli foto dalla galleria">🖼️
          <input type="file" accept="image/*" multiple hidden>
        </label>
        <button type="button" class="camera-scatta" data-c="scatta" aria-label="Scatta"></button>
        <div class="camera-ultime"></div>
      </div>`;
    document.body.appendChild(el);
    document.body.classList.add('senza-scroll');

    const video = el.querySelector('video');
    const conta = el.querySelector('.camera-conta');
    const ultime = el.querySelector('.camera-ultime');
    const avviso = el.querySelector('.camera-avviso');
    const btnTorcia = el.querySelector('[data-c="torcia"]');
    let stream = null;
    let traccia = null;
    let cattura = null;
    let torcia = false;
    let numero = 0;
    let occupato = false;

    function mostraAvviso(testo) {
      avviso.textContent = testo;
      avviso.hidden = !testo;
    }

    async function avvia() {
      if (!navigator.mediaDevices?.getUserMedia) {
        mostraAvviso('Fotocamera non disponibile qui: usa il pulsante 🖼️ per scegliere o scattare le foto.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
        });
        video.srcObject = stream;
        traccia = stream.getVideoTracks()[0];
        if ('ImageCapture' in window) cattura = new window.ImageCapture(traccia);
        const capacita = traccia.getCapabilities ? traccia.getCapabilities() : {};
        if (capacita.torch) btnTorcia.hidden = false;
      } catch (e) {
        console.warn(e);
        mostraAvviso('Non ho il permesso di usare la fotocamera. Puoi darlo dalle impostazioni del browser, oppure usare il pulsante 🖼️.');
      }
    }

    function aggiungiMiniatura(blob) {
      numero++;
      conta.textContent = `${numero} foto`;
      const url = URL.createObjectURL(blob);
      const img = document.createElement('img');
      img.src = url;
      img.onload = () => URL.revokeObjectURL(url);
      ultime.prepend(img);
      while (ultime.children.length > 3) ultime.lastChild.remove();
    }

    async function scatta() {
      if (occupato || !traccia) return;
      occupato = true;
      el.classList.add('lampo');
      setTimeout(() => el.classList.remove('lampo'), 150);
      try {
        let blob = null;
        if (cattura) {
          try { blob = await cattura.takePhoto(); } catch { blob = null; }
        }
        if (!blob) {
          const c = document.createElement('canvas');
          c.width = video.videoWidth;
          c.height = video.videoHeight;
          c.getContext('2d').drawImage(video, 0, 0);
          blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
        }
        const compressa = await comprimi(blob);
        aggiungiMiniatura(compressa);
        await alloScatto(compressa);
        if (navigator.vibrate) navigator.vibrate(30);
      } catch (e) {
        console.error(e);
        mostraAvviso('Scatto non riuscito, riprova.');
      } finally {
        occupato = false;
      }
    }

    async function daGalleria(files) {
      for (const f of files) {
        if (!f.type.startsWith('image/')) continue;
        const compressa = await comprimi(f);
        aggiungiMiniatura(compressa);
        await alloScatto(compressa);
      }
    }

    function chiudiTutto() {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      el.remove();
      document.body.classList.remove('senza-scroll');
      fine(numero);
    }

    el.addEventListener('click', async (ev) => {
      const c = ev.target.closest('[data-c]')?.dataset.c;
      if (c === 'scatta') scatta();
      if (c === 'fine') chiudiTutto();
      if (c === 'torcia' && traccia) {
        torcia = !torcia;
        try { await traccia.applyConstraints({ advanced: [{ torch: torcia }] }); } catch { /* non supportata */ }
        btnTorcia.classList.toggle('attivo', torcia);
      }
    });
    el.querySelector('input[type=file]').addEventListener('change', (ev) => {
      daGalleria([...ev.target.files]);
      ev.target.value = '';
    });

    avvia();
  });
}
