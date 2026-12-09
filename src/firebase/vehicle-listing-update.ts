import { FirebaseError } from 'firebase/app';
import { runTransaction, serverTimestamp, type DocumentData, type DocumentReference, type UpdateData } from 'firebase/firestore';

import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import { updateDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { isVehiclePriceOrderValid, VehiclePriceOrderError } from '@/lib/vehicle-pricing';

export function updateVehicleWithListingStart(
  vehicleRef: DocumentReference<DocumentData>,
  data: UpdateData<DocumentData> & { stato?: string },
) {
  const updatesPrice = 'prezzo' in data || 'prezzoPrivati' in data;
  if (data.stato !== 'In vendita' && !updatesPrice) {
    return updateDocumentNonBlocking(vehicleRef, data);
  }

  return runTransaction(vehicleRef.firestore, async transaction => {
    const snapshot = await transaction.get(vehicleRef);
    if (!snapshot.exists()) throw new Error('Veicolo non trovato.');
    const current = snapshot.data();
    const publicPrice = 'prezzo' in data ? data.prezzo : current.prezzo;
    const merchantPrice = 'prezzoPrivati' in data ? data.prezzoPrivati : current.prezzoPrivati;
    const pricesChanged = publicPrice !== current.prezzo || merchantPrice !== current.prezzoPrivati;
    if (updatesPrice && pricesChanged && !isVehiclePriceOrderValid(publicPrice, merchantPrice)) {
      throw new VehiclePriceOrderError();
    }
    transaction.update(vehicleRef, {
      ...data,
      ...(data.stato === 'In vendita' && current.listingSaleStartedAt === null
        ? { listingSaleStartedAt: serverTimestamp() }
        : {}),
    });
  }).catch(error => {
    if (error instanceof FirebaseError && error.code === 'permission-denied') {
      errorEmitter.emit('permission-error', new FirestorePermissionError({
        path: vehicleRef.path,
        operation: 'update',
        requestResourceData: data,
      }));
    }
    throw error;
  });
}
