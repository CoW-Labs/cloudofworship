/**
 * Splits a song's lyrics into the pages (verses) shown one at a time.
 *
 * Sections are separated by blank lines. A section that fits on one slide is
 * one page. A longer one is spread evenly over as few pages as it needs, so a
 * 5-line section at 4 lines per slide becomes 3 + 2 rather than 4 + 1, which
 * left a single line alone on a slide. Earlier pages take the extra line.
 *
 * Each page ends with a newline, as useSong always produced.
 */
export function splitSongIntoVerses(lyrics: string, linesPerSlide: number): string[] {
  const perSlide = Math.max(1, Math.floor(Number(linesPerSlide)) || 1)
  const sections: string[][] = [[]]

  for (const raw of lyrics.replaceAll("\n \n", "\n\n").split("\n")) {
    // The clean-ups useSong has always applied.
    const line = raw
      .replaceAll("â", "'")
      .replaceAll("solo: ", "")
      .replaceAll(" ??? ", "")
      .replaceAll(" ?? ", "")
      .replaceAll("[force-verse-break]", "")
    if (line.trim() === "") sections.push([])
    else sections[sections.length - 1]!.push(line)
  }

  return sections
    .filter((section) => section.length)
    .flatMap((section) => {
      const pages = Math.ceil(section.length / perSlide)
      const base = Math.floor(section.length / pages)
      const extra = section.length % pages
      const out: string[] = []
      let start = 0
      for (let page = 0; page < pages; page++) {
        const size = base + (page < extra ? 1 : 0)
        out.push(section.slice(start, start + size).map((line) => `${line}\n`).join(""))
        start += size
      }
      return out
    })
}
