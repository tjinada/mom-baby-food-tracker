import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Camera, CameraOff, FileText, ImagePlus, PencilLine, ScanBarcode, X } from 'lucide-react';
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
 * Add a packaged food, three ways in this order: by hand, from a photo of the label, or from its barcode
 * (live camera, photo, or typed digits).
 * The camera starts only when asked, and every way it can be unavailable has its own message and a way forward.
 * Calls onResult with either a saved food or a product from Open Food Facts / USDA.
 * onNotFound gets the code so the user can add the food by hand.
 */
export function BarcodeScanner({ onResult, onNotFound, onManual }: { onResult: (r: BarcodeLookup) => void; onNotFound: (code: string) => void; onManual?: () => void }) {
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
      {/* 1. By hand */}
      {onManual && (
        <section className="flex flex-col gap-2 rounded-2xl bg-elevated/60 p-3 ring-1 ring-slate-200" aria-label="Enter it by hand">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <PencilLine className="h-4 w-4" aria-hidden /> Enter it by hand
          </p>
          <p className="hint">Type the name and the calories from the package yourself.</p>
          <button type="button" className="btn-secondary" onClick={onManual}>
            <PencilLine className="h-5 w-5" aria-hidden /> Enter it by hand
          </button>
        </section>
      )}

      {/* 2. Photo of the label */}
      <LabelPhotos onResult={onResult} />

      {/* 3. Barcode */}
      <section className="flex flex-col gap-3 rounded-2xl bg-elevated/60 p-3 ring-1 ring-slate-200" aria-label="Scan the barcode">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <ScanBarcode className="h-4 w-4" aria-hidden /> Scan the barcode
        </p>
        <p className="hint">Looks the product up in public databases. Their figures can be wrong or missing, so check them against the package.</p>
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
          <button type="button" className="btn-secondary" onClick={startCamera} disabled={busy}>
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
      </section>
    </div>
  );
}

/** Turn a scanned product into FoodForm prefill. Label-style values ("120 kcal per 1 pouch, 128 ml") are used when the source has them. */
export function productToInitial(p: Extract<BarcodeLookup, { found: 'product' }>['product'], alias?: string): FoodFormProps['initial'] {
  const label = productLabel(p);
  const sv = parseServingText(p.servingText);
  const from = p.source === 'label' ? 'your label photos' : p.source === 'usda' ? 'the USDA database' : 'Open Food Facts, a public product database';
  const base = {
    name: !p.name ? '' : p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? `${p.brand} ${p.name}` : p.name,
    nameMissing: !p.name,
    alias,
    barcode: p.barcode,
    allergens: p.allergens,
    notes: p.ingredients ? `Ingredients: ${p.ingredients}`.slice(0, 500) : undefined,
    checkNote: `Filled in from ${from}. It can be wrong or out of date: check the name, calories and allergens against your package before saving.`,
  };
  const r1 = (n: number) => Math.round(n * 10) / 10;

  // Formula: the powder figure (per 100 g) and the mixed figure (per 100 ml) are different foods and are never swapped
  if (p.category === 'formula') {
    const powder = p.kcalPer100g !== undefined ? { kcalPer100g: r1(p.kcalPer100g) } : undefined;
    const mixed = p.kcalPer100ml !== undefined ? { label: { kcal: r1(p.kcalPer100ml), qty: 100, unit: 'ml' as const } } : label ? { label } : undefined;
    // A tin with a per-100 g column is powder even if the reader did not say so
    const prep = p.prep ?? (powder ? 'powder' : 'prepared');
    const mine = prep === 'powder' ? powder : mixed;
    return {
      ...base,
      category: 'formula',
      prep,
      byType: { ...(powder ? { formula_powder: powder } : {}), ...(mixed ? { formula_prepared: mixed } : {}) },
      kcalPer100g: mine && 'kcalPer100g' in mine ? mine.kcalPer100g : undefined,
      label: mine && 'label' in mine ? mine.label : undefined,
      ...(prep === 'powder' && p.scoopGrams ? { unitGrams: { unit: 'scoop' as const, grams: p.scoopGrams } } : {}),
    };
  }

  return {
    ...base,
    label,
    kcalPer100g: !label && p.kcalPer100g !== undefined ? r1(p.kcalPer100g) : undefined,
    servingGrams: p.servingGrams,
    ...(p.servingGrams && sv.household ? { unitGrams: { unit: sv.household.unit, grams: Math.round((p.servingGrams / sv.household.qty) * 100) / 100 } } : {}),
  };
}

/**
 * Photograph the nutrition facts / ingredients and let the server read them (Grok).
 * One photo is read as soon as it is taken. "Use several photos" collects up to four first (front, nutrition facts, ingredients).
 * While reading, the parent sees what is happening, how long it has taken, and can cancel.
 */
const MAX_LABEL_PHOTOS = 4;

function LabelPhotos({ onResult }: { onResult: (r: BarcodeLookup) => void }) {
  const oneRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController>();
  const { data: status } = useQuery({
    queryKey: ['label-status'],
    queryFn: async () => (await apiClient.get<ApiResponse<{ enabled: boolean }>>('/foods/label/status')).data.data,
    staleTime: Infinity,
  });
  const [photos, setPhotos] = useState<string[]>([]);
  const [several, setSeveral] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!busy) return;
    setSeconds(0);
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);
  useEffect(() => () => abortRef.current?.abort(), []);

  if (!status?.enabled) return null;

  const read = async (images: string[]) => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setError(undefined);
    try {
      const post = () => apiClient.post<ApiResponse<BarcodeLookup>>('/foods/label', { images }, { timeout: 170000, signal: ctrl.signal });
      let res;
      try {
        res = await post();
      } catch (e) {
        // A proxy in front of the server dropped the request (502/504). Reading a photo saves nothing, so it is safe to send once more.
        const st = axios.isAxiosError(e) ? e.response?.status : undefined;
        if (ctrl.signal.aborted || !(st === 502 || st === 504)) throw e;
        await new Promise((r) => setTimeout(r, 1200));
        res = await post();
      }
      onResult(res.data.data);
    } catch (e) {
      if (ctrl.signal.aborted) setError('Stopped. Nothing was read or saved.');
      else if (axios.isAxiosError(e) && !e.response) setError(e.code === 'ECONNABORTED' ? 'Reading took too long and was stopped. Try again, or use fewer photos.' : 'The app could not reach its server. Check your connection and try again. Your photos are still here.');
      else setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const toUrls = async (files: FileList | null, input: HTMLInputElement | null): Promise<string[] | undefined> => {
    if (!files?.length) return undefined;
    setError(undefined);
    try {
      return await Promise.all([...files].map((f) => photoToDataUrl(f)));
    } catch {
      setError('That photo could not be opened. Try taking it again.');
      return undefined;
    } finally {
      if (input) input.value = '';
    }
  };

  /** One photo: read it straight away. */
  const onOne = async (files: FileList | null) => {
    const urls = await toUrls(files, oneRef.current);
    if (!urls) return;
    setPhotos(urls.slice(0, 1));
    await read(urls.slice(0, 1));
  };
  /** Several photos: collect them, read when asked. */
  const onMore = async (files: FileList | null) => {
    const urls = await toUrls(files, moreRef.current);
    if (!urls) return;
    setPhotos((p) => [...p, ...urls].slice(0, MAX_LABEL_PHOTOS));
  };

  const waiting =
    seconds < 8 ? 'Sending to Grok and reading. This usually takes 5 to 20 seconds.'
    : seconds < 25 ? 'Still reading. Grok is working through the label.'
    : seconds < 60 ? 'This is taking longer than usual. If the connection dropped, it is tried once more automatically.'
    : 'Still waiting. You can keep waiting or cancel and try again.';

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-elevated/60 p-3 ring-1 ring-slate-200">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <FileText className="h-4 w-4" aria-hidden /> Photograph the label
      </p>
      <p className="hint">
        {several
          ? `Add up to ${MAX_LABEL_PHOTOS} photos, for example the front, the nutrition facts and the ingredients, then read them together.`
          : 'Take one photo that shows the nutrition facts and it is read straight away.'}{' '}
        Photos are sent to Grok (xAI), and you check the result before anything is saved.
      </p>
      <input ref={oneRef} type="file" accept="image/*" capture="environment" className="hidden" tabIndex={-1} aria-hidden data-label-input="one" onChange={(e) => onOne(e.target.files)} />
      <input ref={moreRef} type="file" accept="image/*" multiple className="hidden" tabIndex={-1} aria-hidden data-label-input="several" onChange={(e) => onMore(e.target.files)} />

      {photos.length > 0 && (several || busy || error) && (
        <div className="flex flex-wrap gap-4 pt-2">
          {photos.map((src, i) => (
            <span key={i} className="relative">
              <img src={src} alt={`Label photo ${i + 1}`} className="h-16 w-16 rounded-lg object-cover" />
              {several && !busy && (
                <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((_, j) => j !== i))} className="absolute -right-4 -top-4 flex h-11 w-11 items-center justify-center">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-slate-50 ring-2 ring-surface"><X className="h-3.5 w-3.5" aria-hidden /></span>
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {busy ? (
        <div className="flex flex-col gap-2">
          <div role="status" aria-live="polite" className="flex items-center gap-3 text-[13px] text-slate-700">
            <span className="h-6 w-6 shrink-0 animate-spin rounded-full border-[3px] border-slate-200 border-t-primary-400" aria-hidden />
            <span>
              <span className="font-semibold text-slate-900">Reading {photos.length === 1 ? 'the photo' : `${photos.length} photos`}… {seconds} s</span>
              <br />
              {waiting}
            </span>
          </div>
          <button type="button" className="btn-secondary text-sm" onClick={() => abortRef.current?.abort()}>
            Cancel
          </button>
        </div>
      ) : several ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary text-sm" disabled={photos.length >= MAX_LABEL_PHOTOS} onClick={() => moreRef.current?.click()}>
              <ImagePlus className="h-4 w-4" aria-hidden /> {photos.length ? 'Add another' : 'Add a photo'}
            </button>
            <button type="button" className="btn-primary text-sm" disabled={!photos.length} onClick={() => read(photos)}>
              {photos.length > 1 ? `Read ${photos.length} photos` : 'Read the photo'}
            </button>
          </div>
          {photos.length >= MAX_LABEL_PHOTOS && <p className="hint">That is the most photos that can be read at once.</p>}
          <button type="button" className="btn-ghost self-start text-sm" onClick={() => { setSeveral(false); setPhotos([]); setError(undefined); }}>
            Back to one photo
          </button>
        </>
      ) : (
        <>
          <button type="button" className="btn-primary text-sm" onClick={() => oneRef.current?.click()}>
            <Camera className="h-4 w-4" aria-hidden /> {error && photos.length ? 'Take another photo' : 'Take a photo of the label'}
          </button>
          {error && photos.length > 0 && (
            <button type="button" className="btn-secondary text-sm" onClick={() => read(photos)}>
              Try the same photo again
            </button>
          )}
          <button type="button" className="btn-secondary text-sm" onClick={() => { setSeveral(true); setError(undefined); }}>
            <ImagePlus className="h-4 w-4" aria-hidden /> Use several photos
          </button>
        </>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
