import { deleteUploadAction } from "../server/upload-actions";
import { unwrap } from "./result";

// Files are saved on this site's server (UPLOADS_DIR) and served at /uploads/.

const WEBP_QUALITY = 0.85;
const MAX_DIMENSION = 3840;
const SKIP_CONVERSION_TYPES = new Set([
  "image/webp",
  "image/gif", // preserve animation
  "image/svg+xml", // vector
]);

function stripExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(0, idx) : name;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to decode image."));
    };
    img.src = url;
  });
}

async function convertToWebP(file: File): Promise<File> {
  if (SKIP_CONVERSION_TYPES.has(file.type)) return file;

  const img = await loadImageFromFile(file);
  // Cap the longest side at MAX_DIMENSION. Next.js never serves anything wider
  // than 3840px (its largest deviceSize), so pixels beyond that are never seen
  // but still make uploads and image optimization slower.
  const scale = Math.min(
    1,
    MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("WebP encoding failed."))),
      "image/webp",
      WEBP_QUALITY,
    );
  });

  const baseName = stripExtension(file.name) || "image";
  return new File([blob], `${baseName}.webp`, { type: "image/webp" });
}

export type PdfUpload = { url: string; path: string };

async function uploadFile(file: File, folder: string): Promise<PdfUpload> {
  const qs = new URLSearchParams({ folder, name: file.name });
  let res: Response;
  try {
    res = await fetch(`/api/admin/upload?${qs}`, {
      method: "POST",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
  } catch {
    throw new Error("Upload failed: couldn't reach the server. Check your connection.");
  }
  const data = (await res.json().catch(() => null)) as (PdfUpload & { error?: string }) | null;
  if (!res.ok || !data?.url) {
    if (res.status === 413 && !data) throw new Error("This file is too large to upload (max 100 MB).");
    throw new Error(data?.error ?? `Upload failed (${res.status}).`);
  }
  return { url: data.url, path: data.path };
}

export async function uploadImage(file: File, folder: string): Promise<string> {
  if (!file.type.startsWith("image/")) {
    throw new Error("File must be an image.");
  }
  return (await uploadFile(await convertToWebP(file), folder)).url;
}

export async function uploadPdf(file: File, folder: string): Promise<PdfUpload> {
  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    throw new Error("File must be a PDF.");
  }
  return uploadFile(file, folder);
}

export async function deleteStorageObject(path: string): Promise<void> {
  if (!path) return;
  unwrap(await deleteUploadAction(path));
}

/**
 * Upload any image or video the admin picks. Images get the same WebP
 * conversion the other forms use; videos are uploaded as they are.
 */
export async function uploadMedia(file: File, folder: string): Promise<string> {
  if (file.type.startsWith("image/")) return uploadImage(file, folder);
  if (file.type.startsWith("video/")) return (await uploadFile(file, folder)).url;
  throw new Error("File must be an image or video.");
}
