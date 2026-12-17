import { lazy, Suspense, useMemo, useState, type ReactNode, type JSX } from 'react'
import { RadialMenu } from '../components/RadialMenu'
import type { RadialMenuItem } from '../components/RadialMenu'
import type { PageId } from '../components/Sidebar'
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
    description: 'Open the missionary workbook, route planner, scheduler, and tickets.',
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
    description: 'Browse images, videos, files, and your shared folders.',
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
  {
    id: 'tree-of-wisdom',
    title: 'Tree of Wisdom',
    description: 'Explore branching guides and everyday Tech Office knowledge.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M8 15H5a3 3 0 0 1-1.6-5.5A3.5 3.5 0 0 1 7 5a5.2 5.2 0 0 1 10 0 3.5 3.5 0 0 1 3.6 4.5A3 3 0 0 1 19 15h-3" />
        <path d="M12 7v10m0-5L8 8m4 6 5-5m-5 8-3 4m3-4 3 4m-3-4v5M8 12l4 3m0-4 3-4M6 21h3m6 0h3" />
      </svg>
    )
  },
  {
    id: 'the-web',
    title: 'The Web',
    description: 'Explore your knowledge in a living 3D web.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="4" y="10" width="16" height="12" rx="2" />
        <path d="M7 10V7a5 5 0 0 1 10 0v3" />
        <circle cx="12" cy="15" r="1.5" />
        <path d="M12 16.5V19" />
      </svg>
    )
  }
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
