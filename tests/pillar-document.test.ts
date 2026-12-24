import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import { describe, expect, it, vi } from "vitest"
import { countPdfPages, MAX_ATTACHMENT_CHARS, MAX_PDF_BYTES, MAX_PDF_PAGES, pillarFileKind, preparePillarPdf, readPillarText } from "~/utils/pillarDocument"

const file = (content: BlobPart, name: string, type = "") => new File([content], name, { type })

// The bundler finds the PDF reader's worker in the app; here it's named by its path.
const worker = pathToFileURL(createRequire(import.meta.url).resolve("pdfjs-dist/legacy/build/pdf.worker.mjs")).href
const countWithWorker = (data: Uint8Array) => countPdfPages(data, worker)

/** A real one-page PDF, so the page count is checked with the app's own PDF reader. */
const onePagePdf = () => {
  const objects = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>"]
  let pdf = "%PDF-1.4\n"
  const offsets = objects.map((object, index) => {
    const at = pdf.length
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
    return at
  })
  const xref = pdf.length
  pdf += `xref\n0 4\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}trailer<</Size 4/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`
  return pdf
}

describe("what kind of file was picked", () => {
  it("goes by the name first, since phones often send no type or the wrong one", () => {
    expect(pillarFileKind({ name: "Bulletin.PDF", type: "" })).toBe("pdf")
    expect(pillarFileKind({ name: "download", type: "application/pdf" })).toBe("pdf")
    expect(pillarFileKind({ name: "sermon.md", type: "application/octet-stream" })).toBe("text")
    expect(pillarFileKind({ name: "songs.csv", type: "application/vnd.ms-excel" })).toBe("text")
    expect(pillarFileKind({ name: "sermon.docx", type: "" })).toBe("office")
    expect(pillarFileKind({ name: "IMG_1.jpg", type: "image/jpeg" })).toBe("photo")
    expect(pillarFileKind({ name: "image", type: "" })).toBe("photo")
    expect(pillarFileKind({ name: "songs.zip", type: "application/zip" })).toBe("other")
  })
})

describe("reading a text file", () => {
  it("gives its words with plain line breaks", async () => {
    await expect(readPillarText(file("\ufeff# Harvest\r\n\r\n- Psalm 65\r\n", "a.md"))).resolves.toBe("# Harvest\n\n- Psalm 65")
  })

  it("reads older Windows files, so accents survive", async () => {
    // Curly quotes come out right in browsers too, but Node's decoder gets those bytes wrong, so they aren't checked here.
    await expect(readPillarText(file(new Uint8Array([0x4a, 0xe9, 0x73, 0x75, 0x73]), "a.txt"))).resolves.toBe("Jésus")
    await expect(readPillarText(file(new Uint8Array([0xff, 0xfe, 0x48, 0, 0x69, 0]), "a.txt"))).resolves.toBe("Hi")
  })

  it("says why a file can't be used", async () => {
    await expect(readPillarText(file(" \n", "a.txt"))).rejects.toMatchObject({ reason: "empty" })
    await expect(readPillarText(file("a\0b", "a.txt"))).rejects.toMatchObject({ reason: "unreadable" })
    await expect(readPillarText(file("a".repeat(MAX_ATTACHMENT_CHARS), "a.txt"))).resolves.toHaveLength(MAX_ATTACHMENT_CHARS)
    await expect(readPillarText(file("a".repeat(MAX_ATTACHMENT_CHARS + 1), "a.txt"))).rejects.toMatchObject({ reason: "too_long" })
  })
})

describe("preparing a PDF", () => {
  it("counts its pages and sends the file exactly as it is", async () => {
    const pdf = onePagePdf()
    const prepared = await preparePillarPdf(file(pdf, "a.pdf"), countWithWorker)
    expect(prepared).toMatchObject({ mediaType: "application/pdf", pages: 1 })
    expect(atob(prepared.data)).toBe(pdf)
  })

  it("keeps every byte of a file bigger than one piece", async () => {
    const bytes = Uint8Array.from({ length: 100_001 }, (_, index) => index % 256)
    const { data } = await preparePillarPdf(file(bytes, "a.pdf"), async () => 1)
    expect(Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))).toEqual(bytes)
  })

  it("refuses one that's too big, too long, locked or broken, saying which", async () => {
    const count = vi.fn(async () => 1)
    await expect(preparePillarPdf(file(new Uint8Array(MAX_PDF_BYTES + 1), "a.pdf"), count)).rejects.toMatchObject({ reason: "too_big" })
    expect(count).not.toHaveBeenCalled()
    await expect(preparePillarPdf(file("x", "a.pdf"), async () => MAX_PDF_PAGES + 1)).rejects.toMatchObject({ reason: "too_many_pages" })
    const locked = Object.assign(new Error("No password given"), { name: "PasswordException" })
    await expect(preparePillarPdf(file("x", "a.pdf"), async () => { throw locked })).rejects.toMatchObject({ reason: "password" })
    await expect(preparePillarPdf(file("not a pdf", "a.pdf"), countWithWorker)).rejects.toMatchObject({ reason: "unreadable" })
  })
})
