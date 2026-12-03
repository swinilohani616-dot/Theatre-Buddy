import QRCode from 'qrcode';

/**
 * QR rendering for ticket tokens. Error correction M (15 % recovery) is the usual choice for
 * codes shown on phone screens and printed tickets; byte mode is used because tokens are
 * base64url (mixed case).
 */
export const TICKET_QR_ERROR_CORRECTION = 'M' as const;

export interface QrInfo {
  /** QR version 1–40; the symbol is (17 + 4 × version) modules wide. */
  version: number;
  /** Modules per side, without the quiet zone. */
  size: number;
}

export function ticketQrInfo(token: string): QrInfo {
  const qr = QRCode.create(token, { errorCorrectionLevel: TICKET_QR_ERROR_CORRECTION });
  return { version: qr.version, size: qr.modules.size };
}

/** Standalone SVG (for `GET /tickets/{id}/qr.svg` and the web app). */
export async function ticketQrSvg(
  token: string,
  options: { widthPx?: number } = {},
): Promise<string> {
  return QRCode.toString(token, {
    type: 'svg',
    errorCorrectionLevel: TICKET_QR_ERROR_CORRECTION,
    margin: 4,
    width: options.widthPx ?? 256,
    color: { dark: '#000000', light: '#ffffff' },
  });
}

/** PNG for email (inline CID attachment; see notifications/booking-confirmation-email.ts). */
export async function ticketQrPng(
  token: string,
  options: { widthPx?: number } = {},
): Promise<Buffer> {
  return QRCode.toBuffer(token, {
    type: 'png',
    errorCorrectionLevel: TICKET_QR_ERROR_CORRECTION,
    margin: 4,
    width: options.widthPx ?? 240,
    color: { dark: '#000000', light: '#ffffff' },
  });
}
