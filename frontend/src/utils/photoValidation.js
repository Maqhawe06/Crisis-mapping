export const ALLOWED_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const ALLOWED_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';
export const MAX_PHOTO_SIZE_BYTES = 5 * 1024 * 1024;

export function validatePhotoFile(file) {
  if (!file) {
    return { valid: true, error: null };
  }

  if (!ALLOWED_PHOTO_MIME_TYPES.includes(file.type)) {
    return {
      valid: false,
      error: 'Unsupported photo format. Please select a JPEG, PNG, or WebP image (max 5 MB).',
    };
  }

  if (typeof file.size === 'number' && file.size > MAX_PHOTO_SIZE_BYTES) {
    return {
      valid: false,
      error: `Photo is too large (${formatFileSize(file.size)}). Maximum allowed size is 5 MB (JPEG, PNG, or WebP).`,
    };
  }

  return { valid: true, error: null };
}

export function formatFileSize(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(bytes >= 100 * 1024 ? 0 : 1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatPhotoType(mimeType) {
  if (mimeType === 'image/jpeg') return 'JPEG';
  if (mimeType === 'image/png') return 'PNG';
  if (mimeType === 'image/webp') return 'WebP';
  return 'Image';
}
