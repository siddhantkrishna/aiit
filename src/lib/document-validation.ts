export type VerifiedDocumentExtension = 'jpg' | 'png' | 'webp' | 'pdf';

export function verifiedDocumentExtension(mimeType: string, input: Uint8Array): VerifiedDocumentExtension | null {
  const bytes = Buffer.from(input);
  if (mimeType === 'application/pdf' && bytes.length >= 8 && bytes.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (mimeType === 'image/png' && bytes.length >= 24 && bytes.subarray(0, 8).equals(pngSignature) && bytes.subarray(12, 16).toString('ascii') === 'IHDR') return 'png';
  if (mimeType === 'image/jpeg' && bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9) return 'jpg';
  if (mimeType === 'image/webp' && bytes.length >= 16 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP' && bytes.readUInt32LE(4) + 8 <= bytes.length) return 'webp';
  return null;
}
