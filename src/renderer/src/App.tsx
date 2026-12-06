import { connectOffice, officeClient, recordsFrom, contentFrom } from './data/officeClient'
import { collectEditors } from './data/editors'
import OfficeBar from './components/OfficeBar'
import { treeOfWisdom } from './data/treeOfWisdom'
import type { SkillTreeNode } from './components/SkillTreeMenu/skillTreeGraph'
import { lazy, Suspense, useEffect, useState, type JSX } from 'react'

import Sidebar, { type PageId } from './components/Sidebar'

import TitleBar from './components/TitleBar'

import DashboardPage from './pages/DashboardPage'
import PlaceholderPage from './pages/PlaceholderPage'
import UIPlaygroundPage from './pages/UIPlaygroundPage'
import SoftwarePage from './pages/SoftwarePage'
import MediaRepositoryPage from './pages/MediaRepositoryPage'

import defaultSoftware from './data/software.json'
import { additionalPages } from './data/placeholderPages'

import type { AppContent } from './types/resources'

const TreeOfWisdomPage = lazy(() => import('./pages/TreeOfWisdomPage'))
const KnowledgeWeb = lazy(() => import('./components/KnowledgeWeb/KnowledgeWeb'))

const initialContent: AppContent = {
  tutorials: [],
  software: defaultSoftware
}

const pageDetails = {
  planner: {
    title: 'Transfer Planner',
    description: 'Organize and manage transfers.'
  }
}

function App(): JSX.Element {
  const [currentPage, setCurrentPage] = useState<PageId>('dashboard')

  const [content, setContent] = useState<AppContent>(initialContent)

  const [roots, setRoots] = useState<readonly SkillTreeNode[]>(treeOfWisdom.roots)
  const [syncError, setSyncError] = useState('')
  const [, refreshSyncStatus] = useState(0)

  const [contentReady, setContentReady] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let cleanup = (): void => {}
    void (async () => {
      try {
        const settings = await window.api.office.settings()
        if (!active) return
        if (settings.mode === 'office') {
          const client = connectOffice(settings.address)
          const refresh = (): void => {
            if (!active) return
            refreshSyncStatus((version) => version + 1)
            const data = contentFrom(client.records)
            setContent((prev) =>
              JSON.stringify(prev) === JSON.stringify(data.content) ? prev : data.content
            )
            setRoots((prev) =>
              JSON.stringify(prev) === JSON.stringify(data.roots) ? prev : data.roots
            )
          }
          client.listeners.add(refresh)
          const stop = window.api.office.onChanged(() => {
            void client.pull().then(() => {
              if (client.inFlight) void client.save().catch(() => {})
            })
          })
          const retry = setInterval(() => {
            void client.pull().then(() => {
              if (client.pending.length || client.inFlight) void client.save().catch(() => {})
            })
          }, 15000)
          cleanup = () => {
            client.listeners.delete(refresh)
            stop()
            clearInterval(retry)
          }
          refresh()
          await client.pull()
        } else {
          const saved = await window.api.content.load()
          if (active && saved) setContent(saved)
          const stored = localStorage.getItem('tree-of-wisdom:nodes')
          if (stored && active) setRoots(JSON.parse(stored))
        }
      } catch (e) {
        if (active) setLoadError((e as Error).message)
      } finally {
        if (active) setContentReady(true)
      }
    })()
    return () => {
      active = false
      cleanup()
    }
  }, [])

  async function saveAll(): Promise<void> {
    setSyncError('')
    let editorError: unknown
    try {
      await collectEditors()
    } catch (e) {
      editorError = e
    }
    try {
      await officeClient?.save()
      if (editorError) throw editorError
    } catch (e) {
      setSyncError((e as Error).message)
      throw e
    }
  }
  useEffect(() => {
    const timer = setInterval(() => {
      void saveAll().catch(() => {})
    }, 60000)
    return () => clearInterval(timer)
  }, [])

  async function saveContent(next: AppContent): Promise<void> {
    if (officeClient) {
      const current = contentFrom(officeClient.records)
      officeClient.stage(
        recordsFrom(current.content, current.roots),
        recordsFrom(next, current.roots)
      )
      await officeClient.save()
    } else {
      await window.api.content.save(next)
      setContent(next)
    }
  }
  async function saveRoots(next: readonly SkillTreeNode[]): Promise<void> {
    if (officeClient) {
      const current = contentFrom(officeClient.records)
      officeClient.stage(
        recordsFrom(current.content, current.roots),
        recordsFrom(current.content, next)
      )
      await officeClient.save()
    } else {
      localStorage.setItem('tree-of-wisdom:nodes', JSON.stringify(next))
      setRoots(next)
    }
  }

  function renderPage(): JSX.Element {
    if (!contentReady) {
      return <p>Loading content...</p>
    }

    if (loadError) {
      return (
        <div className="page">
          <h1>Unable to load content</h1>
          <p className="page-description">{loadError}</p>
          <p className="page-description">
            The saved file has not been overwritten. Check the local content file before continuing.
          </p>
        </div>
      )
    }

    switch (currentPage) {
      case 'dashboard':
        return <DashboardPage onNavigate={setCurrentPage} />

      case 'software':
        return <SoftwarePage content={content} onSave={saveContent} />

      case 'playground':
        return <UIPlaygroundPage />

      case 'planner':
        return (
          <PlaceholderPage
            title={pageDetails.planner.title}
            description={pageDetails.planner.description}
            onReturn={() => setCurrentPage('dashboard')}
          />
        )
      case 'tree-of-wisdom':
        return (
          <Suspense fallback={<p>Loading Tree of Wisdom...</p>}>
            <TreeOfWisdomPage roots={roots} onSave={saveRoots} />
          </Suspense>
        )
      case 'media-repository':
        return <MediaRepositoryPage />
      case 'the-web':
        return (
          <Suspense fallback={<p>Loading The Web...</p>}>
            <KnowledgeWeb />
          </Suspense>
        )
      case 'tech-support':
      case 'secret-scrolls':
        return (
          <PlaceholderPage
            title={additionalPages[currentPage]}
            onReturn={() => setCurrentPage('dashboard')}
          />
        )
    }
  }

  return (
    <div className="desktop-app">
      <TitleBar />
      <OfficeBar saveAll={saveAll} error={syncError} />

      <div className="app-shell">
        <Sidebar currentPage={currentPage} onNavigate={setCurrentPage} />

        <main
          className={`main-content${currentPage === 'dashboard' ? ' main-content--dashboard' : ''}${currentPage === 'tree-of-wisdom' ? ' main-content--tree' : ''}${currentPage === 'the-web' ? ' main-content--web' : ''}`}
        >
          {renderPage()}
        </main>
      </div>
    </div>
  )
}

export default App
