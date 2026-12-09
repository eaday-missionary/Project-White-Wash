import type { RouteStation } from './routes'
import type { TransportStation } from './transport'

// Train directories append line information, e.g. 수원역 경부선.
// Only link an unambiguous physical station; preserve its planner ID and name.
export function matchTrainStation(
  station: RouteStation,
  catalog: TransportStation[]
): RouteStation | null {
  const normalize = (name: string): string => name.normalize('NFC').trim()
  const exact = catalog.filter((source) => normalize(source.name) === normalize(station.name))
  const candidates = exact.length
    ? exact
    : catalog.filter(
        (source) => normalize(source.name).split(/[\s(]/)[0] === normalize(station.name)
      )
  if (candidates.length !== 1) return null
  const source = candidates[0]
  if (station.sourceId === source.id && station.sourceUrl === source.url) return null
  return { ...station, sourceId: source.id, ...(source.url ? { sourceUrl: source.url } : {}) }
}
