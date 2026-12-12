import type { AreaRoute, RouteStation } from '../../../shared/routes'
import { stationGroups } from './transportOptions'

export const routeModes = {
  intercity: '시외',
  express: '고속',
  train: '고속철도',
  subway: '지하철'
}
export const connectionMethods = { ...routeModes, walk: 'Walk / transfer', other: 'Other' }
const stationId = (name: string): string => `initial-${name}`

export const initialStations: RouteStation[] = stationGroups.flatMap((group) =>
  group.stations.map((name) => ({
    id: stationId(name),
    name,
    mode:
      group.label === 'bus'
        ? name.includes('고속')
          ? 'express'
          : 'intercity'
        : (group.label as 'train' | 'subway'),
    notes: ''
  }))
)
for (const name of ['정읍고속버스터미널', '정읍시외버스터미널'])
  initialStations.push({
    id: stationId(name),
    name,
    mode: name.includes('고속') ? 'express' : 'intercity',
    notes: ''
  })

// Editable starting assignments. Connections are deliberately entered by the planner.
const assignments: Record<string, string[]> = {
  곡반정: ['수원버스터미널'],
  공주: ['공주종합버스터미널'],
  군산: ['군산시외버스터미널'],
  김제: ['김제종합버스터미널'],
  남원: ['남원공용버스터미널'],
  논산: ['논산버스터미널'],
  대전1: ['유성시외버스정류소'],
  대전2: ['대전복합터미널'],
  덕진: ['전주고속버스터미널', '전주시외버스공용터미널', '덕진정류장'],
  분당: ['성남종합버스터미널', '야탑역'],
  상당: ['청주시외버스터미널'],
  서산: ['서산공용버스터미널'],
  세종: ['세종고속시외버스터미널', '세종청사정류소'],
  수원: ['수원버스터미널'],
  수지: ['수지구청역'],
  신갈: ['신갈역'],
  신풍: ['수원버스터미널'],
  아산: ['아산시외버스터미널'],
  오산: ['수원버스터미널'],
  온양: ['아산시외버스터미널', '온양온천역'],
  완산: ['전주시외버스공용터미널', '완산동간이정류소'],
  이천: ['이천종합터미널', '이천역'],
  익산: ['익산시외버스터미널'],
  전주: ['전주고속버스터미널', '전주시외버스공용터미널'],
  정읍: ['정읍고속버스터미널', '정읍공용버스터미널', '정읍시외버스터미널', '정읍역'],
  제천: ['제천버스터미널', '제천역'],
  천안: ['천안시외버스터미널', '천안역', '천안아산역'],
  청주: ['청주시외버스터미널', '청주역'],
  충주: ['충주공용버스터미널', '충주역'],
  평택: ['평택시외버스터미널', '평택역', '평택지제역'],
  험프리즈: ['평택시외버스터미널'],
  흥덕: ['청주시외버스터미널', '흥덕터미널']
}
export const initialAreas: AreaRoute[] = Object.entries(assignments).map(([name, stations]) => ({
  id: `initial-${name}`,
  name,
  stations: stations.map(stationId),
  notes: ['상당', '수지', '신갈', '신풍', '오산', '험프리즈'].includes(name)
    ? 'Starting suggestion — review area access before planning transfers.'
    : ''
}))
