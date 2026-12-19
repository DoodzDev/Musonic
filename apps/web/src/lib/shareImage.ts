/**
 * @file shareImage.ts
 * @description Shares a drawn element as a 1080 × 1920 image (ADR-038, recap cards), as in
 *   the app: the browser's share sheet where it takes files (phones), a download elsewhere.
 * @author DoodzProg
 * @version 1.1.0
 * @license CC-BY-NC-4.0
 */

import { toBlob } from 'html-to-image';

/** Width of the drawn frame in CSS pixels: drawn 3 times for a 1080 × 1920 image. */
export const SHARE_FRAME_WIDTH = 360;
const SCALE = 1080 / SHARE_FRAME_WIDTH;
/** A cover the browser may not read (another origin) is left empty, not a failure. */
const EMPTY_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

/** 'shared', 'downloaded', or 'cancelled' when the person closed the share sheet. */
export async function shareElement(node: HTMLElement, fileName: string, title: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await toBlob(node, { pixelRatio: SCALE, backgroundColor: '#000000', imagePlaceholder: EMPTY_PIXEL, skipFonts: true, cacheBust: false });
  if (!blob) throw new Error('Nothing drawn');
  const file = new File([blob], fileName, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      // Drawing took a moment: some browsers (Safari) no longer count it as the click's,
      // and refuse. The image is downloaded instead.
      if (!(e instanceof DOMException && e.name === 'NotAllowedError')) throw e;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
