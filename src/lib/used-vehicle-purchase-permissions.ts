import type { Role } from '@/firebase/auth/use-user-role';

export function canManageUsedVehiclePurchase(role: Role, sellerType?: string | null) {
  return role === 'admin' || (role === 'seller' && sellerType?.trim().toUpperCase() === 'HUB');
}
