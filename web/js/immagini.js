// Ridimensionamento e compressione delle foto, tutto nel telefono.

export async function apriImmagine(blob) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch { /* alcuni browser non accettano le opzioni: si prova sotto */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function dimensioni(img, latoMax) {
  const w = img.width || img.naturalWidth;
  const h = img.height || img.naturalHeight;
  const scala = Math.min(1, latoMax / Math.max(w, h));
  return { w: Math.round(w * scala), h: Math.round(h * scala) };
}

function tela(img, latoMax) {
  const { w, h } = dimensioni(img, latoMax);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  return { c, ctx, w, h };
}

export function ridimensiona(img, latoMax, qualita = 0.85) {
  const { c } = tela(img, latoMax);
  return new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error('Compressione non riuscita'))), 'image/jpeg', qualita));
}

export function pixel(img, latoMax) {
  const { ctx, w, h } = tela(img, latoMax);
  return ctx.getImageData(0, 0, w, h);
}

export function inBase64(blob) {
  return new Promise((ok, ko) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]);
    r.onerror = () => ko(r.error);
    r.readAsDataURL(blob);
  });
}

export function chiudi(img) {
  if (img && typeof img.close === 'function') img.close();
}
