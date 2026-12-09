export const VEHICLE_PRICE_ORDER_ERROR = 'Il prezzo commerciante non può essere superiore al prezzo pubblico.';

export function isVehiclePriceOrderValid(publicPrice: unknown, merchantPrice: unknown) {
  return typeof publicPrice !== 'number' || typeof merchantPrice !== 'number' || merchantPrice <= publicPrice;
}

export class VehiclePriceOrderError extends Error {
  constructor() {
    super(VEHICLE_PRICE_ORDER_ERROR);
    this.name = 'VehiclePriceOrderError';
  }
}
