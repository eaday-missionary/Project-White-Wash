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

export function nodeLabelLines(context: CanvasRenderingContext2D, label: string): string[] {
  const lines: string[] = []
  let line = ''
  // Split long words as well as ordinary labels, keeping all text inside the paper.
  for (const letter of label) {
    if (context.measureText(line + letter).width > 54 && line) {
      lines.push(line.trim())
      line = ''
    }
    line += letter
  }
  if (line) lines.push(line.trim())
  if (lines.length > 3) {
    lines.length = 3
    let last = lines[2]
    while (context.measureText(last + '…').width > 54) last = last.slice(0, -1)
    lines[2] = last + '…'
  }
  return lines
}
