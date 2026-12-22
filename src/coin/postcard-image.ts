import { MAX_IMAGE_BYTES } from "./core/rules";

const MAX_EDGE = 1280;
const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));

/** Shrinks a photo to a postcard: 1280 px at most, and under the size limit. */
export async function postcardImage(photo: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(photo);
  try {
    for (const edge of [MAX_EDGE, 1024, 800]) {
      const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const c = canvas.getContext("2d")!;
      c.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.74, 0.6, 0.45]) {
        // Browsers that can't write WebP hand back a PNG, so use JPEG there.
        let blob = await encode(canvas, "image/webp", quality);
        if (blob?.type !== "image/webp")
          blob = await encode(canvas, "image/jpeg", quality);
        if (blob && blob.size <= MAX_IMAGE_BYTES) return blob;
      }
    }
  } finally {
    bitmap.close();
  }
  throw Error("This photo is too detailed for a postcard.");
}
