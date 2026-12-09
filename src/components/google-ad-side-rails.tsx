'use client';

import { useUserRole } from '@/firebase/auth/use-user-role';

export function GoogleAdSideRails() {
  const { role, roleData, isLoading } = useUserRole();
  const isHubSeller = role === 'seller' && roleData?.sellerType?.trim().toUpperCase() === 'HUB';

  if (isLoading || role === 'admin' || isHubSeller) {
    return null;
  }

  return (
    <>
      <aside className="google-ad-rail google-ad-rail--left" aria-label="Spazio pubblicitario Google" />
      <aside className="google-ad-rail google-ad-rail--right" aria-label="Spazio pubblicitario Google" />
    </>
  );
}
