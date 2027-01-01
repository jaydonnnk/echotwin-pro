import { JPEG_QUALITY, MAX_SIDE_PX } from "@/photo-limits";

/** Scales a size down so its longest side is at most `max`. Never scales up. */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Redraws a photo as a small JPEG, which also drops its location data. */
export async function shrinkPhoto(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(
      `This browser cannot open ${file.name}. Save it as a JPEG and add it again.`,
    );
  }
  const size = fitWithin(bitmap.width, bitmap.height, MAX_SIDE_PX);
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext("2d")!;
  // JPEG has no transparency, so see-through areas would turn black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
  );
  if (!blob) {
    throw new Error(`This browser could not resize ${file.name}. Try another photo.`);
  }
  return new File([blob], "photo.jpg", { type: "image/jpeg" });
}
