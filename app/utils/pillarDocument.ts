import type { PillarDocument } from "./pillar"
import { isPdfPresentationFile } from "./presentationFile"

/** The most text one attachment holds, the same as the API's limit. */
export const MAX_ATTACHMENT_CHARS = 10_000
/** A longer PDF would take minutes to read, and more than one reply to turn into slides. */
export const MAX_PDF_PAGES = 20
export const MAX_PDF_BYTES = 6 * 1024 * 1024

/** What the file picker offers: what Claude reads (photos and PDFs) and plain text, which the app reads itself. */
export const PILLAR_FILE_TYPES = "image/*,application/pdf,.pdf,.txt,.md,.markdown,.csv,.tsv,text/plain,text/markdown,text/csv"

const TEXT_NAME = /\.(txt|text|md|markdown|csv|tsv)$/i
const TEXT_TYPES = ["text/plain", "text/markdown", "text/csv", "text/tab-separated-values"]
const OFFICE_NAME = /\.(docx?|odt|rtf|pages|pptx?|odp|key|xlsx?|ods|numbers)$/i

export type PillarFileKind = "photo" | "pdf" | "text" | "office" | "other"

/** Phones often give a file no type, or the wrong one, so its name counts first. */
export function pillarFileKind(file: Pick<File, "name" | "type">): PillarFileKind {
  if (isPdfPresentationFile(file)) return "pdf"
  if (TEXT_NAME.test(file.name)) return "text"
  if (OFFICE_NAME.test(file.name)) return "office"
  if (file.type.startsWith("image/")) return "photo"
  if (TEXT_TYPES.includes(file.type)) return "text"
  // A camera photo can arrive with neither a type nor an ending: let the photo reader try it.
  return file.type ? "other" : "photo"
}

/** Why a file can't be added, in words for the person, with a short reason for analytics. */
export class PillarFileError extends Error {
  constructor(readonly reason: string, message: string) {
    super(message)
  }
}

export const OFFICE_FILE_MESSAGE = "Pillar can't read that kind of file yet. Save it as a PDF and add that."

/** A plain text file's words. Older Windows files that aren't UTF-8 still come out right. */
export async function readPillarText(file: File): Promise<string> {
  // Four bytes is the most a character takes, so a file past this is too long before it's read.
  if (file.size > MAX_ATTACHMENT_CHARS * 4) throw tooLong()
  const bytes = new Uint8Array(await file.arrayBuffer())
  const text = decode(bytes).replace(/\r\n?/g, "\n").trim()
  if (text.includes("\0")) throw new PillarFileError("unreadable", "That file couldn't be read as text.")
  if (!text) throw new PillarFileError("empty", "That file is empty.")
  if ([...text].length > MAX_ATTACHMENT_CHARS) throw tooLong()
  return text
}

const tooLong = () =>
  new PillarFileError("too_long", `That file is over ${MAX_ATTACHMENT_CHARS.toLocaleString("en")} characters. Copy the part you need and paste it here.`)

function decode(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes)
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder("windows-1252").decode(bytes)
  }
}

/** Counts a PDF's pages. Loaded only when someone adds a PDF. */
export async function countPdfPages(
  data: Uint8Array,
  workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.mjs", import.meta.url).toString()
): Promise<number> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs")
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  const task = pdfjs.getDocument({ data })
  try {
    return (await task.promise).numPages
  } finally {
    // Each document holds its own worker thread until it's destroyed.
    await task.destroy()
  }
}

/** A PDF ready to send as it is: Claude reads the pages itself. Checked here first, so a bad one never gets sent. */
export async function preparePillarPdf(file: File, countPages: (data: Uint8Array) => Promise<number> = (data) => countPdfPages(data)): Promise<PillarDocument & { pages: number }> {
  if (file.size > MAX_PDF_BYTES) throw new PillarFileError("too_big", "That PDF is over 6 MB. Send fewer pages, or photos of them.")
  const bytes = new Uint8Array(await file.arrayBuffer())
  let pages: number
  try {
    // pdf.js takes the bytes it's given for itself, so it gets a copy.
    pages = await countPages(bytes.slice())
  } catch (error) {
    if ((error as Error)?.name === "PasswordException") {
      throw new PillarFileError("password", "That PDF has a password. Save a copy without one and add that.")
    }
    throw new PillarFileError("unreadable", "That PDF couldn't be opened. Try saving it again, or send photos of the pages.")
  }
  if (pages > MAX_PDF_PAGES) {
    throw new PillarFileError("too_many_pages", `That PDF has ${pages} pages, and Pillar reads up to ${MAX_PDF_PAGES}. Save just the pages you need.`)
  }
  return { mediaType: "application/pdf", data: toBase64(bytes), pages }
}

function toBase64(bytes: Uint8Array) {
  let binary = ""
  // In pieces: spreading a whole file into one call overflows the stack.
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(binary)
}
