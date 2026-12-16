import { isImageReference, isVideoReference } from '../../../shared/mediaFiles'
import type { Tutorial } from '../types/resources'

export function getCategoryOptions(items: { category: string }[]): {
  value: string
  label: string
}[] {
  return [
    { value: 'all', label: 'All categories' },
    ...Array.from(new Set(items.map((item) => item.category))).map((category) => ({
      value: category,
      label: category
    }))
  ]
}

export function isWebsite(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

export function videoSource(filename: string): string | undefined {
  if (!isVideoReference(filename)) return undefined
  return `app-video://local/${encodeURIComponent(filename)}`
}
export function imageSource(filename: string): string | undefined {
  if (!isImageReference(filename)) return undefined
  return `app-image://local/${encodeURIComponent(filename)}`
}

export function hasRequiredTutorialFields(tutorial: Tutorial): boolean {
  return (
    !!tutorial.title.trim() &&
    !!tutorial.category.trim() &&
    Number.isFinite(tutorial.estimatedMinutes) &&
    tutorial.estimatedMinutes >= 0 &&
    tutorial.steps.length > 0 &&
    tutorial.steps.every((step) => step.title.trim() && step.body.trim())
  )
}

export function withStepTitles(tutorial: Tutorial): Tutorial {
  return {
    ...tutorial,
    steps: tutorial.steps.map((step, index) =>
      step.title.trim() ? step : { ...step, title: `Step ${index + 1}` }
    )
  }
}

// Legacy arrays stay intact until the user edits the ordered containers.
export function stepBlocks(
  step: import('../types/resources').TutorialStep
): import('../../../shared/office').ContentBlock[] {
  if (step.blocks) return step.blocks
  return [
    ...(step.files ?? []).map((value) => ({ kind: 'file' as const, value })),
    ...(step.links ?? []).map((value) => ({ kind: 'link' as const, value })),
    ...(step.videoFiles ?? []).map((value) => ({ kind: 'video' as const, value })),
    ...(step.imageFiles ?? []).map((value) => ({ kind: 'image' as const, value }))
  ]
}
