import { BarcodeFormat, BinaryBitmap, DataMatrixReader, DecodeHintType, HybridBinarizer, MultiFormatOneDReader, RGBLuminanceSource } from '@zxing/library'

/**
 * A maker's barcode read off the camera's picture in a browser that has no barcode reader of its own: Safari on an iPhone,
 * and most laptops (the review of web, iPhone and Android, 10 December 2026). The phone apps and Chrome on Android read
 * Code 128, Code 39, EAN-13 and Data Matrix as well as our QR labels; here only QR was read, so a serial on a maker's
 * sticker could only be typed. This reads the same four, in the page, with no signal needed.
 *
 * Loaded only when the camera is first used, beside the QR reader, which still goes first: our own labels are QR, and this
 * is only asked when there is none in the picture. A barcode of bars has to sit level in the frame; the phone apps read one
 * at any angle.
 */
const hints = new Map<DecodeHintType, unknown>([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.EAN_13]]])
const bars = new MultiFormatOneDReader(hints)
const matrix = new DataMatrixReader()

export interface BarcodeRead {
  text: string
  /** Where it is in the picture: the two ends of a barcode's bars, or a Data Matrix's corners. */
  points: { x: number; y: number }[]
}

/** The picture as the canvas gives it (red, green, blue, alpha a point), `size` points square. Undefined when there is no barcode in it. */
export function readBarcode(rgba: Uint8ClampedArray, size: number): BarcodeRead | undefined {
  const grey = new Uint8ClampedArray(size * size)
  for (let i = 0, j = 0; i < grey.length; i++, j += 4) grey[i] = (rgba[j]! * 77 + rgba[j + 1]! * 150 + rgba[j + 2]! * 29) >> 8
  const picture = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(grey, size, size)))
  for (const reader of [bars, matrix]) {
    try {
      const found = reader.decode(picture, hints)
      const text = found.getText()?.trim()
      // Code 39 has no check of its own: a couple of characters is as likely a pattern on a flight case as a serial.
      if (!text || (found.getBarcodeFormat() === BarcodeFormat.CODE_39 && text.length < 4)) continue
      return { text, points: (found.getResultPoints() ?? []).map((p) => ({ x: p.getX(), y: p.getY() })) }
    } catch {
      // Nothing of this kind in the picture, which is most looks.
    } finally {
      reader.reset()
    }
  }
  return undefined
}
