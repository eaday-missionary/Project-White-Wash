import { isImageFilename } from './imageFiles'

export function isVideoFilename(value: string): boolean {
  // eslint-disable-next-line no-control-regex -- Reject control characters in imported filenames.
  return /^[^<>:"/\\|?*\x00-\x1f]+\.(mp4|webm|mov|m4v|ogv)$/i.test(value)
}

function isReference(value: string, validate: (filename: string) => boolean): boolean {
  return validate(value.startsWith('App-content/') ? value.slice('App-content/'.length) : value)
}

export const isImageReference = (value: string): boolean => isReference(value, isImageFilename)
export const isVideoReference = (value: string): boolean => isReference(value, isVideoFilename)
