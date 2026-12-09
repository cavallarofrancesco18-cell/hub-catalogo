'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';

type PurchaseValues = Partial<Record<'nome' | 'cognome' | 'marca' | 'modello' | 'colore' | 'targa' | 'telaio' | 'km' | 'luogo' | 'dataDocumento', string>>;
type SheetField = {
  name: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height?: number;
  multiline?: boolean;
  maxLength?: number;
  auto?: keyof PurchaseValues | 'veicolo' | 'proprietario';
};

const fields: SheetField[] = [
  { name: 'veicolo', label: 'Marca e modello', x: 87, y: 200, width: 295, auto: 'veicolo' },
  { name: 'colore', label: 'Colore', x: 388, y: 200, width: 224, auto: 'colore' },
  { name: 'targa', label: 'Targa', x: 87, y: 245, width: 295, auto: 'targa' },
  { name: 'telaio', label: 'Telaio', x: 388, y: 245, width: 224, auto: 'telaio' },
  { name: 'km', label: 'Chilometri', x: 87, y: 290, width: 295, auto: 'km' },
  { name: 'proprietario', label: 'Proprietario', x: 388, y: 290, width: 224, auto: 'proprietario' },
  { name: 'accessori', label: 'Accessori qualificanti', x: 88, y: 364, width: 398, height: 106, multiline: true, maxLength: 180 },
  { name: 'autoAcquistata', label: 'Auto acquistata', x: 87, y: 518, width: 294 },
  { name: 'targaAcquistata', label: 'Targa auto acquistata', x: 388, y: 518, width: 99 },
  { name: 'riferimentiContratto', label: 'Riferimenti contratto', x: 87, y: 563, width: 399 },
  { name: 'scadenzaBollo', label: 'Scadenza bollo', x: 936, y: 473, width: 237 },
  { name: 'dataManutenzione', label: 'Data ultima manutenzione', x: 936, y: 518, width: 237 },
  { name: 'dataRevisione', label: 'Data ultima revisione', x: 936, y: 563, width: 237 },
  { name: 'descrizioneDanni', label: 'Descrizione danni', x: 87, y: 1029, width: 294, height: 40, multiline: true, maxLength: 90 },
  { name: 'stimaDanni', label: 'Stima monetaria danni', x: 388, y: 1029, width: 223, height: 40, multiline: true, maxLength: 60 },
  { name: 'difformita', label: 'Difformità dal primo collaudo', x: 87, y: 1126, width: 400, height: 48, multiline: true, maxLength: 110 },
  { name: 'collaudataDa', label: 'Auto collaudata da', x: 87, y: 1198, width: 400, height: 39, multiline: true, maxLength: 90 },
  { name: 'note', label: 'Note', x: 618, y: 1126, width: 554, height: 48, multiline: true, maxLength: 150 },
  { name: 'preventivo', label: 'Preventivo', x: 618, y: 1198, width: 554, height: 39, multiline: true, maxLength: 120 },
  { name: 'noteFinali', label: 'Note aggiuntive stato d’uso', x: 92, y: 1275, width: 1075, height: 190, multiline: true, maxLength: 600 },
  { name: 'luogo', label: 'Luogo stato d’uso', x: 150, y: 1490, width: 400, auto: 'luogo' },
  { name: 'dataDocumento', label: 'Data stato d’uso', x: 682, y: 1490, width: 250, auto: 'dataDocumento' },
];

const mechanicalRows = [
  'Km', 'Motore', 'Fumosit\u00e0', 'Frizione', 'Cambio', 'Trasmissione', 'Cinghia di distribuzione',
  'Sterzo', 'Avantreno', 'Retrotreno', 'Sospensioni', 'Freni', 'Impianto elettrico gruppi ottici',
  'Strumentazione', 'Spie accese', 'Pneumatici tipologia', 'Pneumatici utilit\u00e0 residua',
  'Pneumatici marca e misura', 'Stato interni',
];

mechanicalRows.forEach((label, index) => {
  const y = 658 + index * 22.5;
  fields.push(
    { name: `meccanicaContratto${index}`, label: `${label} al contratto`, x: 936, y, width: 115, height: 20, ...(index === 0 ? { auto: 'km' as const } : {}) },
    { name: `meccanicaRitiro${index}`, label: `${label} al ritiro`, x: 1055, y, width: 118, height: 20 },
  );
});

const equipment = [
  { name: 'doppiaChiave', label: 'Doppia chiave', x: 615, y: 372 },
  { name: 'tesseraCode', label: 'Tessera code', x: 615, y: 417 },
  { name: 'bolloPagato', label: 'Ultimo bollo pagato', x: 615, y: 462 },
  { name: 'tagliando', label: 'Ultimo tagliando', x: 615, y: 507 },
  { name: 'revisione', label: 'Ultima revisione', x: 615, y: 552 },
  { name: 'librettoUso', label: 'Libretto uso e manutenzione', x: 932, y: 372 },
  { name: 'librettoGaranzia', label: 'Libretto garanzia', x: 932, y: 417 },
];

const damageTypes = [
  { value: 'X', label: 'Urtata' },
  { value: 'R', label: 'Rigatura' },
  { value: 'O', label: 'Ossidazione' },
  { value: 'A', label: 'Ammaccatura' },
  { value: 'V', label: 'Vetro da sostituire' },
  { value: 'M', label: 'Riparazione mal eseguita' },
];

type DamageMark = { id: number; x: number; y: number; type: string };
const position = (x: number, y: number, width: number, height: number) => ({
  left: `${x / 1191 * 100}%`,
  top: `${y / 1684 * 100}%`,
  width: `${width / 1191 * 100}%`,
  height: `${height / 1684 * 100}%`,
});

export function StatoUsoSheet({ purchase, onReadyChange }: { purchase: PurchaseValues; onReadyChange: (ready: boolean) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [damageType, setDamageType] = useState('X');
  const [marks, setMarks] = useState<DamageMark[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    let cancelRender: (() => void) | undefined;
    onReadyChange(false);
    async function renderTemplate() {
      try {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
        pdfjs.GlobalWorkerOptions.workerSrc = '/api/pdfjs-worker';
        const loadingTask = pdfjs.getDocument({ url: `/stato%20d'uso.pdf` });
        try {
          const pdf = await loadingTask.promise;
          if (pdf.numPages !== 1) throw new Error('Il modello deve contenere una sola pagina.');
          const page = await pdf.getPage(1);
          const canvas = canvasRef.current;
          if (!active || !canvas) return;
          const viewport = page.getViewport({ scale: 2 });
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext('2d');
          if (!context) throw new Error('Impossibile inizializzare l’anteprima.');
          const renderTask = page.render({ canvasContext: context, canvas, viewport });
          cancelRender = () => renderTask.cancel();
          await renderTask.promise;
        } finally {
          await loadingTask.destroy();
        }
        if (active) {
          setError('');
          onReadyChange(true);
        }
      } catch (renderError) {
        console.error('Caricamento scheda stato d’uso fallito:', renderError);
        if (active) setError('Impossibile caricare il modello dello stato d’uso. Ricarica la pagina e riprova.');
      }
    }
    void renderTemplate();
    return () => { active = false; cancelRender?.(); };
  }, [onReadyChange]);

  function addDamage(event: MouseEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    setMarks(current => [...current, { id: Date.now() + Math.random(), x, y, type: damageType }]);
  }

  function fieldValue(field: SheetField) {
    if (field.auto === 'veicolo') return [purchase.marca, purchase.modello].filter(Boolean).join(' ');
    if (field.auto === 'proprietario') return [purchase.nome, purchase.cognome].filter(Boolean).join(' ');
    if (field.auto === 'dataDocumento') return purchase.dataDocumento?.split('-').reverse().join('/') || '';
    if (field.auto) return purchase[field.auto] || '';
    return values[field.name] || '';
  }

  return (
    <section className="stato-uso-section">
      <div className="space-y-3 pb-4 print:hidden">
        <h2 className="text-2xl font-bold">Stato d&apos;uso veicolo usato</h2>
        <p className="text-sm text-muted-foreground">
          I dati del veicolo e del proprietario provengono dalla prima pagina. Compila gli altri campi direttamente sulla scheda.
          Luogo e data provengono dalla prima pagina; le firme vanno apposte sul documento stampato.
        </p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label htmlFor="tipo-danno">Segna un danno sul disegno:</label>
          <select id="tipo-danno" value={damageType} onChange={event => setDamageType(event.target.value)} className="rounded-md border bg-white px-2 py-1">
            {damageTypes.map(type => <option key={type.value} value={type.value}>{type.value} - {type.label}</option>)}
          </select>
          <span>Seleziona il tipo e fai clic sul disegno; fai clic su un segno per rimuoverlo.</span>
        </div>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </div>
      <div className="overflow-x-auto print:overflow-visible">
        <div className="stato-uso-sheet relative mx-auto min-w-[800px] bg-white print:min-w-0">
          <canvas ref={canvasRef} className="block h-auto w-full" aria-label="Modello stato d'uso veicolo usato" />
          {[
            { x: 615, y: 225, width: 560, height: 30 },
            { x: 615, y: 270, width: 560, height: 30 },
            { x: 86, y: 1242, width: 1089, height: 406 },
          ].map(mask => (
            <svg key={`${mask.x}-${mask.y}`} aria-hidden="true" style={position(mask.x, mask.y, mask.width, mask.height)} className="absolute" preserveAspectRatio="none" viewBox="0 0 1 1">
              <rect width="1" height="1" fill="white" />
            </svg>
          ))}
          <div style={{ ...position(92, 1248, 1070, 25), fontSize: '1.5cqw' }} className="absolute font-semibold text-black">Note</div>
          <div style={{ ...position(92, 1490, 57, 25), fontSize: '1.4cqw' }} className="absolute text-black">Luogo</div>
          <div style={{ ...position(620, 1490, 60, 25), fontSize: '1.4cqw' }} className="absolute text-black">Data</div>
          <div style={{ ...position(100, 1580, 440, 30), fontSize: '1.3cqw' }} className="absolute border-t border-black pt-1 text-black">Firma intestatario</div>
          <div style={{ ...position(700, 1580, 440, 30), fontSize: '1.3cqw' }} className="absolute border-t border-black pt-1 text-black">Firma acquirente (HUB)</div>
          {fields.map(field => {
            const value = fieldValue(field);
            const style = {
              ...position(field.x, field.y, field.width, field.height || 23),
              fontSize: `min(1.45cqw, ${Math.max(0.65, (field.width / Math.max(value.length, 1)) * 0.13)}cqw)`,
            };
            const props = {
              'aria-label': field.label,
              value,
              readOnly: Boolean(field.auto),
              maxLength: field.maxLength || 100,
              onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                setValues(current => ({ ...current, [field.name]: event.target.value })),
              style,
              className: 'stato-uso-input absolute border border-blue-300 bg-white/80 px-0.5 text-black outline-none focus:border-blue-600 print:hidden',
            };
            return (
              <div key={field.name}>
                {field.multiline ? <textarea {...props} /> : <input {...props} />}
                <span data-field-label={field.label} style={style} className="stato-uso-value absolute hidden overflow-hidden whitespace-pre-wrap break-words px-0.5 text-black print:block">{value}</span>
              </div>
            );
          })}
          {equipment.map(item => (
            <label key={item.name} style={position(item.x, item.y, 23, 21)} className="absolute cursor-pointer print:hidden">
              <input
                type="checkbox"
                aria-label={item.label}
                checked={Boolean(checked[item.name])}
                onChange={event => setChecked(current => ({ ...current, [item.name]: event.target.checked }))}
                className="h-full w-full cursor-pointer accent-blue-700"
              />
            </label>
          ))}
          {equipment.filter(item => checked[item.name]).map(item => (
            <span key={item.name} style={position(item.x, item.y, 23, 21)} className="stato-uso-check absolute hidden text-center font-bold leading-none text-black print:block">&#10005;</span>
          ))}
          <div
            role="button"
            tabIndex={0}
            aria-label="Schema danni: fai clic sul punto da contrassegnare"
            style={position(85, 631, 530, 300)}
            className="absolute cursor-crosshair print:pointer-events-none"
            onClick={addDamage}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                setMarks(current => [...current, { id: Date.now() + Math.random(), x: 0.5, y: 0.5, type: damageType }]);
              }
            }}
          >
            {marks.map(mark => (
              <button
                key={mark.id}
                type="button"
                aria-label={`Rimuovi segno ${mark.type}`}
                style={{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 font-bold leading-none text-red-700 print:text-black"
                onClick={event => { event.stopPropagation(); setMarks(current => current.filter(item => item.id !== mark.id)); }}
              >
                {mark.type}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
