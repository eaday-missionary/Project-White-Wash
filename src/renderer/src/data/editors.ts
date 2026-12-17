import { useEffect, useRef, useState } from 'react'
import { officeClient } from './officeClient'
import type { RecordData } from '../../../shared/office'

export const draftEvents = new EventTarget()
export const dirtyDrafts = new Set<string>()
const editors = new Set<() => Promise<void>>()
export async function collectEditors(): Promise<void> {
  const errors: string[] = []
  for (const save of [...editors]) {
    try {
      await save()
    } catch (e) {
      errors.push((e as Error).message)
    }
  }
  if (errors.length) throw Error(errors.join(' ? '))
}
// Editor drafts include the revision baseline from when editing began. Remote refreshes
// never advance that baseline until this editor's own changes are confirmed.
export function useDraft<T>(
  key: string,
  initial: () => T
): [T, React.Dispatch<React.SetStateAction<T>>, RecordData[]] {
  const storageKey = `${officeClient?.key ?? 'standalone'}:editor:${key}`
  const [saved] = useState(() => {
    const raw = localStorage.getItem(storageKey)
    return raw ? JSON.parse(raw) : null
  })
  const [value, setValue] = useState<T>(() => saved?.value ?? initial())
  const [base] = useState<RecordData[]>(() =>
    (saved?.base ?? officeClient?.snapshot.records ?? [])
      .filter((record: RecordData) =>
        key.startsWith('resource:')
          ? record.kind === 'software' || record.kind === 'tutorial'
          : key.startsWith('web-information:')
            ? record.id === 'web:graph'
            : key.startsWith('information:')
              ? record.id === 'node:' + key.slice('information:'.length, key.lastIndexOf(':'))
              : record.kind === 'node' || record.kind === 'roots'
      )
      .map((record: RecordData) => ({
        ...record,
        value: key.endsWith(':format') ? record.value : null
      }))
  )
  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify({ value, base }))
    dirtyDrafts.add(storageKey)
    draftEvents.dispatchEvent(new Event('change'))
  }, [storageKey, value, base])
  // Explicit Cancel/Discard removes this draft; navigation retains it for recovery.
  return [value, setValue, base]
}
export function clearDraft(key: string): void {
  const storageKey = `${officeClient?.key ?? 'standalone'}:editor:${key}`
  localStorage.removeItem(storageKey)
  dirtyDrafts.delete(storageKey)
  draftEvents.dispatchEvent(new Event('change'))
}
export function useEditorSave(
  action: () => Promise<void>,
  onDiscard?: (ids: string[]) => void
): void {
  const latest = useRef(action)
  const discard = useRef(onDiscard)
  useEffect(() => {
    discard.current = onDiscard
  }, [onDiscard])
  useEffect(() => {
    latest.current = action
  }, [action])
  useEffect(() => {
    const save = (): Promise<void> => latest.current()
    editors.add(save)
    const close = (event: Event): void => discard.current?.((event as CustomEvent<string[]>).detail)
    window.addEventListener('office-discard-editors', close)
    return () => {
      editors.delete(save)
      window.removeEventListener('office-discard-editors', close)
    }
  }, [])
}
