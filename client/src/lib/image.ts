// Les photos de progression sont réduites dans le navigateur avant d'être stockées : base locale plus légère,
// synchro plus rapide, et aucune métadonnée EXIF (position GPS, appareil) ne quitte jamais le téléphone.

const MAX_SIDE = 1280;
const QUALITY = 0.82;

export interface PreparedImage {
  imageData: string;
  width: number;
  height: number;
}

export async function prepareImage(file: File): Promise<PreparedImage> {
  if (!file.type.startsWith('image/')) throw new Error("Ce fichier n'est pas une image.");
  // `from-image` applique l'orientation EXIF au décodage, puis le canvas supprime toutes les métadonnées.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error("Impossible de traiter l'image sur cet appareil.");
    context.drawImage(bitmap, 0, 0, width, height);
    return { imageData: canvas.toDataURL('image/jpeg', QUALITY), width, height };
  } finally {
    bitmap.close();
  }
}
