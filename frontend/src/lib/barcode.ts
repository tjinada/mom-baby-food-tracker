import type { IScannerControls } from '@zxing/browser';

/** Live camera needs a secure context (HTTPS or localhost). */
export const canLiveScan = () =>
  typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

async function reader() {
  const { BrowserMultiFormatReader } = await import('@zxing/browser');
  return new BrowserMultiFormatReader();
}

/** Start scanning from the back camera into the video element. Call stop() on the result when done. */
export async function startLiveScan(video: HTMLVideoElement, onCode: (code: string) => void): Promise<IScannerControls> {
  const r = await reader();
  let done = false;
  const controls = await r.decodeFromConstraints(
    { video: { facingMode: { ideal: 'environment' } }, audio: false },
    video,
    (result, _err, ctl) => {
      if (result && !done) {
        done = true;
        ctl.stop();
        onCode(result.getText());
      }
    }
  );
  return controls;
}

/** Decode a barcode from a photo the user took or picked. */
export async function decodePhoto(file: File): Promise<string> {
  const r = await reader();
  const url = URL.createObjectURL(file);
  try {
    const result = await r.decodeFromImageUrl(url);
    return result.getText();
  } finally {
    URL.revokeObjectURL(url);
  }
}
