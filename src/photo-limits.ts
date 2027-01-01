/** Shared by the browser, which enforces these first, and the server. */
export const MIN_PHOTOS = 3;
export const MAX_PHOTOS = 6;
/** Vercel rejects request bodies over 4.5 MB, so stop a little short of that. */
export const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
export const MAX_SIDE_PX = 1024;
export const JPEG_QUALITY = 0.75;
