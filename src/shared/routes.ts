import type { TransportProvider } from './transport'

export type RouteStation = {
  id: string
  name: string
  mode: TransportProvider
  notes: string
  sourceId?: string
  sourceUrl?: string
  inPersonTicket?: boolean
}
export type RouteConnection = {
  id: string
  name?: string
  origin: string
  destination: string
  method: TransportProvider | 'walk' | 'other'
  bidirectional: true
  minutes: number | null
  notes: string
}

export const zones = ['경기', '수원', '청주', '대전', '전주'] as const
export type Zone = (typeof zones)[number]
export type AreaRoute = {
  id: string
  name: string
  stations: string[]
  notes: string
  zone?: Zone
  connectedAreas?: string[]
}
const zoneAreas: Record<Zone, string[]> = {
  경기: ['분당', '수지', '신갈', '이천'],
  수원: ['곡반정', '신풍', '오산', '평택', '험프리즈'],
  청주: ['상당', '온양', '제천', '천안', '충주', '흥덕'],
  대전: ['공주', '논산', '대전1', '대전2', '서산', '세종'],
  전주: ['군산', '김제', '남원', '덕진', '완산', '익산', '정읍']
}
export function zoneFor(name: string): Zone | undefined {
  return zones.find((zone) => zoneAreas[zone].includes(name.trim().normalize('NFC')))
}
export function byZone<T>(
  items: T[],
  areas: AreaRoute[],
  areaName: (item: T) => string
): { zone: string; items: T[] }[] {
  const assigned = new Map(areas.map((a) => [a.name.trim().normalize('NFC'), a.zone]))
  const groups = new Map<string, T[]>([...zones, 'Unassigned'].map((zone) => [zone, []]))
  for (const item of items) {
    const name = areaName(item).trim().normalize('NFC')
    const zone = assigned.get(name) ?? zoneFor(name) ?? 'Unassigned'
    groups.get(zone)!.push(item)
  }
  return [...groups].filter(([, items]) => items.length).map(([zone, items]) => ({ zone, items }))
}
export function linkedAreas(a: AreaRoute, b: AreaRoute): boolean {
  return a.id !== b.id && !!(a.connectedAreas?.includes(b.id) || b.connectedAreas?.includes(a.id))
}

export const routeSections = [
  { method: 'intercity', title: 'Intercity Bus Terminal', symbol: '-' },
  { method: 'train', title: 'Train Station', symbol: '#' },
  { method: 'subway', title: 'Subway Station', symbol: '+' },
  { method: 'walk', title: 'Within Walking/Bus Distance', symbol: '=' }
] as const

export function connectionSection(
  method: RouteConnection['method']
): (typeof routeSections)[number]['method'] {
  return method === 'express' ? 'intercity' : method === 'other' ? 'walk' : method
}

export function connectionName(connection: RouteConnection, stations: RouteStation[]): string {
  return (
    connection.name ??
    [connection.origin, connection.destination]
      .map((id) => stations.find((station) => station.id === id)?.name ?? 'Removed station')
      .join(
        routeSections.find((section) => section.method === connectionSection(connection.method))!
          .symbol
      )
  )
}
