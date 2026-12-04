const MAX_EDGE = 1920;
const WEBP_QUALITY = 0.84;

/**
 * Resize and compress an uploaded image in the browser before sending it to the
 * server. Animated GIFs are kept unchanged so their animation is preserved.
 */
export async function optimizeImage(file) {
  if (!(file instanceof File) || !file.type.startsWith('image/')) return file;
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file;

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(`Could not read "${file.name}". Please use a JPG, PNG, GIF, or WebP image.`);
  }

  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) throw new Error('Your browser could not prepare this image.');
    ctx.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        result => result ? resolve(result) : reject(new Error('Image compression failed. Please try another photo.')),
        'image/webp',
        WEBP_QUALITY,
      );
    });

    const base = file.name.replace(/\.[^.]+$/, '') || 'photo';
    const extension = blob.type === 'image/webp' ? '.webp' : blob.type === 'image/png' ? '.png' : '.jpg';
    return new File([blob], `${base}${extension}`, {
      type: blob.type || 'image/webp',
      lastModified: Date.now(),
    });
  } finally {
    bitmap.close?.();
  }
}
