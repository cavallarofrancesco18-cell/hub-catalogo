import type { Vehicle } from '@/lib/types';
import { getVehicleAddedAt, parseDateValue } from '@/lib/utils';

const DAY_MS = 24 * 60 * 60 * 1000;
const LISTING_DAYS = 30;

// Gli annunci precedenti all'introduzione di listingSaleStartedAt usano la data di creazione.
export function getListingStart(
  vehicle: Pick<Vehicle, 'listingSaleStartedAt' | 'createdAt' | 'data_inserimento'>
) {
  return parseDateValue(vehicle.listingSaleStartedAt) ?? getVehicleAddedAt(vehicle);
}

export function getListingCountdown(startedAt: unknown, now: number) {
  const start = parseDateValue(startedAt);
  if (!start || !Number.isFinite(now)) return null;

  const remainingMs = start.getTime() + LISTING_DAYS * DAY_MS - now;
  const days = Math.min(LISTING_DAYS, Math.max(0, Math.ceil(remainingMs / DAY_MS)));
  return {
    days,
    nextUpdateMs: days > 0 ? Math.min(DAY_MS, Math.max(1, remainingMs - (days - 1) * DAY_MS)) : null,
  };
}
