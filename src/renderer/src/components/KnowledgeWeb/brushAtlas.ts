import * as THREE from 'three'

const brushUrls = Array.from(
  { length: 10 },
  (_, index) => new URL(`../../../program_media/brush${index + 1}.png`, import.meta.url).href
)

/** A renderer-owned atlas shares the ten original images across all brush layers. */
export function createBrushAtlas(): { texture: THREE.CanvasTexture; dispose: () => void } {
  const canvas = document.createElement('canvas')
  // Two columns, five rows; transparent gutters keep neighboring stamps out of filtering.
  canvas.width = 520
  canvas.height = 2580
  const context = canvas.getContext('2d')!
  const texture = new THREE.CanvasTexture(canvas)
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  let disposed = false
  const images = brushUrls.map((url, index) => {
    const image = new Image()
    image.onload = (): void => {
      if (disposed) return
      context.drawImage(image, (index % 2) * 260 + 2, Math.floor(index / 2) * 516 + 2, 256, 512)
      texture.needsUpdate = true
    }
    image.src = url
    return image
  })
  return {
    texture,
    dispose(): void {
      disposed = true
      images.forEach((image) => {
        image.onload = null
      })
      texture.dispose()
    }
  }
}
