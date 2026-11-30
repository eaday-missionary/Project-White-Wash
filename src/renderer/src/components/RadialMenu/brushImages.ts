export const brushUrls = Array.from(
  { length: 10 },
  (_, index) => new URL(`../../../program_media/brush${index + 1}.png`, import.meta.url).href
)

let brushes: Promise<HTMLImageElement[]> | undefined

export function loadBrushes(): Promise<HTMLImageElement[]> {
  brushes ??= Promise.all(
    brushUrls.map(async (url) => {
      const image = new Image()
      image.src = url
      await image.decode()
      return image
    })
  )
  return brushes
}
