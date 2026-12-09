export type PdfImageFormat = 'PNG' | 'JPEG';

export type PdfExportProfile = {
  scale: number;
  imageFormat: PdfImageFormat;
  imageMimeType: 'image/png' | 'image/jpeg';
  imageQuality?: number;
};

export const STANDARD_PDF_EXPORT_PROFILE: PdfExportProfile = {
  scale: 1.25,
  imageFormat: 'JPEG',
  imageMimeType: 'image/jpeg',
  imageQuality: 0.72,
};

export const HIGH_PDF_EXPORT_PROFILE: PdfExportProfile = {
  scale: 2.8,
  imageFormat: 'PNG',
  imageMimeType: 'image/png',
};

export function buildPdfImageData(canvas: HTMLCanvasElement, profile: PdfExportProfile): string {
  if (profile.imageMimeType === 'image/jpeg') {
    return canvas.toDataURL(profile.imageMimeType, profile.imageQuality ?? 0.86);
  }

  return canvas.toDataURL(profile.imageMimeType);
}

export async function waitForVehiclePdfImages(container: ParentNode): Promise<void> {
  const images = Array.from(
    container.querySelectorAll<HTMLImageElement>('img[data-pdf-vehicle-image="true"]')
  );

  await Promise.all(images.map(async image => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const source = image.currentSrc || image.src;

      if (!image.complete) {
        await new Promise<void>(resolve => {
          const finish = () => {
            image.removeEventListener('load', finish);
            image.removeEventListener('error', finish);
            resolve();
          };

          image.addEventListener('load', finish, { once: true });
          image.addEventListener('error', finish, { once: true });
        });
      }

      try {
        if (typeof image.decode === 'function') {
          await image.decode();
        }
      } catch {
        // Check the final image state below so decode failures are reported consistently.
      }

      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

      if ((image.currentSrc || image.src) !== source || !image.complete) {
        continue;
      }

      if (image.naturalWidth > 0) {
        return;
      }

      throw new Error('VEHICLE_IMAGE_LOAD_FAILED');
    }

    throw new Error('VEHICLE_IMAGE_LOAD_FAILED');
  }));
}
