/**
 * Reduz uma foto do celular (vários MB) para um JPEG leve, pronto para enviar: lado maior de até `maxDim` px e,
 * se ainda passar de `maxBytes`, vai baixando a qualidade. Devolve um data URL.
 */
export async function fotoParaJpeg(file: File, maxDim = 1280, maxBytes = 450 * 1024): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const k = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * k));
  canvas.height = Math.max(1, Math.round(bitmap.height * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Não consegui preparar a foto.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();

  let quality = 0.75;
  let url = canvas.toDataURL('image/jpeg', quality);
  while (url.length * 0.75 > maxBytes && quality > 0.3) {
    quality -= 0.1;
    url = canvas.toDataURL('image/jpeg', quality);
  }
  return url;
}
