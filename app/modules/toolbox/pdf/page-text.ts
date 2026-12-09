import { degrees, PDFName, PDFPage, type PDFDocument } from 'pdf-lib'

type Rectangle = { x: number; y: number; width: number; height: number }

export async function replacePageArtwork(
  doc: PDFDocument,
  index: number,
  png: Uint8Array,
  bounds: Rectangle,
) {
  const image = await doc.embedPng(png)
  const target = doc.getPage(index)
  const rotation = ((target.getRotation().angle % 360) + 360) % 360
  const { x, y, width, height } = bounds
  // Start a fresh content stream while keeping the page, its boxes and annotations.
  target.node.set(PDFName.of('Contents'), doc.context.obj([]))
  PDFPage.of(target.node, target.ref, doc).drawImage(image, {
    x: x + ([90, 180].includes(rotation) ? width : 0),
    y: y + ([180, 270].includes(rotation) ? height : 0),
    width: rotation % 180 ? height : width,
    height: rotation % 180 ? width : height,
    rotate: degrees(rotation),
  })
}
