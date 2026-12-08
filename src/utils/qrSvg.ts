import qrcode from './qrcode-vendor.js';

export interface QRMatrix {
  size: number;
  modules: boolean[][];
}

/**
 * Generates an offline, standards-compliant QR Code matrix (Error Correction Level M)
 * with zero external network calls.
 */
export function buildQRMatrix(text: string): QRMatrix {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  const modules: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      row.push(qr.isDark(r, c));
    }
    modules.push(row);
  }
  return { size, modules };
}
