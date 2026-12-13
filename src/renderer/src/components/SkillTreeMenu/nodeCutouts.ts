import cutout1 from '../../../program_media/vines/node cutouts/1.png'
import cutout2 from '../../../program_media/vines/node cutouts/2.png'
import cutout3 from '../../../program_media/vines/node cutouts/3.png'
import cutout4 from '../../../program_media/vines/node cutouts/4.png'
import cutout5 from '../../../program_media/vines/node cutouts/5.png'

export const NODE_SIZE = 72
export const NODE_RADIUS = NODE_SIZE / 2
const images = [cutout1, cutout2, cutout3, cutout4, cutout5].map((url) => {
  const image = new Image()
  image.src = url
  return image
})
const choices = new Map<string, number>()

export function nodeCutout(id: string): HTMLImageElement {
  // The parent shown inside its own branch is a second graph entry for the same node.
  const [, key] = JSON.parse(id) as [string, string]
  let choice = choices.get(key)
  if (choice === undefined) {
    const storageKey = `tree-node-cutout:${key}`
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved !== null && /^[0-4]$/.test(saved)) choice = Number(saved)
    } catch {
      // The in-memory choice still works when storage is unavailable.
    }
    choice ??= Math.floor(Math.random() * images.length)
    choices.set(key, choice)
    try {
      localStorage.setItem(storageKey, String(choice))
    } catch {
      // Storage can be disabled or full.
    }
  }
  return images[choice]
}

export const LABEL_FONT = '600 10px "Segoe UI", sans-serif'
export const LINE_HEIGHT = 12

export interface NodeLabel {
  lines: string[]
  width: number
  height: number
}

export function measureNodeLabel(context: CanvasRenderingContext2D, label: string): NodeLabel {
  const lines: string[] = []
  let line = ''
  // Prefer one line, allowing a single wide word to extend beyond the paper.
  for (const word of label.trim().split(/\s+/)) {
    const candidate = line ? line + ' ' + word : word
    if (line && context.measureText(candidate).width > 86) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  }
  lines.push(line)
  const width = Math.ceil(Math.max(...lines.map((text) => context.measureText(text).width))) + 12
  return { lines, width, height: lines.length * LINE_HEIGHT + 8 }
}
