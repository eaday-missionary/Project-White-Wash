// Used once when switching existing content from local media to OneDrive.
export function hasMediaAttachments(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(hasMediaAttachments)
  return Object.entries(value).some(([key, entry]) =>
    ['videoFile', 'videoFiles', 'imageFiles'].includes(key)
      ? typeof entry === 'string'
        ? entry.length > 0
        : Array.isArray(entry) && entry.length > 0
      : hasMediaAttachments(entry)
  )
}
