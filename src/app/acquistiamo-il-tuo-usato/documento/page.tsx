'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useState } from 'react';
import { ArrowLeft, Loader2, Printer } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAuth, useUserRole } from '@/firebase';
import { canManageUsedVehiclePurchase } from '@/lib/used-vehicle-purchase-permissions';
import { brandingProfiles } from '@/lib/branding';
import { StatoUsoSheet } from './stato-uso-sheet';
import { calculatePurchaseTotals } from './purchase-totals';
import { purchaseDocumentId } from '@/lib/used-vehicle-purchase-archive';

const sections = [
  {
    title: 'Dati intestatario',
    fields: [
      { name: 'nome', label: 'Nome' },
      { name: 'cognome', label: 'Cognome' },
      { name: 'dataNascita', label: 'Data di nascita', type: 'date' },
      { name: 'codiceFiscale', label: 'Codice fiscale' },
      { name: 'indirizzo', label: 'Indirizzo di residenza' },
      { name: 'telefono', label: 'Telefono', type: 'tel' },
      { name: 'email', label: 'Email', type: 'email' },
    ],
  },
  {
    title: 'Marca e modello del veicolo',
    fields: [
      { name: 'marca', label: 'Marca' },
      { name: 'modello', label: 'Modello' },
      { name: 'targa', label: 'Targa' },
      { name: 'telaio', label: 'Telaio' },
      { name: 'immatricolazione', label: 'Data di immatricolazione', type: 'date' },
      { name: 'kw', label: 'kW', type: 'number', step: 'any' },
      { name: 'colore', label: 'Colore' },
      { name: 'km', label: 'Chilometri', type: 'number', step: '1' },
    ],
    declaration: { name: 'chilometri', text: 'Il cliente dichiara che i chilometri riportati corrispondono alla reale percorrenza del veicolo.' },
  },
  {
    title: 'Condizioni di vendita',
    fields: [
      { name: 'importoNetto', label: 'Importo veicolo netto (€)', type: 'number', step: '0.01' },
      { name: 'iva22', label: 'IVA 22% (€)', type: 'number', step: '0.01' },
      { name: 'iva40', label: 'IVA 40% (€)', type: 'number', step: '0.01' },
      { name: 'iva60', label: 'IVA 60% (€)', type: 'number', step: '0.01' },
      { name: 'minivoltura', label: 'Minivoltura (€)', type: 'number', step: '0.01' },
    ],
    declaration: { name: 'statoVeicolo', text: 'Il cliente dichiara che il veicolo è libero da ipoteche, fermi amministrativi e vizi occulti.' },
  },
  {
    title: 'Totali',
    fields: [
      { name: 'totaleCliente', label: 'Totale da saldare al cliente (€)', type: 'number', step: '0.01', calculated: true },
      { name: 'costoHub', label: 'Costo HUB (€)', type: 'number', step: '0.01', calculated: true },
    ],
  },
  {
    title: 'Coordinate bancarie del cliente',
    fields: [
      { name: 'iban', label: 'IBAN' },
    ],
    declaration: { name: 'intestazioneIban', text: 'Il cliente dichiara che l’IBAN indicato è a lui intestato.' },
  },
  {
    title: 'Note',
    fields: [{ name: 'noteContratto', label: 'Note', type: 'textarea' }],
  },
  {
    title: 'Luogo, data e firme',
    fields: [
      { name: 'luogo', label: 'Luogo' },
      { name: 'dataDocumento', label: 'Data', type: 'date' },
    ],
    signatures: true,
  },
] as const;

type Field = (typeof sections)[number]['fields'][number];
type FieldName = Field['name'];
type DeclarationName = 'chilometri' | 'statoVeicolo' | 'intestazioneIban';

function PurchasePreview({
  values,
  declarations,
}: {
  values: Partial<Record<FieldName, string>>;
  declarations: Partial<Record<DeclarationName, boolean>>;
}) {
  const company = brandingProfiles.default;

  return (
    <article className="purchase-print bg-white text-slate-950">
      <header className="purchase-header">
        <Image src={company.logoUrl} alt="Logo HUB" width={140} height={102} priority className="purchase-logo" />
        <div className="purchase-company">
          <strong>{company.companyName}</strong>
          <p>{company.companyAddress}</p>
          <p>P. IVA {company.companyVatNumber} · {company.companyPhone}</p>
          <p>{company.companyEmail}</p>
        </div>
      </header>
      <div className="purchase-heading">
        <p>Bozza provvisoria</p>
        <h2>Contratto d&apos;acquisto</h2>
      </div>
      {sections.map(section => (
        <section key={section.title} className="purchase-section">
          <h3>{section.title}</h3>
          <dl className="purchase-summary">
            {section.fields.map(field => {
              const value = values[field.name] || '';
              const display = 'type' in field && field.type === 'date' && value
                ? value.split('-').reverse().join('/')
                : value;
              return (
                <div key={field.name} className={'type' in field && field.type === 'textarea' ? 'purchase-wide-field' : undefined}>
                  <dt>{field.label}</dt>
                  <dd>{display || '—'}</dd>
                </div>
              );
            })}
          </dl>
          {'declaration' in section ? (
            <p className="purchase-declaration">
              <span className="purchase-check" aria-label={declarations[section.declaration.name] ? 'Selezionato' : 'Non selezionato'}>
                {declarations[section.declaration.name] ? 'X' : ''}
              </span>
              {section.declaration.text}
            </p>
          ) : null}
          {'signatures' in section ? (
            <div className="purchase-signatures">
              <div>Firma intestatario</div>
              <div>Firma acquirente (HUB)</div>
            </div>
          ) : null}
        </section>
      ))}
    </article>
  );
}

function PurchaseForm() {
  const auth = useAuth();
  const [values, setValues] = useState<Partial<Record<FieldName, string>>>({});
  const [declarations, setDeclarations] = useState<Partial<Record<DeclarationName, boolean>>>({});
  const [sheetReady, setSheetReady] = useState(false);
  const [printError, setPrintError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState('');
  const totals = calculatePurchaseTotals(values);
  const displayedValues = { ...values, totaleCliente: totals.totaleCliente, costoHub: totals.costoHub };
  const invalidAmounts = new Set<string>(totals.invalidFields);

  async function printDocument() {
    if (totals.invalidFields.length > 0) {
      setPrintError('Correggi gli importi non validi prima di stampare.');
      return;
    }
    const preview = document.querySelector<HTMLElement>('.purchase-print');
    if (!preview || preview.scrollHeight > preview.clientHeight + 1) {
      setPrintError('I dati della prima pagina superano lo spazio disponibile. Riduci i contenuti prima di stampare.');
      return;
    }
    const sheet = document.querySelector<HTMLElement>('.stato-uso-sheet');
    const fields = document.querySelectorAll<HTMLElement>('.stato-uso-value');
    let overflowingField: string | undefined;
    for (const field of fields) {
      field.style.display = 'block';
      const overflows = field.scrollHeight > field.clientHeight + 1 || field.scrollWidth > field.clientWidth + 1;
      field.style.display = '';
      if (overflows) {
        overflowingField = field.dataset.fieldLabel;
        break;
      }
    }
    if (overflowingField) {
      setPrintError(`Il contenuto di "${overflowingField}" non entra nello spazio del modello. Riducilo prima di stampare.`);
      return;
    }
    if (!purchaseDocumentId(values.targa ?? '')) {
      setPrintError('Inserisci una targa valida (da 5 a 12 lettere o cifre) prima di salvare e stampare.');
      return;
    }
    if (!sheet || !auth.currentUser) {
      setPrintError('Modello o sessione non disponibili. Ricarica la pagina e riprova.');
      return;
    }
    setPrintError('');
    setSavedMessage('');
    setSaving(true);
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
      const renderPage = (element: HTMLElement, isSheet: boolean) => html2canvas(element, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        onclone: cloned => {
          const container = cloned.querySelector<HTMLElement>('.purchase-preview-container');
          if (container) {
            container.style.position = 'static';
            container.style.left = '0';
          }
          if (isSheet) {
            const cloneSheet = cloned.querySelector<HTMLElement>('.stato-uso-sheet');
            if (!cloneSheet) throw new Error('Modello stato d’uso non disponibile.');
            cloneSheet.style.width = '210mm';
            cloneSheet.style.minWidth = '0';
            cloneSheet.querySelectorAll<HTMLElement>('[class~="print:hidden"]').forEach(item => { item.style.display = 'none'; });
            cloneSheet.querySelectorAll<HTMLElement>('.stato-uso-value, .stato-uso-check').forEach(item => { item.style.display = 'block'; });
            cloneSheet.querySelectorAll<HTMLElement>('[aria-label^="Rimuovi segno"]').forEach(item => { item.style.color = 'black'; });
          }
        },
      });
      const first = await renderPage(preview, false);
      const second = await renderPage(sheet, true);
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
      pdf.addImage(first.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 210, 297);
      pdf.addPage();
      pdf.addImage(second.toDataURL('image/jpeg', 0.9), 'JPEG', -210 * 0.0298, 0, 210, 297);
      const payload = new FormData();
      payload.set('plate', values.targa ?? '');
      payload.set('vehicle', JSON.stringify({
        marca: values.marca ?? '', modello: values.modello ?? '',
        immatricolazione: values.immatricolazione ?? '', colore: values.colore ?? '', km: values.km ?? '',
      }));
      payload.set('pdf', pdf.output('blob'), 'contratto.pdf');
      const token = await auth.currentUser.getIdToken();
      const response = await fetch('/api/used-vehicle-purchases', {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: payload,
      });
      const result = await response.json() as { error?: string; warning?: string };
      if (!response.ok) throw new Error(result.error || 'Salvataggio non riuscito.');
      setSavedMessage(result.warning || 'Documento salvato nella cartella VETTURE ACQUISTATE.');
      window.print();
    } catch (error) {
      console.error('Creazione o salvataggio del contratto non riuscito:', error);
      setPrintError(error instanceof Error ? error.message : 'Impossibile creare o salvare il documento.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <fieldset className="purchase-form-fields" disabled={saving} style={saving ? { pointerEvents: 'none' } : undefined}>
      <article className="space-y-8 rounded-xl border bg-white p-6 sm:p-8 print:hidden">
        <div className="space-y-2">
          <p className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Bozza provvisoria</p>
          <h1 className="text-3xl font-bold">Contratto d&apos;acquisto</h1>
          <p className="text-sm text-muted-foreground print:hidden">
            Compila i campi: alla stampa il PDF viene salvato in VETTURE ACQUISTATE. Il modulo non resta modificabile dopo aver lasciato la pagina.
          </p>
        </div>
        {sections.map(section => (
          <section key={section.title} className="space-y-4 print:break-inside-avoid">
            <h2 className="border-b pb-2 text-xl font-semibold">{section.title}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {section.fields.map(field => {
                const value = displayedValues[field.name] || '';
                const type = 'type' in field ? field.type : 'text';
                const step = 'step' in field ? field.step : undefined;
                const calculated = 'calculated' in field && field.calculated;
                return (
                  <div key={field.name} className="min-w-0 space-y-2">
                    <Label htmlFor={field.name}>{field.label}</Label>
                    {type === 'textarea' ? (
                      <Textarea
                        id={field.name}
                        name={field.name}
                        value={value}
                        onChange={event => setValues(current => ({ ...current, [field.name]: event.target.value }))}
                      />
                    ) : (
                      <Input
                        id={field.name}
                        name={field.name}
                        type={type}
                        step={step}
                        min={type === 'number' ? '0' : undefined}
                        value={value}
                        readOnly={calculated}
                        aria-invalid={invalidAmounts.has(field.name) || undefined}
                        aria-describedby={invalidAmounts.has(field.name) ? 'amount-error' : undefined}
                        onChange={calculated ? undefined : event => setValues(current => ({ ...current, [field.name]: event.target.value }))}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            {section.title === 'Condizioni di vendita' && totals.invalidFields.length > 0 ? (
              <p id="amount-error" role="alert" className="text-sm text-destructive">
                Inserisci importi non negativi con al massimo due cifre decimali.
              </p>
            ) : null}
            {section.title === 'Totali' ? (
              <p className="text-sm text-muted-foreground">I totali sono calcolati automaticamente dagli importi inseriti.</p>
            ) : null}
            {'declaration' in section ? (
              <div className="flex items-start gap-3 rounded-lg bg-slate-50 p-4 print:bg-transparent print:p-0">
                <Checkbox
                  id={section.declaration.name}
                  checked={declarations[section.declaration.name] === true}
                  onCheckedChange={checked => setDeclarations(current => ({
                    ...current,
                    [section.declaration.name]: checked === true,
                  }))}
                  className="mt-1 print:hidden"
                />
                <span aria-hidden="true" className="hidden h-4 w-4 shrink-0 border border-black text-center text-xs leading-[14px] print:mt-1 print:block">
                  {declarations[section.declaration.name] ? 'X' : ''}
                </span>
                <Label htmlFor={section.declaration.name} className="cursor-pointer text-sm leading-6">
                  {section.declaration.text}
                </Label>
              </div>
            ) : null}
            {'signatures' in section ? (
              <p className="text-sm text-muted-foreground">Le firme dell&apos;intestatario e dell&apos;acquirente HUB saranno apposte sul documento stampato.</p>
            ) : null}
          </section>
        ))}
      </article>
      <div className="purchase-preview-container" aria-hidden="true">
        <PurchasePreview values={displayedValues} declarations={declarations} />
      </div>
      <StatoUsoSheet purchase={values} onReadyChange={setSheetReady} />
      </fieldset>
      <div className="mt-6 print:hidden">
        {printError ? <p role="alert" className="mb-3 text-sm text-destructive">{printError}</p> : null}
        {savedMessage ? <p role="status" className="mb-3 text-sm">{savedMessage}</p> : null}
        <p className="mb-3 text-sm text-muted-foreground">
          Per stampare le pagine su fogli separati, scegli &quot;solo fronte&quot; nelle impostazioni della stampante.
        </p>
        <Button type="button" onClick={printDocument} disabled={!sheetReady || saving}>
          <Printer className="mr-2 h-4 w-4" />
          {saving ? 'Salvataggio in corso...' : 'Salva e stampa bozza'}
        </Button>
      </div>
    </>
  );
}

export default function DocumentoAcquistoPage() {
  const { role, roleData, isLoading } = useUserRole();

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center" aria-label="Caricamento">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (!canManageUsedVehiclePurchase(role, roleData?.sellerType)) {
    return (
      <div className="container mx-auto space-y-4 px-4 py-12">
        <h1 className="text-2xl font-bold">Accesso riservato</h1>
        <p>Questa pagina è riservata agli amministratori e ai seller HUB.</p>
        <Button asChild variant="outline"><Link href="/admin/login">Accedi</Link></Button>
      </div>
    );
  }

  return (
    <div className="container mx-auto max-w-5xl px-4 py-10 print:max-w-none print:p-0">
      <style>{`
        .stato-uso-sheet { container-type: inline-size; aspect-ratio: 595.32 / 841.92; }
        .stato-uso-value { line-height: 1.1; }
        .purchase-print { box-sizing: border-box; width: 210mm; height: 297mm; margin: 0 auto; padding: 9mm; font: 9pt/1.3 Arial, sans-serif; }
        .purchase-header { display: flex; align-items: center; justify-content: space-between; gap: 8mm; border-bottom: 1.5pt solid #172033; padding-bottom: 3mm; }
        .purchase-logo { width: 30mm; height: 19mm; object-fit: contain; }
        .purchase-company { flex: 1; text-align: right; font-size: 8pt; line-height: 1.35; }
        .purchase-company strong { font-size: 11pt; }
        .purchase-company p { margin: 0; }
        .purchase-heading { margin: 4mm 0 2mm; text-align: center; }
        .purchase-heading p { margin: 0; font-size: 7pt; text-transform: uppercase; letter-spacing: .12em; color: #64748b; }
        .purchase-heading h2 { margin: 1mm 0 0; font-size: 16pt; line-height: 1.15; }
        .purchase-section { margin-top: 3mm; }
        .purchase-section h3 { margin: 0 0 2mm; border-bottom: 1px solid #94a3b8; padding-bottom: 1mm; font-size: 10pt; font-weight: 700; }
        .purchase-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2mm 4mm; margin: 0; }
        .purchase-summary div { min-width: 0; }
        .purchase-summary .purchase-wide-field { grid-column: 1 / -1; }
        .purchase-summary dt { color: #475569; font-size: 7pt; }
        .purchase-summary dd { min-height: 4mm; margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 9pt; font-weight: 600; }
        .purchase-declaration { display: flex; align-items: flex-start; gap: 2mm; margin: 2mm 0 0; font-size: 8pt; line-height: 1.25; }
        .purchase-check { display: inline-flex; flex: 0 0 3mm; height: 3mm; align-items: center; justify-content: center; border: 1px solid #000; font-size: 8pt; line-height: 1; }
        .purchase-signatures { display: grid; grid-template-columns: repeat(2, 1fr); gap: 15mm; margin-top: 9mm; font-size: 8pt; }
        .purchase-signatures div { border-top: 1px solid #000; padding-top: 1mm; }
        @media screen {
          .purchase-preview-container { position: absolute; left: -10000px; top: 0; }
        }
        @media print {
          @page { size: A4; margin: 0; }
          html, body { overflow: visible; }
          footer { display: none; }
          .purchase-form-fields { display: contents; }
          .purchase-print { break-after: page; }
          .stato-uso-section { width: 210mm; height: 297mm; }
          .stato-uso-sheet { width: 210mm; height: 297mm; transform: translateX(-2.98%); }
        }
      `}</style>
      <div className="mb-6 print:hidden">
        <Button asChild variant="outline">
          <Link href="/acquistiamo-il-tuo-usato">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Torna alla pagina acquisto usato
          </Link>
        </Button>
      </div>
      <PurchaseForm />
    </div>
  );
}
