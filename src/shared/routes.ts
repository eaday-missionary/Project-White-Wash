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
export type AreaRoute = { id: string; name: string; stations: string[]; notes: string }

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
