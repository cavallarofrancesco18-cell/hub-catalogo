'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';

import { isSellerReferralToken, readSellerReferral, saveSellerReferral, SELLER_REFERRAL_PARAMETER, SELLER_REFERRAL_STORAGE_KEY } from '@/lib/seller-referral';

type ReferralState = 'none' | 'checking' | 'active' | 'expired' | 'unavailable' | 'error';

export function SellerReferralTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlToken = searchParams.get(SELLER_REFERRAL_PARAMETER);
  const [state, setState] = useState<ReferralState>(urlToken ? 'checking' : 'none');
  const [token, setToken] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');
  const [refresh, setRefresh] = useState(0);
  const isCatalogPage = pathname === '/' || pathname === '/auto' ||
    (pathname.startsWith('/auto/') && !pathname.includes('/contratto'));

  useEffect(() => {
    if (!isCatalogPage) {
      setState('none');
      return;
    }

    let active = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const check = async () => {
      try {
        let currentToken: string | null;
        const sessionToken = readSellerReferral(window.sessionStorage);
        if (urlToken) {
          if (!isSellerReferralToken(urlToken)) {
            setState('unavailable');
            return;
          }
          saveSellerReferral(window.localStorage, urlToken);
          saveSellerReferral(window.sessionStorage, urlToken);
          currentToken = urlToken;
        } else {
          currentToken = readSellerReferral(window.localStorage);
        }
        setToken(currentToken);
        if (!currentToken) {
          setState('none');
          return;
        }
        setState('checking');
        const response = await fetch('/api/seller-referral/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: currentToken }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('REFERRAL_STATUS_FAILED');
        const result: { status?: string; expiresAt?: number | null } = await response.json();
        if (!active) return;
        if (result.status !== 'active' && result.status !== 'expired' && result.status !== 'unavailable') {
          throw new Error('INVALID_REFERRAL_STATUS');
        }
        if (result.status === 'expired' && !urlToken && sessionToken !== currentToken) {
          window.localStorage.removeItem(SELLER_REFERRAL_STORAGE_KEY);
          setToken(null);
          setState('none');
          return;
        }
        if (result.status === 'active') saveSellerReferral(window.sessionStorage, currentToken);
        setState(result.status);
        if (result.status === 'active' && typeof result.expiresAt === 'number') {
          const delay = Math.max(0, Math.min(result.expiresAt - Date.now(), 2_147_483_647));
          timeout = setTimeout(() => setRefresh(value => value + 1), delay);
        }
      } catch (error) {
        if (!active) return;
        console.error('Verifica link seller fallita:', error);
        setState('error');
      }
    };
    void check();
    return () => {
      active = false;
      controller.abort();
      if (timeout) clearTimeout(timeout);
    };
  }, [isCatalogPage, pathname, urlToken, refresh]);

  const requestRenewal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!token || sending) return;
    setSending(true);
    setMessage('');
    try {
      const response = await fetch('/api/seller-referral/request-renewal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, email, privacyAccepted }),
      });
      const result: { error?: string } = await response.json();
      if (!response.ok) {
        if (result.error === 'REFERRAL_ACTIVE') {
          setRefresh(value => value + 1);
          return;
        }
        throw new Error(result.error || 'RENEWAL_REQUEST_FAILED');
      }
      setMessage('Richiesta inviata al seller. Dopo la sua approvazione, premi “Verifica riconvalida”.');
    } catch (error) {
      console.error('Richiesta riconvalida fallita:', error);
      setMessage(error instanceof Error && error.message === 'RATE_LIMITED'
        ? 'Una richiesta è stata inviata di recente. Attendi un minuto prima di riprovare.'
        : 'Invio non riuscito. Riprova o contatta il seller.');
    } finally {
      setSending(false);
    }
  };

  if (!isCatalogPage || state === 'none' || state === 'active') return null;
  if (state === 'checking') {
    return (
      <div role="status" aria-label="Caricamento" className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950">
        <Loader2 aria-hidden="true" className="h-8 w-8 animate-spin text-white" />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950 p-4 text-slate-900">
      <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
        <h1 className="text-xl font-semibold">
          {state === 'expired' ? 'Link scaduto' : 'Link non disponibile'}
        </h1>
        {state === 'expired' ? (
          <>
            <p className="text-sm">Per continuare, chiedi al seller di riconvalidare il link. L’approvazione riattiverà lo stesso link per tutti i destinatari.</p>
            <form onSubmit={requestRenewal} className="space-y-4">
              <label className="block text-sm font-medium">
                La tua email
                <input type="email" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} className="mt-1 w-full rounded-md border p-2" />
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" required checked={privacyAccepted} onChange={event => setPrivacyAccepted(event.target.checked)} />
                <span>Ho letto la <Link href="/privacy-policy" target="_blank" className="underline">Privacy Policy</Link> e accetto l’invio della mia email al seller per la riconvalida.</span>
              </label>
              <button type="submit" disabled={sending} className="w-full rounded-md bg-blue-700 p-3 font-semibold text-white disabled:opacity-50">
                {sending ? 'Invio in corso...' : 'Richiedi riconvalida'}
              </button>
            </form>
            {message ? <p role="status" className="text-sm">{message}</p> : null}
            <button type="button" onClick={() => setRefresh(value => value + 1)} className="w-full rounded-md border p-3 font-semibold">Verifica riconvalida</button>
          </>
        ) : state === 'error' ? (
          <>
            <p className="text-sm">Non è stato possibile verificare il link. Riprova tra poco.</p>
            <button type="button" onClick={() => setRefresh(value => value + 1)} className="w-full rounded-md border p-3 font-semibold">Riprova</button>
          </>
        ) : state === 'unavailable' ? (
          <p className="text-sm">Il link non è valido o il seller non è disponibile. Contatta il seller.</p>
        ) : null}
      </div>
    </div>
  );
}
