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
    tutorial.estimatedMinutes >= 1 &&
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
