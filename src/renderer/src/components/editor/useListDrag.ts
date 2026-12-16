import { useEffect, useRef, type PointerEvent, type RefObject } from 'react'

// Shared by information containers and whole tutorial steps.
export default function useListDrag(
  list: RefObject<HTMLOListElement | null>,
  move: (from: number, to: number) => void
): {
  startDrag: (event: PointerEvent<HTMLButtonElement>, from: number) => void
  cancelDrag: RefObject<(() => void) | null>
} {
  const cancelDrag = useRef<(() => void) | null>(null)
  useEffect(() => () => cancelDrag.current?.(), [])

  function startDrag(event: PointerEvent<HTMLButtonElement>, from: number): void {
    if (event.button !== 0 || cancelDrag.current) return
    const handle = event.currentTarget
    event.preventDefault()
    const scrollers: HTMLElement[] = []
    for (let parent = handle.parentElement; parent; parent = parent.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(parent).overflowY)) scrollers.push(parent)
      if (parent.tagName === 'DIALOG') break
    }
    const page = document.scrollingElement as HTMLElement | null
    if (page && !handle.closest('dialog') && !scrollers.includes(page)) scrollers.push(page)
    const initialScroll = scrollers.map((panel) => panel.scrollTop)
    const scrollDelta = (): number =>
      scrollers.reduce((sum, panel, i) => sum + panel.scrollTop - initialScroll[i], 0)
    const rows = Array.from(list.current!.children) as HTMLElement[]
    const row = rows[from]
    const boxes = rows.map((item) => item.getBoundingClientRect())
    const start = event.clientY
    const gap = parseFloat(getComputedStyle(list.current!).rowGap) || 0
    const offset = boxes[from].height + gap
    let y = start
    let to = from
    let frame = 0
    handle.setPointerCapture(event.pointerId)
    row.classList.add('is-dragging')

    // Keep document order fixed while dragging. Only the visual gap changes.
    function paint(): void {
      const dy = Math.max(
        boxes[0].top - boxes[from].top,
        Math.min(boxes[boxes.length - 1].bottom - boxes[from].bottom, y - start + scrollDelta())
      )
      row.style.transform = `translateY(${dy}px)`
      to = from
      if (dy < 0) {
        while (to > 0 && boxes[from].top + dy < boxes[to - 1].top + boxes[to - 1].height / 2) to--
      } else {
        while (
          to < rows.length - 1 &&
          boxes[from].bottom + dy > boxes[to + 1].top + boxes[to + 1].height / 2
        )
          to++
      }
      rows.forEach((item, i) => {
        if (i === from) return
        const shift = i >= to && i < from ? offset : i <= to && i > from ? -offset : 0
        item.style.transform = `translateY(${shift}px)`
      })
    }
    let lastTime = 0
    function tick(now: number): void {
      const elapsed = Math.min(32, now - lastTime)
      lastTime = now
      for (const panel of scrollers) {
        const bounds =
          panel === page ? { top: 0, bottom: window.innerHeight } : panel.getBoundingClientRect()
        const top = Math.max(0, bounds.top) + (panel.tagName === 'DIALOG' ? 90 : 0)
        const bottom = Math.min(window.innerHeight, bounds.bottom)
        const edge = Math.max(0, y - bottom + 72) - Math.max(0, top + 72 - y)
        if (!edge) continue
        const previous = panel.scrollTop
        panel.scrollTop += (Math.max(-850, Math.min(850, edge * 12)) * elapsed) / 1000
        if (panel.scrollTop !== previous) break
      }
      paint()
      frame = requestAnimationFrame(tick)
    }
    function finish(): void {
      cancelAnimationFrame(frame)
      handle.onpointermove =
        handle.onpointerup =
        handle.onpointercancel =
        handle.onlostpointercapture =
          null
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId)
      cancelDrag.current = null
      row.classList.remove('is-dragging')
      for (const item of rows) {
        item.style.transition = 'none'
        item.style.transform = ''
      }
      void row.offsetHeight
      for (const item of rows) item.style.transition = ''
    }
    cancelDrag.current = finish
    handle.onpointercancel = handle.onlostpointercapture = finish
    handle.onpointermove = (e) => {
      y = e.clientY
    }
    handle.onpointerup = (e) => {
      y = e.clientY
      paint()
      finish()
      move(from, to)
    }
    frame = requestAnimationFrame(tick)
  }

  return { startDrag, cancelDrag }
}
