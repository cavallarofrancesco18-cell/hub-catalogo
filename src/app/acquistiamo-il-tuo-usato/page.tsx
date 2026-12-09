import type { Metadata } from 'next';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { buildMetadata } from '@/lib/site';
import { PurchaseDocumentLink } from './purchase-document-link';

export const metadata: Metadata = buildMetadata(
  'Acquistiamo il tuo usato | AutoTrade HUB',
  'Contatta AutoTrade HUB per richiedere una valutazione e conoscere la possibilità di vendere il tuo veicolo usato.',
  '/acquistiamo-il-tuo-usato'
);

export default function AcquistiamoIlTuoUsatoPage() {
  return (
    <div className="bg-slate-50">
      <section className="bg-gradient-to-b from-slate-900 to-gray-900">
        <div className="mx-auto max-w-7xl px-4 py-16 text-white sm:px-6 lg:px-8 lg:py-24">
          <div className="max-w-3xl space-y-6">
            <PurchaseDocumentLink />
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-amber-400">Il tuo veicolo usato</p>
            <h1 className="text-4xl font-semibold tracking-[0.04em] sm:text-5xl">Acquistiamo il tuo usato</h1>
            <p className="text-lg leading-8 text-slate-300">
              Vuoi vendere il tuo veicolo? Su richiesta, possiamo valutare la possibilità di acquistarlo.
              Contattaci per parlarci del tuo usato: il nostro team ti fornirà le informazioni necessarie
              e valuterà con te i prossimi passi.
            </p>
            <Button asChild>
              <Link href="/contatti">Contattaci per una valutazione</Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
