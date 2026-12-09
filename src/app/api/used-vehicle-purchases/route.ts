import { randomUUID } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';

import { firebaseConfig } from '@/firebase/config';
import { getAdminApp, getAdminAuth, getAdminDb } from '@/lib/server/firebase-admin';
import { PURCHASE_DOCUMENT_PREFIX, PURCHASE_FOLDER_ID, purchaseDocumentId } from '@/lib/used-vehicle-purchase-archive';

export const runtime = 'nodejs';

const ADMIN_UID = '4E6MSEuIXZeeo3j2taWIA7LbYcw2';
const MAX_PDF_SIZE = 3.5 * 1024 * 1024;
const vehicleSchema = z.object({
  marca: z.string().max(100),
  modello: z.string().max(100),
  immatricolazione: z.string().regex(/^$|^\d{4}-\d{2}-\d{2}$/),
  colore: z.string().max(100),
  km: z.string().regex(/^$|^\d{1,9}$/),
});

async function authorizedUser(request: NextRequest) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return null;
  let decoded;
  try {
    decoded = await getAdminAuth().verifyIdToken(token, true);
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error
      && typeof error.code === 'string' && error.code.startsWith('auth/')) return null;
    throw error;
  }
  if (decoded.uid === ADMIN_UID) return decoded;
  const seller = await getAdminDb().collection('seller').doc(decoded.uid).get();
  return String(seller.data()?.sellerType ?? '').trim().toUpperCase() === 'HUB' ? decoded : null;
}

function isPurchaseId(id: string) {
  return id.startsWith(PURCHASE_DOCUMENT_PREFIX) && purchaseDocumentId(id.slice(PURCHASE_DOCUMENT_PREFIX.length)) === id;
}

function bucket() {
  return getStorage(getAdminApp()).bucket(firebaseConfig.storageBucket);
}

export async function POST(request: NextRequest) {
  let uploadedPath: string | null = null;
  try {
    const user = await authorizedUser(request);
    if (!user) return NextResponse.json({ error: 'Accesso non autorizzato.' }, { status: 401 });
    if (process.env.PURCHASE_ARCHIVE_PROTECTION_READY !== 'true') {
      return NextResponse.json({ error: 'Archivio non ancora abilitato: verificare la protezione del proxy e la configurazione server.' }, { status: 503 });
    }
    const form = await request.formData();
    const plate = String(form.get('plate') ?? '');
    const id = purchaseDocumentId(plate);
    const file = form.get('pdf');
    let rawVehicle: unknown;
    try {
      rawVehicle = JSON.parse(String(form.get('vehicle') ?? ''));
    } catch {
      return NextResponse.json({ error: 'Dati veicolo non validi.' }, { status: 400 });
    }
    const vehicle = vehicleSchema.safeParse(rawVehicle);
    if (!id || !vehicle.success || !(file instanceof File) || file.size === 0 || file.size > MAX_PDF_SIZE) {
      return NextResponse.json({ error: 'Targa, dati veicolo o PDF non validi.' }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.subarray(0, 5).toString() !== '%PDF-') {
      return NextResponse.json({ error: 'Il documento non è un PDF valido.' }, { status: 400 });
    }
    uploadedPath = `purchase-contracts/${randomUUID()}.pdf`;
    await bucket().file(uploadedPath).save(buffer, { contentType: 'application/pdf', resumable: false });
    const db = getAdminDb();
    const documentRef = db.collection('hubDocuments').doc(id);
    const folderRef = db.collection('hubDocumentFolders').doc(PURCHASE_FOLDER_ID);
    const filename = `Contratto-acquisto-${id.slice(PURCHASE_DOCUMENT_PREFIX.length).toUpperCase()}.pdf`;
    const newPath = uploadedPath;
    const oldPath = await db.runTransaction(async transaction => {
      const [old, folder] = await Promise.all([transaction.get(documentRef), transaction.get(folderRef)]);
      if (old.exists && !String(old.data()?.fileUrl ?? '').startsWith('private-purchase:')) {
        throw new Error('Un altro documento utilizza già questo identificativo.');
      }
      if (folder.exists && folder.data()?.parentId != null) {
        throw new Error('La cartella VETTURE ACQUISTATE non è nella posizione prevista.');
      }
      if (!folder.exists) transaction.create(folderRef, {
        id: PURCHASE_FOLDER_ID, name: 'VETTURE ACQUISTATE', parentId: null,
        createdAt: FieldValue.serverTimestamp(), createdByUid: user.uid, createdByEmail: user.email ?? null,
      });
      transaction.set(documentRef, {
        id, title: filename.replace(/\.pdf$/, ''), titleKey: id, fileName: filename,
        fileUrl: `private-purchase:${id}`, storagePath: newPath, contentType: 'application/pdf',
        sizeBytes: file.size, folderId: PURCHASE_FOLDER_ID, purchaseVehicle: vehicle.data,
        uploadedByUid: user.uid, uploadedByEmail: user.email ?? null,
        createdAt: old.data()?.createdAt ?? FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      });
      return old.data()?.storagePath as string | undefined;
    });
    uploadedPath = null;
    let warning = '';
    if (oldPath?.startsWith('purchase-contracts/')) {
      try {
        await bucket().file(oldPath).delete({ ignoreNotFound: true });
      } catch (error) {
        console.error('Eliminazione precedente contratto non riuscita:', error);
        warning = 'Il nuovo documento è salvato, ma non è stato possibile rimuovere la copia precedente dallo storage.';
      }
    }
    return NextResponse.json({ ok: true, warning });
  } catch (error) {
    console.error('Salvataggio contratto acquisto non riuscito:', error);
    if (uploadedPath) {
      try {
        await bucket().file(uploadedPath).delete({ ignoreNotFound: true });
      } catch (cleanupError) {
        console.error('Pulizia del file temporaneo non riuscita:', cleanupError);
      }
    }
    const message = error instanceof Error && error.message.includes('Could not load the default credentials')
      ? 'Credenziali Firebase Admin non configurate sul server. Contatta un amministratore.'
      : 'Impossibile salvare il documento. Riprova.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  try {
    if (!await authorizedUser(request)) return NextResponse.json({ error: 'Accesso non autorizzato.' }, { status: 401 });
    const id = request.nextUrl.searchParams.get('id') ?? '';
    if (!isPurchaseId(id)) return NextResponse.json({ error: 'Documento non valido.' }, { status: 400 });
    const snapshot = await getAdminDb().collection('hubDocuments').doc(id).get();
    const data = snapshot.data();
    if (!data || typeof data.storagePath !== 'string' || !data.storagePath.startsWith('purchase-contracts/')) {
      return NextResponse.json({ error: 'Documento non trovato.' }, { status: 404 });
    }
    const [buffer] = await bucket().file(data.storagePath).download();
    return new NextResponse(buffer, { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Lettura contratto acquisto non riuscita:', error);
    return NextResponse.json({ error: 'Impossibile leggere il documento.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    if (!await authorizedUser(request)) return NextResponse.json({ error: 'Accesso non autorizzato.' }, { status: 401 });
    const id = request.nextUrl.searchParams.get('id') ?? '';
    if (!isPurchaseId(id)) return NextResponse.json({ error: 'Documento non valido.' }, { status: 400 });
    const db = getAdminDb();
    const documentRef = db.collection('hubDocuments').doc(id);
    const path = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(documentRef);
      const storagePath = snapshot.data()?.storagePath;
      if (typeof storagePath !== 'string' || !storagePath.startsWith('purchase-contracts/')) return null;
      transaction.delete(documentRef);
      return storagePath;
    });
    if (!path) return NextResponse.json({ error: 'Documento non trovato.' }, { status: 404 });
    try {
      await bucket().file(path).delete({ ignoreNotFound: true });
    } catch (error) {
      console.error('Eliminazione del file contratto non riuscita:', error);
      return NextResponse.json({ error: 'Documento rimosso dall’archivio, ma non dallo storage. Contatta un amministratore.' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Eliminazione contratto acquisto non riuscita:', error);
    return NextResponse.json({ error: 'Impossibile eliminare il documento.' }, { status: 500 });
  }
}
