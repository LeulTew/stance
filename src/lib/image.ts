const DEFAULT_SOFT_MAX = 250_000;
const DEFAULT_HARD_MAX = 260_000;
const JPEG_QUALITIES = [0.82, 0.7, 0.58, 0.45] as const;
const DEFAULT_MAX_SIDES = [360, 270, 200, 144] as const;

export interface ShrinkImageOptions {
  maxSide?: number;
  softMax?: number;
  hardMax?: number;
}

export interface DecodedImage {
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  cleanup: () => void;
}

/** Estimates raw byte size of a base64 string or data URL. */
export function estimateBase64Bytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  if (!b64) return 0;
  let padding = 0;
  if (b64.endsWith('==')) padding = 2;
  else if (b64.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export async function decodeImage(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      if (bmp.width > 0 && bmp.height > 0) {
        return {
          width: bmp.width,
          height: bmp.height,
          draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h),
          cleanup: () => bmp.close?.(),
        };
      }
      bmp.close?.();
    } catch {
      // Fallback for WebViews/codecs where createImageBitmap rejects.
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('That image did not load'));
      el.src = url;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width <= 0 || height <= 0) {
      throw new Error('That image did not load');
    }
    return {
      width,
      height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

export function renderToCanvas(img: DecodedImage, maxSide: number, fillInk: boolean): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image processing is unavailable');
  if (fillInk) {
    ctx.fillStyle = '#15120f';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  img.draw(ctx, canvas.width, canvas.height);
  return canvas;
}

export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function buildMaxSides(maxSide?: number): number[] {
  if (!maxSide || !Number.isFinite(maxSide) || maxSide <= 0) {
    return [...DEFAULT_MAX_SIDES];
  }
  const top = Math.round(maxSide);
  return [top, Math.round(top * 0.8), Math.round(top * 0.65), 112].filter(
    (side, idx, arr) => side > 0 && side <= top && arr.indexOf(side) === idx
  );
}

/**
 * Resizes and compresses a picked image below the target data-URL cap.
 * Detects WebP -> PNG fallback (iOS WKWebView) and steps JPEG quality/dimensions down cleanly.
 */
export async function shrinkImage(file: File, opts?: ShrinkImageOptions): Promise<string> {
  const softMax = opts?.softMax ?? DEFAULT_SOFT_MAX;
  const hardMax = opts?.hardMax ?? DEFAULT_HARD_MAX;
  const maxSides = buildMaxSides(opts?.maxSide);

  const decoded = await decodeImage(file);
  try {
    const initialCanvas = renderToCanvas(decoded, maxSides[0], false);
    let webp: string;
    try {
      webp = initialCanvas.toDataURL('image/webp', 0.82);
    } finally {
      releaseCanvas(initialCanvas);
    }
    if (webp.startsWith('data:image/webp;base64,') && webp.length <= softMax && webp.length < hardMax) {
      return webp;
    }

    for (const maxSide of maxSides) {
      const jpegCanvas = renderToCanvas(decoded, maxSide, true);
      try {
        for (const quality of JPEG_QUALITIES) {
          const jpeg = jpegCanvas.toDataURL('image/jpeg', quality);
          if (jpeg.startsWith('data:image/jpeg;base64,') && jpeg.length < hardMax) {
            return jpeg;
          }
        }
      } finally {
        releaseCanvas(jpegCanvas);
      }
    }

    throw new Error('Image is too big, pick a smaller one');
  } finally {
    decoded.cleanup();
  }
}
