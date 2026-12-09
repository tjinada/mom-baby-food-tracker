import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { apiClient, getErrorMessage, type ApiResponse } from '@/api/client';
import { ErrorText } from './ui';

interface XaiStatus {
  apiKey: boolean;
  signedIn: boolean;
  pending: { userCode: string; url: string; expiresAt: number } | null;
  error: string | null;
}

/** Settings section: sign in with SuperGrok so label photos can be read. */
export function GrokSignIn() {
  const qc = useQueryClient();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const { data: s } = useQuery({
    queryKey: ['xai-status'],
    queryFn: async () => (await apiClient.get<ApiResponse<XaiStatus>>('/xai/status')).data.data,
    refetchInterval: (q) => (q.state.data?.pending ? 3000 : false),
  });

  useEffect(() => {
    qc.invalidateQueries({ queryKey: ['label-status'] });
  }, [s?.signedIn, s?.apiKey, qc]);

  const post = async (url: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await apiClient.post(url);
      await qc.invalidateQueries({ queryKey: ['xai-status'] });
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card flex flex-col gap-3 p-4">
      <h2 className="section-title">Label photos</h2>
      <p className="hint">Reading a photo of a nutrition label sends that photo to Grok (xAI). Sign in once with your SuperGrok account and it stays signed in on your server. Meals, reactions and weights are never sent.</p>
      {!s ? null : s.apiKey ? (
        <p className="text-sm">Using the xAI API key from the server settings.</p>
      ) : s.signedIn ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-ok">Signed in with SuperGrok</span>
          <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => post('/xai/logout')}>
            Sign out
          </button>
        </div>
      ) : s.pending ? (
        <div className="flex flex-col gap-2 rounded-2xl bg-elevated p-3">
          <p className="text-sm">Open the xAI sign-in page and confirm this code:</p>
          <p className="text-center font-mono text-2xl font-bold tracking-widest">{s.pending.userCode}</p>
          <a href={s.pending.url} target="_blank" rel="noreferrer" className="btn-primary">
            <ExternalLink className="h-4 w-4" /> Open xAI sign-in
          </a>
          <p className="hint">This page updates by itself once you approve.</p>
        </div>
      ) : (
        <button type="button" className="btn-primary" disabled={busy} onClick={() => post('/xai/login')}>
          Sign in with SuperGrok
        </button>
      )}
      <ErrorText>{error ?? s?.error ?? undefined}</ErrorText>
    </section>
  );
}
