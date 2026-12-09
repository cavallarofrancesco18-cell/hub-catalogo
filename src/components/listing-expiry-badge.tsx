'use client';

import { useEffect, useState } from 'react';

import type { Vehicle } from '@/lib/types';
import { getListingCountdown, getListingStart } from '@/lib/listing-expiry';

export function ListingExpiryBadge({ vehicle, id }: { vehicle: Pick<Vehicle, 'stato' | 'listingSaleStartedAt' | 'createdAt' | 'data_inserimento'>; id: string }) {
  const startMs = getListingStart(vehicle)?.getTime() ?? null;
  const [days, setDays] = useState<number | null>(null);

  useEffect(() => {
    setDays(null);
    if (vehicle.stato !== 'In vendita' || startMs === null) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (timer) clearTimeout(timer);
      const countdown = getListingCountdown(startMs, Date.now());
      if (!countdown) {
        console.error('Data di pubblicazione annuncio non valida.');
        setDays(null);
        return;
      }
      setDays(countdown.days);
      if (countdown.nextUpdateMs !== null) timer = setTimeout(update, countdown.nextUpdateMs);
    };
    update();
    document.addEventListener('visibilitychange', update);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [vehicle.stato, startMs]);

  if (vehicle.stato !== 'In vendita' || days === null) return null;

  return (
    <span id={id} className="pointer-events-none absolute right-3 top-3 z-20 rounded-full bg-slate-950/85 px-3 py-1 text-xs font-semibold text-white shadow-lg">
      {days === 0 ? 'Scaduto · Chiedi se è ancora disponibile' : `Scade tra ${days} ${days === 1 ? 'giorno' : 'giorni'}`}
    </span>
  );
}
