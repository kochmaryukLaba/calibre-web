import { PHOTO_MAX_BYTES, photoBytes } from '../domain/photos.ts';

const LONG_SIDE = 1280;

/**
 * Turns a picture from the camera into a small JPEG. Drawing it anew also drops
 * hidden data such as the place where it was taken.
 */
export async function preparePhoto(file: Blob): Promise<string> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This file does not open as a picture. Use a JPG, PNG or WebP file.');
  }
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot prepare the picture.');
    for (let side = LONG_SIDE; side >= 400; side = Math.round(side * 0.75)) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      // JPEG has no transparency
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.72, 0.6]) {
        const image = canvas.toDataURL('image/jpeg', quality);
        if (photoBytes(image) <= PHOTO_MAX_BYTES) return image;
      }
    }
    throw new Error('This picture is too detailed to be stored. Try another one.');
  } finally {
    bitmap.close();
  }
}
