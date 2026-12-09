import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { TransportError } from './transportError.js'

export const CACHE_TTL = 24 * 60 * 60 * 1000
type Entry<T> = { version: 1; key: string; fetchedAt: string; value: T }
export type Cached<T> = Entry<T> & { stale: boolean; warning?: string }

// One disk entry per source page, shared by every office client and route query.
export class TransportCache {
  private pending = new Map<string, Promise<Cached<unknown>>>()
  constructor(private directory: string) {}

  async get<T>(key: string, load: () => Promise<T>, refresh = false): Promise<Cached<T>> {
    const running = this.pending.get(key)
    if (running) return running as Promise<Cached<T>>
    const promise = this.readOrLoad(key, load, refresh)
    this.pending.set(key, promise)
    try {
      return await promise
    } finally {
      this.pending.delete(key)
    }
  }

  private async readOrLoad<T>(
    key: string,
    load: () => Promise<T>,
    refresh: boolean
  ): Promise<Cached<T>> {
    const file = join(this.directory, createHash('sha256').update(key).digest('hex') + '.json')
    let cached: Entry<T> | undefined
    try {
      const entry = JSON.parse(await readFile(file, 'utf8')) as Entry<T>
      const age = Date.now() - Date.parse(entry.fetchedAt)
      if (entry.version === 1 && entry.key === key && Number.isFinite(age) && age >= 0)
        cached = entry
      if (cached && !refresh && age < CACHE_TTL) return { ...cached, stale: false }
    } catch {
      // A missing or damaged cache is rebuilt from the source.
    }
    let value: T
    try {
      value = await load()
    } catch (error) {
      if (cached && error instanceof TransportError && error.allowStale)
        return {
          ...cached,
          stale: true,
          warning:
            'The website could not be refreshed. Showing the last cached timetable; check its retrieval date.'
        }
      throw error
    }
    const entry: Entry<T> = { version: 1, key, fetchedAt: new Date().toISOString(), value }
    try {
      await mkdir(this.directory, { recursive: true })
      const temporary = file + '.' + randomUUID() + '.tmp'
      await writeFile(temporary, JSON.stringify(entry), 'utf8')
      await rename(temporary, file)
    } catch {
      throw new TransportError(
        503,
        'The timetable cache could not be saved. Check the application or server data folder.'
      )
    }
    return { ...entry, stale: false }
  }
}
