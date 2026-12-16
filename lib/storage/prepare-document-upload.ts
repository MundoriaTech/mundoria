/**
 * Get a cleaner's document file into a shape the cleaner-documents bucket
 * accepts (PDF, JPEG, PNG, WebP; 10 MB max) before uploading. Phone photos
 * are often HEIC (iPhone) or larger than 10 MB, and the bucket rejects those
 * with a technical error; here they're converted to a readable JPEG instead.
 */

export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
/** Photos above this are re-encoded so uploads stay quick on mobile data. */
const REENCODE_ABOVE_BYTES = 4 * 1024 * 1024;
/** Long edge after shrinking: still sharp enough to read an ID or certificate. */
const MAX_EDGE_PX = 2600;

export type PreparedUpload = { ok: true; file: File } | { ok: false; message: string };

function isPdf(file: File) {
  return file.type === "application/pdf" || /\.pdf$/i.test(file.name);
}

function looksLikeImage(file: File) {
  return file.type.startsWith("image/") || /\.(heic|heif|jpe?g|png|webp)$/i.test(file.name);
}

async function decode(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fall through to <img>, which can decode formats createImageBitmap can't (HEIC on Safari).
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function toJpeg(file: File): Promise<File | null> {
  try {
    const source = await decode(file);
    const scale = Math.min(1, MAX_EDGE_PX / Math.max(source.width, source.height));
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(source, 0, 0, width, height);
    for (const quality of [0.86, 0.75, 0.6]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (blob && blob.size <= DOCUMENT_MAX_BYTES) {
        const base = file.name.replace(/\.[^.]+$/, "") || "document";
        return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function prepareDocumentUpload(file: File): Promise<PreparedUpload> {
  if (!file || file.size <= 0) {
    return { ok: false, message: "That file is empty. Choose the file again." };
  }
  if (isPdf(file)) {
    // Some mobile pickers supply a generic MIME type, which storage rejects.
    if (file.type !== "application/pdf" && (!file.type || file.type === "application/octet-stream")) {
      const header = await file.slice(0, 5).text();
      if (header !== "%PDF-") return { ok: false, message: "Choose a valid PDF file." };
      file = new File([file], file.name, { type: "application/pdf", lastModified: file.lastModified });
    }
    return file.size <= DOCUMENT_MAX_BYTES
      ? { ok: true, file }
      : { ok: false, message: "That PDF is over 10 MB. Upload a smaller PDF, or a photo of each page instead." };
  }
  if (!looksLikeImage(file)) {
    return { ok: false, message: "That file type isn't supported. Upload a PDF, or a photo (JPG or PNG)." };
  }
  if (ACCEPTED.has(file.type) && file.size <= REENCODE_ABOVE_BYTES) {
    return { ok: true, file };
  }
  // HEIC/HEIF, other image types, or a large photo: convert to a JPEG.
  const converted = await toJpeg(file);
  if (converted) return { ok: true, file: converted };
  if (ACCEPTED.has(file.type) && file.size <= DOCUMENT_MAX_BYTES) return { ok: true, file };
  return {
    ok: false,
    message:
      "We couldn't read that photo. Take a screenshot of it and upload the screenshot, or upload it as a PDF.",
  };
}
