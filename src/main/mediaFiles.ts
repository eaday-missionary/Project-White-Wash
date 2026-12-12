import { createReadStream, constants } from 'node:fs'
import { copyFile, mkdir, readdir, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, extname, join } from 'node:path'
async function mediaHash(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export async function importMediaFile(
  source: string,
  directory: string,
  validate: (filename: string) => boolean
): Promise<string> {
  const filename = basename(source)
  await mkdir(directory, { recursive: true })
  const files = await readdir(directory, { withFileTypes: true })
  const sourceSize = (await stat(source)).size
  let sourceHash: string | undefined
  for (const file of files) {
    if (!file.isFile() || !validate(file.name)) continue
    const existing = join(directory, file.name)
    if ((await stat(existing)).size !== sourceSize) continue
    sourceHash ??= await mediaHash(source)
    if ((await mediaHash(existing)) === sourceHash) return file.name
  }
  sourceHash ??= await mediaHash(source)
  const target = `${sourceHash}${extname(filename).toLowerCase()}`
  await copyFile(source, join(directory, target), constants.COPYFILE_EXCL)
  return target
}
