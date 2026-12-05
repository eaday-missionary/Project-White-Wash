import { useEffect, useState } from 'react'
import type { RecordData, Value } from '../../../shared/office'
import { officeClient } from './officeClient'

export type PlannerColumn = { id: string; label: string }
export type Missionary = { id: string; cells: Record<string, string> }
export type Departure = { id: string; departure: string; arrival: string; nextDay: boolean }
export type Schedule = {
  id: string
  mode: 'bus' | 'train' | 'subway'
  name: string
  origin: string
  destination: string
  notes: string
  times: Departure[]
}

export const standardColumns: PlannerColumn[] = [
  { id: 'firstName', label: 'First name' },
  { id: 'lastName', label: 'Last name' },
  { id: 'currentCompanion', label: 'Current companion' },
  { id: 'currentArea', label: 'Current area' },
  { id: 'newCompanion', label: 'New companion' },
  { id: 'newArea', label: 'New area' }
]
const storageKey = 'transfer-planner:v1'

// Shared edits use the same durable pending queue and revision checks as other office records.
export function useTransferPlanner(): {
  columns: PlannerColumn[]
  missionaries: Missionary[]
  schedules: Schedule[]
  shared: boolean
  error: string
  write: (kind: RecordData['kind'], id: string, value: Value | null) => void
} {
  const [local, setLocal] = useState<RecordData[]>(() => {
    if (officeClient) return []
    return JSON.parse(localStorage.getItem(storageKey) ?? '[]')
  })
  const [, refresh] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    const client = officeClient
    const update = (): void => refresh((n) => n + 1)
    client?.listeners.add(update)
    return () => {
      client?.listeners.delete(update)
    }
  }, [])

  const records = officeClient?.records ?? local
  function values<T>(kind: RecordData['kind']): T[] {
    return records.filter((r) => r.kind === kind && r.value).map((r) => r.value as T)
  }
  function write(kind: RecordData['kind'], id: string, value: Value | null): void {
    try {
      const record: RecordData = { id: `${kind}:${id}`, kind, value, revision: 0 }
      if (officeClient) {
        const before = officeClient.records.filter((r) => r.id === record.id)
        officeClient.stage(before, [record])
      } else {
        const next = local.some((r) => r.id === record.id)
          ? local.map((r) => (r.id === record.id ? record : r))
          : [...local, record]
        localStorage.setItem(storageKey, JSON.stringify(next))
        setLocal(next)
      }
      setError('')
    } catch (e) {
      setError(`Unable to preserve this edit: ${(e as Error).message}`)
    }
  }
  return {
    columns: [...standardColumns, ...values<PlannerColumn>('planner-column')],
    missionaries: values<Missionary>('missionary'),
    schedules: values<Schedule>('schedule'),
    shared: !!officeClient,
    error,
    write
  }
}
