'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

import { useUser } from '@/firebase';
import { Button } from '@/components/ui/button';

export default function ApproveSellerReferralPage() {
  const { id } = useParams<{ id: string }>();
  const { user, isUserLoading } = useUser();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const approve = async () => {
    if (!user || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/seller-referral/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ requestId: id }),
      });
      const result: { expiresAt?: number; error?: string } = await response.json();
      if (!response.ok || typeof result.expiresAt !== 'number') throw new Error(result.error || 'APPROVAL_FAILED');
      setMessage(`Link riconvalidato fino al ${new Date(result.expiresAt).toLocaleString('it-IT')}. Avvisa il cliente: può riaprire il link o verificare la riconvalida.`);
    } catch (error) {
      console.error('Approvazione riconvalida fallita:', error);
      setMessage(error instanceof Error && error.message === 'APPROVAL_ALREADY_USED'
        ? 'Questa richiesta è già stata utilizzata e il link è nuovamente scaduto. Il cliente deve inviare una nuova richiesta.'
        : error instanceof Error && error.message === 'AUTH_UNAVAILABLE'
          ? 'Autenticazione server non disponibile. Contatta l’amministratore.'
          : 'Impossibile approvare la richiesta. Verifica di aver effettuato l’accesso con il seller corretto e riprova.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="container mx-auto max-w-xl space-y-5 px-4 py-12">
      <h1 className="text-2xl font-bold">Riconvalida link catalogo</h1>
      <p>Approvando, riattivi lo stesso link per tutti i suoi destinatari per 15 giorni.</p>
      {isUserLoading ? <p>Verifica accesso...</p> : user ? (
        <Button type="button" onClick={() => void approve()} disabled={busy}>
          {busy ? 'Approvazione in corso...' : 'Approva riconvalida'}
        </Button>
      ) : (
        <p>Accedi con il tuo account seller, quindi riapri il link ricevuto via email. <Link href="/admin/login" className="underline">Accedi</Link></p>
      )}
      {message ? <p role="status">{message}</p> : null}
    </div>
  );
}
