import { lazy, Suspense, useMemo, useState, type ReactNode, type JSX } from 'react'
import { RadialMenu } from '../components/RadialMenu'
import type { RadialMenuItem } from '../components/RadialMenu'
import type { PageId } from '../components/Sidebar'
import { additionalPages } from '../data/placeholderPages'
import '../assets/DashboardPage.css'

const DevelopmentPlayground = import.meta.env.DEV
  ? lazy(() => import('../components/RadialMenu/RadialMenuPlayground'))
  : null

type DashboardProps = {
  onNavigate: (page: PageId) => void
}

const features: {
  id: PageId
  title: string
  description: string
  icon: ReactNode
}[] = [
  {
    id: 'planner',
    title: 'Transfer Planner',
    description:
      'Open the missionary workbook, route planner, ticket schedules, and ticket generator.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <>
          <rect x="4" y="5" width="16" height="15" rx="2" />
          <path d="M8 3v4m8-4v4M4 10h16m-12 4h3m2 3h3" />
        </>
      </svg>
    )
  },
  {
    id: 'software',
    title: 'Essential Software',
    description: 'Find applications and resources.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <>
          <rect x="3" y="4" width="18" height="13" rx="2" />
          <path d="M8 21h8m-4-4v4" />
        </>
      </svg>
    )
  },
  {
    id: 'playground',
    title: 'UI Playground',
    description: 'Explore interface components.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <path d="M14 17.5h7m-3.5-3.5v7" />
      </svg>
    )
  },
  {
    id: 'media-repository',
    title: 'Media Repository',
    description: 'Browse images, videos, and your shared media folders.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <circle cx="9" cy="9" r="2" />
        <path d="m3 17 6-5 4 4 3-3 5 5" />
      </svg>
    )
  },
  ...Object.entries(additionalPages).map(([id, title]) => ({
    id: id as PageId,
    title,
    description: id === 'the-web' ? 'Explore your knowledge in a living 3D web.' : 'Coming soon.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="M8 8h8M8 12h8M8 16h5" />
      </svg>
    )
  }))
]

export default function DashboardPage({ onNavigate }: DashboardProps): JSX.Element {
  const [hubBrushesEnabled, setHubBrushesEnabled] = useState(true)
  const items = useMemo<RadialMenuItem[]>(
    () =>
      features.map((feature, index) => ({
        id: feature.id,
        label: feature.title,
        description: feature.description,
        icon: (
          <>
            <span>{String(index + 1).padStart(2, '0')}</span>
            {feature.icon}
          </>
        ),
        onSelect: () => onNavigate(feature.id)
      })),
    [onNavigate]
  )

  if (
    DevelopmentPlayground &&
    new URLSearchParams(window.location.search).has('radial-playground')
  ) {
    return (
      <Suspense fallback={null}>
        <DevelopmentPlayground />
      </Suspense>
    )
  }

  return (
    <RadialMenu
      items={items}
      label="Quick Access"
      hubScale={0.7}
      hubBrushes={hubBrushesEnabled}
      hub={
        <header className="dashboard-hub-copy">
          <p>YOUR WORKSPACE</p>
          <h1>Dashboard</h1>
          <p>Welcome to Project White Wash. Your Tech Office tools in one place.</p>
          <h2>Quick Access</h2>
          <button
            type="button"
            className="dashboard-brush-toggle"
            aria-label="Center brushes"
            aria-pressed={hubBrushesEnabled}
            onClick={() => setHubBrushesEnabled((enabled) => !enabled)}
          >
            Center brushes: {hubBrushesEnabled ? 'On' : 'Off'}
          </button>
        </header>
      }
    />
  )
}
