import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, FileText, ImagePlus, ScanBarcode } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { normalizeBarcode, type BarcodeLookup } from '@mbft/shared';
import { apiClient, getErrorMessage, type ApiResponse } from '@/api/client';
import { canLiveScan, decodePhoto, startLiveScan } from '@/lib/barcode';
import { photoToDataUrl } from '@/lib/images';
import { cn } from '@/lib/utils';
import { ErrorText, Spinner } from './ui';
import type { FoodFormProps } from './FoodForm';
import { parseServingText, productLabel } from '@mbft/shared';

type CameraState = 'idle' | 'starting' | 'on' | 'denied' | 'failed' | 'unsupported';

/**
 * Scan a package barcode (live camera, photo, or typed digits) and look it up.
 * The camera starts only when asked, and every way it can be unavailable has its own message and a way forward.
 * Calls onResult with either a saved food or a product from Open Food Facts / USDA.
 * onNotFound gets the code so the user can add the food by hand.
 */
export function BarcodeScanner({ onResult, onNotFound }: { onResult: (r: BarcodeLookup) => void; onNotFound: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef<() => void>();
  const [camera, setCamera] = useState<CameraState>(canLiveScan() ? 'idle' : 'unsupported');
  const [digits, setDigits] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notFound, setNotFound] = useState<string>();

  const stopCamera = () => {
    stopRef.current?.();
    stopRef.current = undefined;
  };
  useEffect(() => stopCamera, []);

  const lookup = async (raw: string) => {
    const code = normalizeBarcode(raw);
    if (code.length < 8) return setError('A barcode has at least 8 digits. Check the number under the bars.');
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

  const startCamera = async () => {
    if (!videoRef.current || camera === 'starting' || camera === 'on') return;
    setCamera('starting');
    setError(undefined);
    try {
      const c = await startLiveScan(videoRef.current, (code) => {
        stopCamera();
        setCamera('idle');
        void lookup(code);
      });
      stopRef.current = () => c.stop();
      setCamera('on');
    } catch (e) {
      const name = (e as { name?: string })?.name;
      setCamera(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'failed');
    }
  };

  const onPhoto = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError(undefined);
    setNotFound(undefined);
    let code: string;
    try {
      code = await decodePhoto(file);
    } catch {
      setBusy(false);
      setError('No barcode was found in that photo. Try closer and in good light, or type the digits.');
      return;
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
    await lookup(code);
  };

  const cameraMessage: Partial<Record<CameraState, { title: string; body: string }>> = {
    unsupported: { title: 'The live camera is not available here', body: 'It needs the app opened over https in a browser that allows camera use. You can still take a photo of the barcode or type its digits.' },
    denied: { title: 'Camera permission is off', body: 'Allow the camera for this site in your browser settings and try again, or take a photo of the barcode, or type its digits.' },
    failed: { title: 'The camera could not start', body: 'Another app may be using it. Try again, or take a photo of the barcode, or type its digits.' },
  };
  const msg = cameraMessage[camera];

  return (
    <div className="flex flex-col gap-4">
      <div className={cn('relative overflow-hidden rounded-2xl bg-black', camera !== 'on' && camera !== 'starting' && 'hidden')}>
        <video ref={videoRef} className="aspect-[4/3] w-full object-cover" muted playsInline />
        <div aria-hidden className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-red-500/80" />
        <p role="status" className="absolute inset-x-0 bottom-2 text-center text-[13px] text-white">
          {camera === 'starting' ? 'Starting the camera…' : 'Point at the barcode'}
        </p>
      </div>
      {camera === 'on' && (
        <button type="button" className="btn-secondary" onClick={() => { stopCamera(); setCamera('idle'); }}>
          Stop camera
        </button>
      )}

      {msg && (
        <div role="status" className="rounded-2xl bg-amber-50 p-3 text-amber-900">
          <p className="flex items-center gap-2 text-sm font-semibold"><CameraOff className="h-4 w-4 shrink-0" aria-hidden /> {msg.title}</p>
          <p className="mt-1 text-[13px]">{msg.body}</p>
        </div>
      )}

      {(camera === 'idle' || camera === 'denied' || camera === 'failed') && (
        <button type="button" className={camera === 'idle' ? 'btn-primary' : 'btn-secondary'} onClick={startCamera} disabled={busy}>
          <ScanBarcode className="h-5 w-5" aria-hidden /> {camera === 'idle' ? 'Scan with the camera' : 'Try the camera again'}
        </button>
      )}

      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" tabIndex={-1} aria-hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
      <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()} disabled={busy}>
        <Camera className="h-5 w-5" aria-hidden /> Take a photo of the barcode
      </button>

      <form
        className="flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void lookup(digits);
        }}
      >
        <label className="label flex min-w-0 flex-1 flex-col gap-1.5">
          Or type the digits
          <input className="input num" inputMode="numeric" autoComplete="off" placeholder="e.g. 0055000123456" value={digits} onChange={(e) => setDigits(e.target.value)} />
        </label>
        <button type="submit" className="btn-primary shrink-0" disabled={busy || !digits.trim()}>
          Look up
        </button>
      </form>

      {busy && <Spinner label="Looking up the product" />}
      <ErrorText>{error}</ErrorText>

      {notFound && (
        <div role="status" className="flex flex-col gap-2 rounded-2xl bg-elevated p-3 text-sm">
          <p className="font-semibold">No product found for {notFound}</p>
          <p className="text-[13px] text-slate-700">It is not in Open Food Facts or USDA. Add it once from the label and this barcode will find it next time. Nothing has been saved.</p>
          <button type="button" className="btn-primary self-start" onClick={() => onNotFound(notFound)}>
            Add it from the label
          </button>
        </div>
      )}

      <LabelPhotos onResult={onResult} />
    </div>
  );
}

/** Turn a scanned product into FoodForm prefill. Label-style values ("120 kcal per 1 pouch, 128 ml") are used when the source has them. */
export function productToInitial(p: Extract<BarcodeLookup, { found: 'product' }>['product'], alias?: string): FoodFormProps['initial'] {
  const label = productLabel(p);
  const sv = parseServingText(p.servingText);
  const from = p.source === 'label' ? 'your label photos' : p.source === 'usda' ? 'the USDA database' : 'Open Food Facts, a public product database';
  return {
    name: !p.name ? '' : p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? `${p.brand} ${p.name}` : p.name,
    nameMissing: !p.name,
    alias,
    label,
    kcalPer100g: !label && p.kcalPer100g !== undefined ? Math.round(p.kcalPer100g * 10) / 10 : undefined,
    servingGrams: p.servingGrams,
    ...(p.servingGrams && sv.household ? { unitGrams: { unit: sv.household.unit, grams: Math.round((p.servingGrams / sv.household.qty) * 100) / 100 } } : {}),
    barcode: p.barcode,
    allergens: p.allergens,
    notes: p.ingredients ? `Ingredients: ${p.ingredients}`.slice(0, 500) : undefined,
    checkNote: `Filled in from ${from}. It can be wrong or out of date: check the name, calories and allergens against your package before saving.`,
  };
}

/**
 * Photograph the nutrition facts / ingredients and let the server read them (Grok).
 * One step: as soon as a photo is taken or picked it is read, and the result opens in the food form.
 */
function LabelPhotos({ onResult }: { onResult: (r: BarcodeLookup) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { data: status } = useQuery({
    queryKey: ['label-status'],
    queryFn: async () => (await apiClient.get<ApiResponse<{ enabled: boolean }>>('/foods/label/status')).data.data,
    staleTime: Infinity,
  });
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  if (!status?.enabled) return null;

  const read = async (images: string[]) => {
    setBusy(true);
    setError(undefined);
    try {
      const res = await apiClient.post<ApiResponse<BarcodeLookup>>('/foods/label', { images }, { timeout: 90000 });
      onResult(res.data.data);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onPick = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(undefined);
    setBusy(true);
    let urls: string[];
    try {
      urls = (await Promise.all([...files].map((f) => photoToDataUrl(f)))).slice(0, 4);
    } catch {
      setBusy(false);
      setError('That photo could not be opened. Try taking it again.');
      return;
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
    setPhotos(urls);
    await read(urls);
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-elevated/60 p-3 ring-1 ring-slate-200">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <FileText className="h-4 w-4" aria-hidden /> No barcode? Photograph the label
      </p>
      <p className="hint">Take one photo that shows the nutrition facts, and the ingredients if they fit. It is sent to Grok (xAI) and read straight away, and you check the result before anything is saved.</p>
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" tabIndex={-1} aria-hidden onChange={(e) => onPick(e.target.files)} />
      {busy ? (
        <div className="flex items-center gap-3">
          {photos[0] && <img src={photos[0]} alt="" className="h-12 w-12 rounded-lg object-cover" />}
          <Spinner label="Reading the label" />
        </div>
      ) : (
        <button type="button" className="btn-primary text-sm" onClick={() => fileRef.current?.click()}>
          <ImagePlus className="h-4 w-4" aria-hidden /> {error && photos.length ? 'Take another photo' : 'Take a photo of the label'}
        </button>
      )}
      {error && photos.length > 0 && !busy && (
        <button type="button" className="btn-secondary text-sm" onClick={() => read(photos)}>
          Try the same photo again
        </button>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
