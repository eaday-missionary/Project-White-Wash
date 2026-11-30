export const imageExtensions = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif']

export function isImageFilename(filename: string): boolean {
  const dot = filename.lastIndexOf('.')
  return (
    dot > 0 &&
    // eslint-disable-next-line no-control-regex -- Reject control characters in imported filenames.
    !/[<>:"/\\|?*\x00-\x1f]/.test(filename) &&
    imageExtensions.includes(filename.slice(dot + 1).toLowerCase())
  )
}
