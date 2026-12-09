export const PURCHASE_FOLDER_ID = 'vetture-acquistate';
export const PURCHASE_DOCUMENT_PREFIX = 'acquisto-usato-';

export function normalizePurchasePlate(value: string): string {
  return value.trim().toUpperCase().replace(/[\s_-]+/g, '');
}

export function purchaseDocumentId(plate: string): string | null {
  const normalized = normalizePurchasePlate(plate);
  return /^[A-Z0-9]{5,12}$/.test(normalized)
    ? `${PURCHASE_DOCUMENT_PREFIX}${normalized.toLowerCase()}`
    : null;
}

export type PurchasedVehicleData = {
  marca: string;
  modello: string;
  immatricolazione: string;
  colore: string;
  km: string;
};
