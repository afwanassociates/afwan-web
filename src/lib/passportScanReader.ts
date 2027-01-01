import type { Worker as OcrWorker, Line, Word } from 'tesseract.js'
import { todayApiDate } from '@/lib/dates'
import {
  cleanMrzLine,
  editDistance,
  looksLikeMrzLine1,
  looksLikeMrzLine2,
  mrzFullName,
  parseMrzLine2,
  parseMrzName,
  parseNameLine,
  parsePersonalPage,
  type PersonalPage,
  pickPassportName,
  printedDates,
} from '@/lib/passportScanParse'

/**
 * Reads a passport scan copy in the browser (Tesseract.js; the file never leaves the
 * computer, only the OCR engine is downloaded once from the CDN and cached).
 *
 * The scan format: ONE image (or the first page of a PDF) with, from top to bottom,
 *   1. the personal data page (name, father's and mother's name, permanent address),
 *   2. the photo page with the 2-line MRZ code,
 *   3. the passport-size photo.
 * A scan in another format gets a formatError and must not be uploaded.
 */

export interface ScanFields {
  passport_name?: string
  passport_number?: string
  /** YYYY-MM-DD */
  date_of_birth?: string
  /** YYYY-MM-DD */
  passport_expiry_date?: string
  father_name?: string
  mother_name?: string
  permanent_address?: string
}

export interface ScanReadResult {
  /** Set when the scan is not in the required format: do not upload it. */
  formatError: string | null
  fields: ScanFields
  /** Fields read but not verified (e.g. a failed check digit): staff must check them. */
  unsure: (keyof ScanFields)[]
  /** The whole scan as an image (JPEG data URL), for checking; a PDF's first page too. */
  preview?: string
  /** Each field's part of the scan (JPEG data URL), shown next to the field to check it. */
  crops?: Partial<Record<keyof ScanFields, string>>
}

/** Below this sharpness (see scanSharpness) the OCR starts reading wrong values. */
export const SCAN_SHARPNESS_MIN = 150

export const SCAN_UNCLEAR =
  'This scan is not clear enough to read (blurry, out of focus or too low quality). Please scan the passport again: flat, in good light, at 300 dpi or more.'

export const SCAN_FORMAT_HELP =
  'Upload one image with the personal data page on top, the passport photo page below it, and the passport-size photo at the bottom.'

/** Thrown when the OCR engine cannot be loaded or run (offline, old browser, …). */
export class ScanReaderUnavailable extends Error {}

/* ---------- Image loading ---------- */

/** Scans are scaled to this width range: small ones read badly, big ones slowly. */
const MIN_WIDTH = 1000
const MAX_WIDTH = 2000

/** One pdf.js worker, reused for every PDF. */
let pdfWorker: Worker | null = null

async function pdfFirstPage(file: File): Promise<HTMLCanvasElement> {
  const pdfjs = await import('pdfjs-dist')
  // The worker is bundled by Vite as a plain .js file: some servers (the live one) send
  // .mjs files as text/plain, and browsers refuse to run a worker sent that way.
  if (!pdfWorker) {
    const PdfWorker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?worker')).default
    pdfWorker = new PdfWorker()
    pdfjs.GlobalWorkerOptions.workerPort = pdfWorker
  }
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  const page = await pdf.getPage(1)
  const base = page.getViewport({ scale: 1 })
  // A scanned PDF is an image: render it at that image's own resolution (upscaling
  // blurs the text and the OCR reads worse). A PDF without images: 1600 px wide.
  const ops = await page.getOperatorList()
  let imageWidth = 0
  ops.fnArray.forEach((fn, i) => {
    const args = ops.argsArray[i] as unknown[]
    if (fn === pdfjs.OPS.paintImageXObject && typeof args?.[1] === 'number')
      imageWidth = Math.max(imageWidth, args[1])
  })
  // Straight to the OCR width range in one step: resampling twice blurs the text.
  const target = Math.min(Math.max(imageWidth > 0 ? imageWidth : 1600, MIN_WIDTH), MAX_WIDTH)
  const viewport = page.getViewport({ scale: target / base.width })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise
  await pdf.destroy()
  return canvas
}

async function toCanvas(file: File): Promise<HTMLCanvasElement> {
  let source: HTMLCanvasElement | ImageBitmap
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name))
    source = await pdfFirstPage(file)
  else source = await createImageBitmap(file)
  const scale =
    source.width < MIN_WIDTH
      ? MIN_WIDTH / source.width
      : source.width > MAX_WIDTH
        ? MAX_WIDTH / source.width
        : 1
  if (scale === 1 && source instanceof HTMLCanvasElement) return source
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(source.width * scale)
  canvas.height = Math.round(source.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  if ('close' in source) source.close()
  return canvas
}

/* ---------- OCR worker (one, reused) ---------- */

let workerPromise: Promise<OcrWorker> | null = null

function ocrWorker(): Promise<OcrWorker> {
  workerPromise ??= import('tesseract.js')
    .then(({ createWorker }) => createWorker('eng'))
    .catch((error: unknown) => {
      workerPromise = null
      throw new ScanReaderUnavailable(String(error))
    })
  return workerPromise
}

type Rect = { left: number; top: number; width: number; height: number }

async function readArea(
  worker: OcrWorker,
  canvas: HTMLCanvasElement,
  rectangle: Rect,
  whitelist: string,
  /** Tesseract page segmentation: 6 = one block, 4 = one column of lines, 7 = one line. */
  layout: '6' | '4' | '7' = '6',
  /** Enlarge the area first: small print (~12 px) reads much better at 2×. */
  zoom = 1,
): Promise<string> {
  await worker.setParameters({
    tessedit_char_whitelist: whitelist,
    tessedit_pageseg_mode: layout as never,
    preserve_interword_spaces: '1',
  })
  if (zoom === 1) return (await worker.recognize(canvas, { rectangle })).data.text
  const area = document.createElement('canvas')
  area.width = Math.round(rectangle.width * zoom)
  area.height = Math.round(rectangle.height * zoom)
  const ctx = area.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(
    canvas,
    rectangle.left,
    rectangle.top,
    rectangle.width,
    rectangle.height,
    0,
    0,
    area.width,
    area.height,
  )
  return (await worker.recognize(area)).data.text
}

/* ---------- Clear enough to read? ---------- */

/**
 * Sharpness: the variance of the Laplacian (edge strength) of the scan in grey, on a
 * copy 800 px wide so every scan is measured at the same size. Blurry, out-of-focus or
 * heavily compressed scans have weak edges and score low.
 */
export function scanSharpness(source: HTMLCanvasElement): number {
  const width = 800
  const height = Math.max(1, Math.round((source.height * width) / source.width))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0, width, height)
  const { data } = ctx.getImageData(0, 0, width, height)
  const grey = new Float32Array(width * height)
  for (let i = 0; i < grey.length; i++)
    grey[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!
  let sum = 0
  let sumSq = 0
  let n = 0
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      const lap = grey[i - 1]! + grey[i + 1]! + grey[i - width]! + grey[i + width]! - 4 * grey[i]!
      sum += lap
      sumSq += lap * lap
      n++
    }
  }
  const mean = sum / n
  return sumSq / n - mean * mean
}

/**
 * Above this sharpness a scan is over-sharpened (scanners with strong sharpening turn the
 * passport's fine background pattern into hard lines, and the OCR then sees a picture
 * instead of text). Normal scans measure 450–900; such a scan measured 5300.
 */
export const SCAN_OVERSHARP = 2500

/**
 * Softens an over-sharpened scan: a small [1 2 1] blur, twice (about a 1 px Gaussian).
 * Done by hand, not with canvas `filter`, so it works in every browser.
 */
/** A black-and-white copy: dark print stays, coloured background patterns go. */
function blackAndWhite(source: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, 0, 0)
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = image.data
  for (let i = 0; i < d.length; i += 4) {
    const grey = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!
    d[i] = d[i + 1] = d[i + 2] = grey < 120 ? 0 : 255
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

function soften(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = canvas
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const image = ctx.getImageData(0, 0, width, height)
  const src = image.data
  const tmp = new Uint8ClampedArray(src.length)
  const pass = (from: Uint8ClampedArray, to: Uint8ClampedArray, dx: number, dy: number) => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const xa = Math.max(0, x - dx)
        const xb = Math.min(width - 1, x + dx)
        const ya = Math.max(0, y - dy)
        const yb = Math.min(height - 1, y + dy)
        const i = (y * width + x) * 4
        const a = (ya * width + xa) * 4
        const b = (yb * width + xb) * 4
        for (let c = 0; c < 3; c++)
          to[i + c] = (from[a + c]! + 2 * from[i + c]! + from[b + c]!) >> 2
        to[i + 3] = 255
      }
    }
  }
  for (let round = 0; round < 2; round++) {
    pass(src, tmp, 1, 0) // horizontal
    pass(tmp, src, 0, 1) // vertical
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

/* ---------- Images for checking ---------- */

/** The canvas (or part of it) as a JPEG data URL, at most `maxWidth` wide. */
function jpeg(canvas: HTMLCanvasElement, area: Rect | null, maxWidth: number): string {
  const r = area ?? { left: 0, top: 0, width: canvas.width, height: canvas.height }
  const scale = Math.min(1, maxWidth / r.width)
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(r.width * scale))
  out.height = Math.max(1, Math.round(r.height * scale))
  const ctx = out.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(canvas, r.left, r.top, r.width, r.height, 0, 0, out.width, out.height)
  return out.toDataURL('image/jpeg', 0.85)
}

/** An area clamped to the canvas, in whole pixels. */
function clampRect(
  canvas: HTMLCanvasElement,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Rect {
  const left = Math.max(0, Math.round(x0))
  const top = Math.max(0, Math.round(y0))
  return {
    left,
    top,
    width: Math.max(1, Math.round(Math.min(canvas.width, x1)) - left),
    height: Math.max(1, Math.round(Math.min(canvas.height, y1)) - top),
  }
}

/** The first and last columns of an area with print in them (relative to it), or null. */
function inkColumns(canvas: HTMLCanvasElement, area: Rect): [number, number] | null {
  const { data } = canvas
    .getContext('2d', { willReadFrequently: true })!
    .getImageData(area.left, area.top, area.width, area.height)
  let first = -1
  let last = -1
  for (let x = 0; x < area.width; x++) {
    let dark = 0
    for (let y = 0; y < area.height; y++) {
      const i = (y * area.width + x) * 4
      if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 100) dark++
    }
    // Two dark pixels: a letter's stroke, not a speck.
    if (dark >= 2) {
      if (first < 0) first = x
      last = x
    }
  }
  return first < 0 ? null : [first, last]
}

/* ---------- The personal data page's barcode ---------- */

/**
 * The left edge of the barcode beside the personal data page's text, or null. The barcode
 * is printed sideways: its bars are horizontal lines, all starting at the same left edge,
 * much longer than any stroke of a letter.
 */
function barcodeLeft(
  canvas: HTMLCanvasElement,
  fromX: number,
  toX: number,
  top: number,
  bottom: number,
  minRun: number,
): number | null {
  const width = toX - fromX
  const height = bottom - top
  if (width < minRun || height < 1) return null
  const { data } = canvas
    .getContext('2d', { willReadFrequently: true })!
    .getImageData(fromX, top, width, height)
  const starts: number[] = []
  for (let y = 0; y < height; y++) {
    let run = 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 110) run++
      else run = 0
      if (run === minRun) {
        starts.push(x - minRun + 1)
        break
      }
    }
  }
  // The barcode: the leftmost place where a dozen or more lines start together (a fold or
  // a page edge is one line; the emblem further right is not where the text must end).
  starts.sort((a, b) => a - b)
  const together = Math.max(3, Math.round(minRun / 4))
  for (let i = 0; i + 11 < starts.length; i++) {
    if (starts[i + 11]! - starts[i]! <= together) return fromX + starts[i]!
  }
  return null
}

/* ---------- The photo below the photo page ---------- */

/**
 * Whether the area under the photo page holds a photo: a block of non-white rows at
 * least 6% of the image tall. Counting rows (not dark pixels over the whole area)
 * finds a small photo on a full A4 page too, even with a light background and
 * clothes; a page edge, a pen mark or a line of text is far too short to pass.
 */
function hasPhotoBelow(canvas: HTMLCanvasElement, fromY: number): boolean {
  const top = Math.round(fromY)
  const height = canvas.height - top
  const minRun = canvas.height * 0.06
  if (height < minRun) return false
  const { width } = canvas
  const { data } = canvas.getContext('2d')!.getImageData(0, top, width, height)
  const STEP = 2
  let run = 0
  let gap = 0
  for (let y = 0; y < height; y += STEP) {
    let ink = 0
    let n = 0
    for (let x = 0; x < width; x += STEP) {
      const i = (y * width + x) * 4
      if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 200) ink++
      n++
    }
    if (ink / n >= 0.03) {
      run += STEP + gap
      gap = 0
      if (run >= minRun) return true
    } else if (run > 0 && gap < STEP * 3) {
      // A few pale rows inside the photo (forehead, light shirt) do not end it.
      gap += STEP
    } else {
      run = 0
      gap = 0
    }
  }
  return false
}

/* ---------- Reading ---------- */

const MRZ_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<'
const PAGE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,-:;'/+() "

function linesOf(page: { blocks: { paragraphs: { lines: Line[] }[] }[] | null }): Line[] {
  return (page.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
}

const formatError = (reason: string) =>
  `This scan is not in the right format: ${reason} ${SCAN_FORMAT_HELP}`

/**
 * Reads the scan: checks the format and returns the fields it could read. Throws
 * ScanReaderUnavailable when the OCR engine cannot run (the caller decides what then).
 */
export async function readPassportScan(file: File): Promise<ScanReadResult> {
  const canvas = await toCanvas(file)
  // Unclear scans are refused before any reading: OCR on them gives wrong values.
  const sharpness = scanSharpness(canvas)
  if (sharpness < SCAN_SHARPNESS_MIN) return { formatError: SCAN_UNCLEAR, fields: {}, unsure: [] }
  const first = await readCanvas(canvas, sharpness)
  if (!first.formatError || canvas.width >= RETRY_WIDTH) return first
  // A small scan's print can be too small to read (user, 2027-01-01: NOYON HOSSAIN's scan,
  // 1131 px wide): read it again enlarged. A scan that reads the first time is unchanged.
  const second = await readCanvas(enlarged(canvas, RETRY_WIDTH), sharpness)
  return second.formatError ? first : second
}

/** A small scan that fails is read again at this width. */
const RETRY_WIDTH = 2000

function enlarged(source: HTMLCanvasElement, width: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = Math.round((source.height * width) / source.width)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function readCanvas(canvas: HTMLCanvasElement, sharpness: number): Promise<ScanReadResult> {
  // Staff see the scan as it is; only the OCR copy is softened.
  let shown = canvas
  if (sharpness > SCAN_OVERSHARP) {
    shown = document.createElement('canvas')
    shown.width = canvas.width
    shown.height = canvas.height
    shown.getContext('2d')!.drawImage(canvas, 0, 0)
    soften(canvas)
  }
  const worker = await ocrWorker()
  const today = todayApiDate()
  const W = canvas.width

  // Pass 1: the whole image, to find where things are.
  await worker.setParameters({
    tessedit_char_whitelist: '',
    tessedit_pageseg_mode: '3' as never, // automatic layout
    preserve_interword_spaces: '0',
  })
  const { data: page } = await worker.recognize(canvas, {}, { blocks: true, text: true })
  let lines = linesOf(page)

  // The MRZ: the lowest line that looks like line 2, with line 1 just above it.
  const lowestLine2 = (all: Line[]) => {
    let index = -1
    all.forEach((l, i) => {
      if (looksLikeMrzLine2(cleanMrzLine(l.text))) index = i
    })
    return index
  }
  let line2Index = lowestLine2(lines)
  if (line2Index < 0) {
    // A photo page with a strong coloured pattern can be skipped whole (user, 2027-01-01:
    // NOYON HOSSAIN's scan). Read a black-and-white copy, where only the print is left, and
    // take its two code lines; the rest stays as read in colour.
    const { data: bwPage } = await worker.recognize(
      blackAndWhite(canvas),
      {},
      {
        blocks: true,
        text: true,
      },
    )
    const bwLines = linesOf(bwPage)
    const bw2 = lowestLine2(bwLines)
    if (bw2 >= 0) {
      const bw1 = bwLines
        .slice(0, bw2)
        .reverse()
        .find((l) => looksLikeMrzLine1(cleanMrzLine(l.text)))
      const code = [bw1, bwLines[bw2]!].filter((l): l is Line => l !== undefined)
      const codeTop = code[0]!.bbox.y0
      lines = [...lines.filter((l) => l.bbox.y1 < codeTop), ...code].sort(
        (a, b) => a.bbox.y0 - b.bbox.y0,
      )
      line2Index = lowestLine2(lines)
    }
  }
  const line2 = lines[line2Index]
  if (!line2) {
    return {
      formatError: formatError(
        'the 2-line code at the bottom of the passport photo page was not found.',
      ),
      fields: {},
      unsure: [],
    }
  }
  const line1 = lines
    .slice(0, line2Index)
    .reverse()
    .find((l) => looksLikeMrzLine1(cleanMrzLine(l.text)))
  const mrzTop = line1?.bbox.y0 ?? line2.bbox.y0 - (line2.bbox.y1 - line2.bbox.y0) * 1.5
  const mrzBottom = line2.bbox.y1
  // The smaller box: a stray mark (a "|") can stretch one line's box.
  const lineHeight = Math.max(
    Math.min(line2.bbox.y1 - line2.bbox.y0, line1 ? line1.bbox.y1 - line1.bbox.y0 : Infinity),
    10,
  )

  // The personal data page: its labels must be above the photo page.
  const words: Word[] = lines.flatMap((l) => l.words)
  const above = (w: Word) => w.bbox.y1 < mrzTop - lineHeight * 4
  // A label ("Father's", "Mother's"), never an all-caps value such as the emergency
  // contact's relationship "FATHER"; the topmost one.
  const label = (pattern: RegExp) =>
    words
      .filter((w) => above(w) && pattern.test(w.text) && !/^[A-Z]+$/.test(w.text))
      .sort((a, b) => a.bbox.y0 - b.bbox.y0)[0]
  const father = label(/^fath?er/i)
  const mother = label(/^moth?er/i)
  const labelled = lines.some(
    (l) =>
      l.bbox.y1 < mrzTop &&
      // OCR misreads the labels on a patterned page ("Porimanent Address", user 2027-01-02):
      // any label of the personal data page will do.
      /personal\s*data|p[a-z]{1,5}nent\s*addr|emergency|addr?ess\s*[:;]|telephone|relationship/i.test(
        l.text,
      ),
  )
  if (!father && !mother && !labelled) {
    return {
      formatError: formatError(
        "the personal data page (father's and mother's name, address) was not found above the photo page.",
      ),
      fields: {},
      unsure: [],
    }
  }

  // The passport-size photo: below the photo page (past its bottom edge).
  if (!hasPhotoBelow(canvas, mrzBottom + lineHeight * 2.5)) {
    return {
      formatError: formatError(
        'the passport-size photo was not found below the passport photo page.',
      ),
      fields: {},
      unsure: [],
    }
  }

  // Pass 2: the MRZ band alone, cropped tight (page edges and the watermark below
  // confuse the OCR), with only MRZ characters allowed.
  // From the code's words, not the line boxes: a stray mark at the page edge can stretch
  // a line's box far past the code.
  const mrzWords = [...line2.words, ...(line1?.words ?? [])]
  const mrzLeft = Math.min(...mrzWords.map((w) => w.bbox.x0))
  const mrzRight = Math.max(...mrzWords.map((w) => w.bbox.x1))
  const bandLeft = Math.max(0, mrzLeft - lineHeight)
  const bandTop = Math.max(0, mrzTop - lineHeight * 0.8)
  const mrzText = await readArea(
    worker,
    canvas,
    {
      left: Math.round(bandLeft),
      top: Math.round(bandTop),
      width: Math.round(Math.min(W, mrzRight + lineHeight) - bandLeft),
      height: Math.round(Math.min(canvas.height, mrzBottom + lineHeight * 0.6) - bandTop),
    },
    MRZ_CHARS,
  )
  const mrzLines = mrzText.split('\n').map(cleanMrzLine).filter(Boolean)
  const mrz2 =
    parseMrzLine2(mrzLines.find(looksLikeMrzLine2) ?? '', today) ?? parseMrzLine2(line2.text, today)
  // The machine code must read with its check digits: if 2 of the 3 (number, birth,
  // expiry) fail, the print is not clear enough to trust any field.
  const mrzFailures = mrz2
    ? [!mrz2.numberValid, !mrz2.dateOfBirth, !mrz2.expiryDate].filter(Boolean).length
    : 3
  if (mrzFailures >= 2) return { formatError: SCAN_UNCLEAR, fields: {}, unsure: [] }
  const country = mrz2?.nationality
  // Line 1 as read twice (the band alone, then the whole page): OCR may add a letter in one
  // read only ("SHEIKH<K<KRAHIM", user 2026-12-30). The personal data page decides which.
  const mrzNames = [
    parseMrzName(mrzLines.find(looksLikeMrzLine1) ?? '', country),
    line1 ? parseMrzName(line1.text, country) : null,
  ].filter((n, i, all): n is NonNullable<typeof n> => {
    if (!n) return false
    const key = mrzFullName(n)
    return all.findIndex((m) => m !== null && mrzFullName(m) === key) === i
  })
  const mrzName = mrzNames[0] ?? null
  /** The page's name checked against each read of line 1: the closest one that agrees. */
  const bestName = (pageName?: string) => {
    const letters = (value: string) => value.replace(/[^A-Z]/g, '')
    const distance = (mrz: (typeof mrzNames)[number]) =>
      editDistance(letters(mrzFullName(mrz)), letters(pageName ?? ''))
    const agreeing = mrzNames
      .map((mrz) => ({ mrz, pick: pickPassportName(mrz, pageName) }))
      .filter((c) => c.pick?.verified)
      .sort((a, b) => distance(a.mrz) - distance(b.mrz))
    return agreeing[0]?.pick ?? pickPassportName(mrzName, pageName)
  }

  // Pass 3: the personal data page's text area (left of its barcode), any text allowed.
  const mrzWidth = mrzRight - mrzLeft
  const anchor = father ?? mother
  // One row: Father's to Mother's (when both were found where expected).
  const gap = father && mother ? mother.bbox.y0 - father.bbox.y0 : 0
  const rowHeight = gap > lineHeight * 0.5 && gap < lineHeight * 4 ? gap : lineHeight * 1.4
  // "Name:" is 1 row above "Father's" and 2 rows above "Mother's".
  const rowsAbove = anchor === father ? 2.6 : 3.6
  const personalTop = anchor ? Math.max(0, anchor.bbox.y0 - rowHeight * rowsAbove) : 0
  const personalLeft = anchor ? Math.max(0, anchor.bbox.x0 - rowHeight) : mrzLeft
  // The text column ends just before the barcode (long addresses run close to it); when
  // no barcode is found, at 80% of the MRZ width. Far-right noise is cut by a gap.
  const barcode = barcodeLeft(
    canvas,
    Math.round(mrzLeft + mrzWidth * 0.6),
    Math.round(Math.min(W, mrzRight + lineHeight)),
    Math.round(anchor ? Math.max(0, anchor.bbox.y0 - lineHeight * 6) : 0),
    Math.round(mrzTop - lineHeight * 4),
    Math.round(lineHeight * 1.5),
  )
  const personalRight =
    barcode !== null ? barcode - lineHeight * 0.3 : Math.min(W, mrzLeft + mrzWidth * 0.8)
  const personalBottom = anchor
    ? Math.min(anchor.bbox.y0 + (mrzTop - anchor.bbox.y0) * 0.45, mrzTop)
    : mrzTop * 0.5
  const personalArea: Rect = {
    left: Math.round(personalLeft),
    top: Math.round(personalTop),
    width: Math.max(1, Math.round(personalRight - personalLeft)),
    height: Math.max(1, Math.round(personalBottom - personalTop)),
  }
  // Tesseract is sensitive to scale and layout: one setting reads a line another loses.
  // Try a few reads until every field is found and the name agrees with the MRZ; each
  // field comes from the first read that found it, the name from one that agrees.
  const READS: ['6' | '4', number][] = [
    ['6', 1],
    ['6', 2],
    ['4', 2],
    ['4', 1],
  ]
  const personal: PersonalPage = {}
  const nameAgrees = (name?: string) => Boolean(name && bestName(name)?.verified)
  for (const [layout, zoom] of READS) {
    const read = parsePersonalPage(
      await readArea(worker, canvas, personalArea, PAGE_CHARS, layout, zoom),
    )
    if (nameAgrees(read.name) && !nameAgrees(personal.name)) personal.name = read.name
    for (const key of Object.keys(read) as (keyof PersonalPage)[]) personal[key] ??= read[key]
    const done = personal.fatherName && personal.motherName && personal.permanentAddress
    if (done && (nameAgrees(personal.name) || (!mrzName && personal.name))) break
  }

  // The top "Name:" line is the one block reads drop most: read its row alone (one row
  // above "Father's", two above "Mother's"), with or without its label.
  if (mrzName && anchor && !nameAgrees(personal.name)) {
    const rowTop = anchor.bbox.y0 - rowHeight * (anchor === father ? 1 : 2)
    for (const zoom of [2, 1]) {
      const line = await readArea(
        worker,
        canvas,
        {
          left: Math.round(personalLeft),
          top: Math.max(0, Math.round(rowTop - rowHeight * 0.45)),
          width: Math.max(1, Math.round(personalRight - personalLeft)),
          height: Math.max(1, Math.round(rowHeight * 0.95)),
        },
        PAGE_CHARS,
        '7',
        zoom,
      )
      const single = parseNameLine(line)
      if (nameAgrees(single)) {
        personal.name = single
        break
      }
    }
  }

  // Put the fields together; anything not verified is marked unsure.
  const fields: ScanFields = {}
  const unsure: (keyof ScanFields)[] = []
  // Given Name + Surname, checked between the MRZ and the personal data page.
  const name = bestName(personal.name)
  if (name) {
    fields.passport_name = name.name
    if (!name.verified) unsure.push('passport_name')
  }

  if (mrz2) {
    if (mrz2.passportNumber) fields.passport_number = mrz2.passportNumber
    if (!mrz2.numberValid) unsure.push('passport_number')
  }
  // Dates: the MRZ's when its check digit passes, else the printed ones (unsure).
  const printed = printedDates(
    lines
      .filter((l) => l.bbox.y0 > personalBottom && l.bbox.y1 <= mrzTop)
      .map((l) => l.text)
      .join('\n'),
  )
  if (mrz2?.dateOfBirth) fields.date_of_birth = mrz2.dateOfBirth
  else if (printed[0] && printed[0] < today) {
    fields.date_of_birth = printed[0]
    unsure.push('date_of_birth')
  }
  const latest = printed[printed.length - 1]
  if (mrz2?.expiryDate) fields.passport_expiry_date = mrz2.expiryDate
  else if (printed.length > 1 && latest && latest > today) {
    fields.passport_expiry_date = latest
    unsure.push('passport_expiry_date')
  }

  if (personal.fatherName) fields.father_name = personal.fatherName
  if (personal.motherName) fields.mother_name = personal.motherName
  if (personal.permanentAddress) fields.permanent_address = personal.permanentAddress

  return {
    formatError: null,
    fields,
    unsure,
    preview: jpeg(shown, null, 1400),
    crops: fieldCrops(),
  }

  /**
   * Where each filled field is on the scan: its row on the personal data page, or the
   * printed value on the photo page (the MRZ line when the print was not found).
   */
  function fieldCrops(): Partial<Record<keyof ScanFields, string>> {
    const crops: Partial<Record<keyof ScanFields, string>> = {}
    const crop = (area: Rect) => jpeg(shown, area, 900)
    // A row around a label's middle (values sit a little lower than their labels).
    const row = (middle: number, rows = 1) =>
      clampRect(
        shown,
        personalLeft,
        middle - rowHeight * 0.55,
        personalRight,
        middle + rowHeight * (rows - 0.35),
      )
    const middleOf = (w: Word) => (w.bbox.y0 + w.bbox.y1) / 2
    if (anchor) {
      // Rows: Name, Father's, Mother's, Legal Guardian's, Permanent Address (2 lines).
      const fatherRow = father ? middleOf(father) : middleOf(anchor) - rowHeight
      // The values' column starts after the labels ("Father's Name:"): the name, father's
      // and mother's rows show the value alone, so it can be shown big enough to check.
      const labelEnd = words.find(
        (w) =>
          /^Name/i.test(w.text) &&
          w.bbox.x0 > anchor.bbox.x0 &&
          Math.abs(middleOf(w) - middleOf(anchor)) < rowHeight / 2,
      )
      const valueLeft = labelEnd ? labelEnd.bbox.x1 + rowHeight * 0.3 : null
      const valueRow = (middle: number) => {
        const band = clampRect(
          shown,
          valueLeft ?? personalLeft,
          middle - rowHeight * 0.45,
          personalRight,
          middle + rowHeight * 0.55,
        )
        if (valueLeft === null) return band
        const ink = inkColumns(shown, band)
        if (!ink) return band
        const pad = rowHeight * 0.4
        return clampRect(
          shown,
          band.left + ink[0] - pad,
          band.top,
          band.left + ink[1] + pad,
          band.top + band.height,
        )
      }
      if (fields.passport_name) crops.passport_name = crop(valueRow(fatherRow - rowHeight))
      if (fields.father_name) crops.father_name = crop(valueRow(fatherRow))
      if (fields.mother_name)
        crops.mother_name = crop(valueRow(mother ? middleOf(mother) : fatherRow + rowHeight))
      if (fields.permanent_address) {
        const label = words.find((w) => above(w) && /^perma/i.test(w.text))
        crops.permanent_address = crop(
          row(label ? middleOf(label) : fatherRow + rowHeight * 3, 1.9),
        )
      }
    } else {
      // No labels read (their small grey print can be lost; user, 2026-12-30): each value's
      // own line on the page, the topmost one (the holder's, not the emergency contact's).
      const letters = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '')
      const lineOf = (value: string) => {
        const want = letters(value)
        // OCR lists blocks out of order: top to bottom, so the holder's comes first.
        return [...lines]
          .sort((a, b) => a.bbox.y0 - b.bbox.y0)
          .find((l) => {
            if (l.bbox.y1 >= mrzTop - lineHeight * 4) return false
            const got = letters(l.text)
            return got === want || (got.length > 3 && editDistance(got, want) <= 2)
          })
      }
      const around = (l: Line) =>
        clampRect(
          shown,
          l.bbox.x0 - lineHeight * 0.6,
          l.bbox.y0 - lineHeight * 0.45,
          l.bbox.x1 + lineHeight * 0.6,
          l.bbox.y1 + lineHeight * 0.45,
        )
      const values: [keyof ScanFields, string | undefined][] = [
        ['passport_name', fields.passport_name],
        ['father_name', fields.father_name],
        ['mother_name', fields.mother_name],
        ['permanent_address', fields.permanent_address],
      ]
      // Not read on the page either (a strong pattern; user, 2027-01-02): the personal data
      // page's layout is fixed too, each row at the same place above the MRZ, in MRZ widths.
      const fixedRows: Record<string, [number, number]> = {
        passport_name: [-1.268, -1.214],
        father_name: [-1.226, -1.176],
        mother_name: [-1.192, -1.142],
        permanent_address: [-1.135, -1.035],
      }
      for (const [key, value] of values) {
        if (!value) continue
        const line = lineOf(value)
        if (line) crops[key] = crop(around(line))
        else {
          const [y0, y1] = fixedRows[key]!
          crops[key] = crop(
            clampRect(
              shown,
              mrzLeft + mrzWidth * 0.25,
              mrzTop + mrzWidth * y0,
              Math.min(personalRight, mrzLeft + mrzWidth * 0.82),
              mrzTop + mrzWidth * y1,
            ),
          )
        }
      }
    }
    // The photo page's printed values. Its print is too faint under the security pattern
    // to find by reading, but the layout is fixed: each value (with its label above) is
    // at the same place relative to the MRZ, in MRZ widths.
    const onLayout = (x0: number, x1: number, y0: number, y1: number) =>
      crop(
        clampRect(
          shown,
          mrzLeft + mrzWidth * x0,
          mrzTop + mrzWidth * y0,
          mrzLeft + mrzWidth * x1,
          mrzTop + mrzWidth * y1,
        ),
      )
    if (fields.passport_number) crops.passport_number = onLayout(0.55, 0.85, -0.53, -0.455)
    if (fields.date_of_birth) crops.date_of_birth = onLayout(0.25, 0.5, -0.31, -0.248)
    if (fields.passport_expiry_date) crops.passport_expiry_date = onLayout(0.25, 0.5, -0.152, -0.09)
    return crops
  }
}
