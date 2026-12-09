import { useEffect, useRef, useState } from 'react';
import { Camera, ScanBarcode } from 'lucide-react';
import { normalizeBarcode, type BarcodeLookup } from '@mbft/shared';
import { apiClient, getErrorMessage, type ApiResponse } from '@/api/client';
import { canLiveScan, decodePhoto, startLiveScan } from '@/lib/barcode';
import { ErrorText, Spinner } from './ui';
import type { FoodFormProps } from './FoodForm';
import { normalizeUnit, parseQuantity, type Unit } from '@mbft/shared';

/**
 * Scan a package barcode (live camera, photo, or typed digits) and look it up.
 * Calls onResult with either a saved food or a product from Open Food Facts / USDA.
 * onNotFound gets the code so the user can add the food by hand.
 */
export function BarcodeScanner({ onResult, onNotFound }: { onResult: (r: BarcodeLookup) => void; onNotFound: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const live = canLiveScan();
  const [digits, setDigits] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notFound, setNotFound] = useState<string>();

  const lookup = async (raw: string) => {
    const code = normalizeBarcode(raw);
    if (code.length < 6) return setError('That does not look like a barcode');
    setBusy(true);
    setError(undefined);
    setNotFound(undefined);
    setDigits(code);
    try {
      const res = await apiClient.get<ApiResponse<BarcodeLookup>>(`/foods/barcode/${code}`, { timeout: 30000 });
      onResult(res.data.data);
    } catch (e) {
      const msg = getErrorMessage(e);
      if (/no product found/i.test(msg)) setNotFound(code);
      else setError(msg);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!live || !videoRef.current) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    startLiveScan(videoRef.current, (code) => void lookup(code))
      .then((c) => (cancelled ? c.stop() : (stop = () => c.stop())))
      .catch((e) => setError(e?.name === 'NotAllowedError' ? 'Camera permission was denied. Use a photo or type the digits.' : 'Could not start the camera. Use a photo or type the digits.'));
    return () => {
      cancelled = true;
      stop?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  const onPhoto = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError(undefined);
    try {
      await lookup(await decodePhoto(file));
    } catch {
      setBusy(false);
      setError('No barcode found in that photo. Try closer, in good light, or type the digits.');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {live ? (
        <div className="relative overflow-hidden rounded-2xl bg-slate-900">
          <video ref={videoRef} className="aspect-[4/3] w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80" />
          <p className="absolute inset-x-0 bottom-2 text-center text-xs text-white/90">Point at the barcode</p>
        </div>
      ) : (
        <p className="rounded-2xl bg-amber-50 p-3 text-[13px] text-amber-900">
          The live camera scanner needs the app opened over https. Take a photo of the barcode instead, or type the digits.
        </p>
      )}

      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onPhoto(e.target.files?.[0])} />
      <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
        <Camera className="h-5 w-5" /> Take photo of barcode
      </button>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void lookup(digits);
        }}
      >
        <input className="input flex-1" inputMode="numeric" aria-label="Barcode digits" placeholder="Or type the digits" value={digits} onChange={(e) => setDigits(e.target.value)} />
        <button type="submit" className="btn-primary" disabled={busy || !digits.trim()}>
          <ScanBarcode className="h-5 w-5" /> Look up
        </button>
      </form>

      {busy && <Spinner />}
      <ErrorText>{error}</ErrorText>
      {notFound && (
        <div className="flex flex-col gap-2 rounded-2xl bg-slate-50 p-3 text-sm">
          <p>Barcode {notFound} isn't in Open Food Facts or USDA. Add it once from the label and it'll be found next time.</p>
          <button type="button" className="btn-primary self-start" onClick={() => onNotFound(notFound)}>
            Add from label
          </button>
        </div>
      )}
    </div>
  );
}

/** Turn a scanned product into FoodForm prefill. */
export function productToInitial(p: Extract<BarcodeLookup, { found: 'product' }>['product'], alias?: string): FoodFormProps['initial'] {
  return {
    name: p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? `${p.brand} ${p.name}` : p.name,
    alias,
    kcalPer100g: p.kcalPer100g !== undefined ? Math.round(p.kcalPer100g * 10) / 10 : undefined,
    servingGrams: p.servingGrams,
    ...servingUnit(p.servingText, p.servingGrams),
    barcode: p.barcode,
    allergens: p.allergens,
  };
}


/** "2 tbsp (32 g)" with 32 g -> 16 g per tbsp, so tbsp lines use the label weight. */
function servingUnit(text?: string, grams?: number): { unitGrams?: { unit: Unit; grams: number } } {
  if (!text || !grams) return {};
  const m = text.trim().match(/^([\d.\/\s½¼¾⅓⅔]+)\s*([a-zA-Z]+)/);
  if (!m) return {};
  const qty = parseQuantity(m[1].trim());
  const unit = normalizeUnit(m[2]);
  if (!qty || !unit || unit === 'g' || unit === 'kg' || unit === 'serving') return {};
  return { unitGrams: { unit, grams: Math.round((grams / qty) * 100) / 100 } };
}
