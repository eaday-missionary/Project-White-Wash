export type TransportProvider = 'intercity' | 'express' | 'train' | 'subway'
export interface TransportStation {
  id: string
  name: string
  url?: string
}
export interface TransportDeparture {
  service: string
  // Clock times from the published timetable; no invented travel date.
  departure: string
  arrival: string | null
  arrivalDayOffset: number
  departureDate?: string
  arrivalDate?: string
  fare: number | null
  duration: string | null
}
export interface TransportResult {
  departures: TransportDeparture[]
  fetchedAt: string
  source: string
  sourceUrl: string
  sourceUpdatedAt: string | null
  origin: string
  destination: string
  warning?: string
}
export interface TransportStatus {
  providers: { id: TransportProvider; configured: boolean; supported: boolean }[]
}
