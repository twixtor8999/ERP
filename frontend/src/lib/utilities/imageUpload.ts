/**
 * Read an image File and return a compressed JPEG data URI that fits the backend's
 * base64 image limits (product images <= 500 KB). Non-image files are rejected.
 */
export async function fileToCompressedDataUrl(
  file: File,
  maxDim = 600,
  quality = 0.8,
  maxBytes = 450_000
): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Please choose an image file (JPG, PNG or WEBP).");
  }
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("The selected file is not a valid image."));
    el.src = rawUrl;
  });
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return rawUrl;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  let q = quality;
  let out = canvas.toDataURL("image/jpeg", q);
  while (out.length > maxBytes && q > 0.4) {
    q -= 0.1;
    out = canvas.toDataURL("image/jpeg", q);
  }
  if (out.length > maxBytes) throw new Error("Image is too large even after compression. Please use a smaller photo.");
  return out;
}

/**
 * Read a document upload (image or PDF) as a data URI within the backend's ~1 MB document limit.
 * Images are compressed; PDFs are kept as-is and must be under 1 MB.
 */
export async function fileToDocumentDataUrl(file: File): Promise<string> {
  if (file.type === "application/pdf") {
    if (file.size > 1_000_000) throw new Error(`${file.name}: PDF must be under 1 MB`);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
      reader.readAsDataURL(file);
    });
  }
  return fileToCompressedDataUrl(file, 1600, 0.8, 1_400_000);
}
