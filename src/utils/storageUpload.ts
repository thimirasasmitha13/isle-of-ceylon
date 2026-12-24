import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
} from 'firebase/storage';
import { FIREBASE_AUTH_ONLY, storage } from '../firebase';

export type MediaUploadCategory =
  | 'Hero'
  | 'Destination'
  | 'Tour'
  | 'Activity'
  | 'Fleet'
  | 'Occasion'
  | 'Brand';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export interface StorageUploadResult {
  url: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  fileName: string;
  provider: 'firebase-storage';
}

async function verifyImageMagicBytes(file: File): Promise<boolean> {
  try {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (file.type === 'image/jpeg') {
      return header.length >= 2 && header[0] === 0xff && header[1] === 0xd8;
    }
    if (file.type === 'image/png') {
      return (
        header.length >= 4 &&
        header[0] === 0x89 &&
        header[1] === 0x50 &&
        header[2] === 0x4e &&
        header[3] === 0x47
      );
    }
    if (file.type === 'image/webp') {
      const riff = String.fromCharCode(...header.slice(0, 4));
      const webp = String.fromCharCode(...header.slice(8, 12));
      return header.length >= 12 && riff === 'RIFF' && webp === 'WEBP';
    }
    return false;
  } catch {
    return false;
  }
}

export async function validateImageFile(file: File): Promise<string | null> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return 'Unsupported format. Please select a JPEG, PNG, or WebP image.';
  }
  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return 'Image file size must be greater than 0 and under 5 MB.';
  }
  const validSignature = await verifyImageMagicBytes(file);
  if (!validSignature) {
    return 'File content does not match its declared JPEG, PNG, or WebP signature.';
  }
  return null;
}

function buildStorageObjectPath(fileName: string, mimeType: string, category: MediaUploadCategory): string {
  const folder = category.toLowerCase();
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const stem =
    fileName
      .replace(/\.[^.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'image';
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  return `media/${folder}/${stem}_${Date.now()}_${randomSuffix}.${ext}`;
}

export async function uploadMediaToFirebaseStorage(params: {
  file: File;
  category: MediaUploadCategory;
  onProgress?: (percent: number) => void;
}): Promise<StorageUploadResult> {
  const validationError = await validateImageFile(params.file);
  if (validationError) {
    throw new Error(validationError);
  }

  const storagePath = buildStorageObjectPath(
    params.file.name,
    params.file.type,
    params.category,
  );

  if (FIREBASE_AUTH_ONLY) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Unable to read image file locally.'));
      reader.readAsDataURL(params.file);
    });
    params.onProgress?.(100);
    return {
      url: dataUrl,
      storagePath: `local/${storagePath}`,
      mimeType: params.file.type,
      sizeBytes: params.file.size,
      fileName: params.file.name,
      provider: 'firebase-storage',
    };
  }

  const objectRef = ref(storage, storagePath);

  const task = uploadBytesResumable(objectRef, params.file, {
    contentType: params.file.type,
    cacheControl: 'public,max-age=31536000',
  });

  await new Promise<void>((resolve, reject) => {
    task.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0 && params.onProgress) {
          const pct = Math.min(
            100,
            Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100),
          );
          params.onProgress(pct);
        }
      },
      (err) => {
        if (err && typeof err === 'object' && 'code' in err) {
          const code = String((err as { code?: unknown }).code);
          if (code === 'storage/unauthorized') {
            reject(
              new Error(
                'Firebase Storage permission denied. Deploy storage.rules (firebase deploy --only storage) and ensure your admin email is verified.',
              ),
            );
            return;
          }
        }
        reject(
          new Error(
            err instanceof Error
              ? err.message
              : 'Unable to upload image to Firebase Storage.',
          ),
        );
      },
      () => resolve(),
    );
  });

  const url = await getDownloadURL(task.snapshot.ref);
  params.onProgress?.(100);

  return {
    url,
    storagePath,
    mimeType: params.file.type,
    sizeBytes: params.file.size,
    fileName: params.file.name,
    provider: 'firebase-storage',
  };
}

/**
 * Deletes an uploaded object ONLY when it lives inside the Firebase Storage `media/` prefix.
 * Preserves built-in `/src/assets/...` images and legacy `/uploads/...` references safely.
 */
export async function safeDeleteFirebaseStorageMedia(storagePath?: string): Promise<boolean> {
  if (FIREBASE_AUTH_ONLY || !storagePath || !storagePath.startsWith('media/')) {
    return false;
  }
  try {
    await deleteObject(ref(storage, storagePath));
    return true;
  } catch {
    return false;
  }
}
