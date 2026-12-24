/** A made-up PDF of two A4 pages, with a line of words on each, small enough to read here. */
const page = (n: number, contents: number) => `${n} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F 3 0 R>>>>/Contents ${contents} 0 R>>endobj\n`
const words = (n: number, text: string) => {
  const drawn = `BT /F 28 Tf 60 700 Td (${text}) Tj ET`
  return `${n} 0 obj<</Length ${drawn.length}>>stream\n${drawn}\nendstream endobj\n`
}
export const PDF = Buffer.from(
  `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[4 0 R 6 0 R]/Count 2>>endobj\n3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n${page(4, 5)}${words(5, 'Made up for a test')}${page(6, 7)}${words(7, 'Its second page')}trailer<</Root 1 0 R>>\n%%EOF\n`
)
