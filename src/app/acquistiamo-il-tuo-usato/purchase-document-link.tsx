'use client';

import Link from 'next/link';
import { FileText } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useUserRole } from '@/firebase';
import { canManageUsedVehiclePurchase } from '@/lib/used-vehicle-purchase-permissions';

export function PurchaseDocumentLink() {
  const { role, roleData, isLoading } = useUserRole();

  if (isLoading || !canManageUsedVehiclePurchase(role, roleData?.sellerType)) return null;

  return (
    <Button asChild variant="outline" className="text-slate-950">
      <Link href="/acquistiamo-il-tuo-usato/documento">
        <FileText className="mr-2 h-4 w-4" />
        Documento acquisto veicolo
      </Link>
    </Button>
  );
}
