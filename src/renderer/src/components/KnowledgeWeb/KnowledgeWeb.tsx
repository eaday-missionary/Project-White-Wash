import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import { officeClient } from '../../data/officeClient'
import type { SettledWeb } from './graphEngine'
import { createWebRenderer, type WebView } from './webRenderer'
import { sampleData, type WebData, type WebNode } from './sampleData'
import { addConnectedNode, deleteNode, renameNode } from './webModel'
import { nodeColor } from './webNodes'
import SkillNodeContent from '../SkillTreeMenu/SkillNodeContent'
import type { SkillNodeInformation } from '../SkillTreeMenu/skillTreeGraph'
import '../SkillTreeMenu/SkillTreeMenu.css'
import './KnowledgeWeb.css'

interface KnowledgeWebProps {
  data?: WebData
  onNodeSelect?: (node: WebNode | null) => void
}

// Standalone edits stay in this session. Office mode uses one revision for the
// topology and positions so every link always has both endpoints.
const emptyGraph: WebData = { nodes: [], links: [] }
function officeGraph(): WebData {
  const value = officeClient?.records.find((r) => r.id === 'web:graph')?.value
  return value
    ? { nodes: value.nodes as WebNode[], links: value.links as WebData['links'] }
    : emptyGraph
}
let sessionData = emptyGraph

function spatialData(graph: WebData): WebData {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => {
      const spatial = { ...node }
      delete spatial.information
      return spatial
    })
  }
}

function NodeIcon({ kind }: { kind: 'rename' | 'add' | 'delete' | 'information' }): JSX.Element {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      {kind === 'information' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 10v7M12 6v1" />
        </>
      ) : kind === 'add' ? (
        <path d="M12 5v14M5 12h14" />
      ) : kind === 'rename' ? (
        <path d="m15 4 5 5M4 20l5-1L21 7a2 2 0 0 0-4-4L5 15l-1 5Z" />
      ) : (
        <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7" />
      )}
    </svg>
  )
}

export default function KnowledgeWeb({ data, onNodeSelect }: KnowledgeWebProps): JSX.Element {
  const [graph, setGraph] = useState<WebData>(
    () => data ?? (officeClient ? officeGraph() : sessionData)
  )
  const graphRef = useRef(graph)
  const [renderGraph, setRenderGraph] = useState(graph)
  const [previousData, setPreviousData] = useState(data)
  if (data !== previousData) {
    setPreviousData(data)
    if (data) {
      setGraph(data)
      setRenderGraph(data)
    }
  }
  const host = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const renderer = useRef<ReturnType<typeof createWebRenderer> | null>(null)
  const view = useRef<WebView | undefined>(undefined)
  const onSelect = useRef(onNodeSelect)
  const activeId = useRef<string | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const editingRef = useRef(false)
  const [active, setActive] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  const [color, setColor] = useState('#ffffff')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [informationId, setInformationId] = useState<string | null>(null)
  const [editingInformation, setEditingInformation] = useState(false)
  const informationNode = graph.nodes.find((item) => item.id === informationId)
  const node = graph.nodes.find((item) => item.id === active)
  const selectedNode = graph.nodes.find((item) => item.id === selected)

  const keep = useCallback((): void => {
    clearTimeout(hideTimer.current)
  }, [])
  function show(id: string): void {
    keep()
    activeId.current = id
    setActive(id)
    renderer.current?.track(id)
  }
  const dismiss = useCallback((): void => {
    keep()
    activeId.current = null
    setActive(null)
    setEditing(false)
    editingRef.current = false
    renderer.current?.track(null)
  }, [keep])
  function hide(): void {
    keep()
    hideTimer.current = setTimeout(() => {
      if (editingRef.current || overlay.current?.matches(':hover')) return
      dismiss()
    }, 300)
  }
  const applyGraph = useCallback((next: WebData): void => {
    if (JSON.stringify(spatialData(next)) !== JSON.stringify(spatialData(graphRef.current)))
      setRenderGraph(next)
    graphRef.current = next
    setGraph(next)
  }, [])
  useEffect(() => {
    const client = officeClient
    if (data) {
      graphRef.current = data
      return
    }
    if (!client) return
    const refresh = (): void => {
      const current = officeGraph()
      if (JSON.stringify(current) === JSON.stringify(graphRef.current)) return
      applyGraph(current)
      if (activeId.current && !current.nodes.some((n) => n.id === activeId.current)) dismiss()
    }
    client.listeners.add(refresh)
    return () => {
      client.listeners.delete(refresh)
    }
  }, [data, applyGraph, dismiss])
  async function publish(next: WebData): Promise<void> {
    if (data) return
    const client = officeClient
    if (!client) {
      sessionData = next
      return
    }
    const id = 'web:graph'
    try {
      client.stage(
        client.records.filter((r) => r.id === id),
        [
          {
            id,
            kind: 'web',
            revision: 0,
            value: { id: 'graph', nodes: next.nodes, links: next.links }
          }
        ]
      )
    } catch (e) {
      applyGraph(officeGraph())
      throw e
    }
    await client.save()
  }
  function change(next: WebData): void {
    applyGraph(next)
    void publish(next).catch((reason: Error) => setError(reason.message))
  }
  async function saveInformation(
    information: SkillNodeInformation | undefined,
    auto = false
  ): Promise<void> {
    if (information && information.format !== 'information')
      throw Error('Choose information items for web nodes.')
    const current = graphRef.current
    if (!current.nodes.some((item) => item.id === informationId))
      throw Error('This node was deleted. Your information draft is kept locally.')
    const next = {
      ...current,
      nodes: current.nodes.map((item) =>
        item.id === informationId ? { ...item, information } : item
      )
    }
    applyGraph(next)
    await publish(next)
    if (!auto) setEditingInformation(false)
  }
  function add(source: WebNode): void {
    try {
      const next = addConnectedNode(graphRef.current, source.id)
      change(next)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to add node.')
    }
  }
  function finishRename(save: boolean): void {
    if (save && node) change(renameNode(graphRef.current, node.id, name, color))
    setEditing(false)
    editingRef.current = false
  }
  useEffect(() => {
    onSelect.current = onNodeSelect
  }, [onNodeSelect])
  useEffect(() => {
    if (!host.current) return
    setError('')
    setBusy(true)
    const worker = new Worker(new URL('./graph.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<{ web?: SettledWeb; error?: string }>): void => {
      worker.terminate()
      try {
        if (event.data.error) throw new Error(event.data.error)
        if (!host.current || !event.data.web) return
        renderer.current = createWebRenderer(
          host.current,
          event.data.web,
          {
            onMove(positions) {
              const byId = new Map(positions.map((item) => [item.id, item.position]))
              // Position edits already live in the renderer. Retain the authored data
              // without replacing graph state, the worker, canvas, or GPU resources.
              graphRef.current = {
                ...graphRef.current,
                nodes: graphRef.current.nodes.map((item) => ({
                  ...item,
                  position: byId.get(item.id) ?? item.position
                }))
              }
              void publish(graphRef.current).catch((reason: Error) => setError(reason.message))
            },
            onSelect(item) {
              setSelected(item?.id ?? null)
              if (item) show(item.id)
              else dismiss()
              onSelect.current?.(item)
            },
            onHover(item) {
              if (overlay.current?.matches(':hover')) return
              if (item && !editingRef.current) show(item.id)
              else if (!item) hide()
            },
            onProject(bounds) {
              const menu = overlay.current
              if (!menu || !host.current) return
              const w = menu.offsetWidth,
                h = menu.offsetHeight
              const width = host.current.clientWidth,
                height = host.current.clientHeight
              const gap = 10,
                margin = 8
              const clampX = (x: number): number =>
                Math.max(margin, Math.min(width - w - margin, x))
              const clampY = (y: number): number => Math.max(85, Math.min(height - h - margin, y))
              const candidates = [
                { x: clampX(bounds.x - w / 2), y: bounds.top - gap - h },
                { x: clampX(bounds.x - w / 2), y: bounds.bottom + gap },
                { x: bounds.right + gap, y: clampY(bounds.y - h / 2) },
                { x: bounds.left - gap - w, y: clampY(bounds.y - h / 2) }
              ]
              const placement = candidates.find(
                ({ x, y }) =>
                  x >= margin && y >= 85 && x + w <= width - margin && y + h <= height - margin
              )
              // Never clamp a menu back over the node. If its outline fills the
              // viewport, hide the tools until there is enough space beside it.
              menu.style.visibility = bounds.visible && placement ? 'visible' : 'hidden'
              if (placement) {
                menu.style.left = `${placement.x}px`
                menu.style.top = `${placement.y}px`
              }
              menu.dataset.nodeX = `${bounds.x}`
              menu.dataset.nodeY = `${bounds.y}`
            }
          },
          view.current
        )
        renderer.current.track(activeId.current)
      } catch (reason) {
        setError(
          `Unable to open The Web: ${reason instanceof Error ? reason.message : 'WebGL unavailable'}`
        )
      } finally {
        setBusy(false)
      }
    }
    worker.onerror = (): void => {
      worker.terminate()
      setError('Unable to prepare The Web.')
      setBusy(false)
    }
    worker.postMessage(renderGraph)
    return () => {
      worker.terminate()
      view.current = renderer.current?.getView() ?? view.current
      renderer.current?.dispose()
      renderer.current = null
    }
    // Event callbacks read stable refs; graph changes replace all renderer-owned resources.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderGraph])
  useEffect(() => () => clearTimeout(hideTimer.current), [])

  return (
    <section className="knowledge-web" aria-label="The Web" aria-busy={busy}>
      <div className="knowledge-web__canvas" ref={host} />
      <header className="knowledge-web__header">
        <h1>The Web</h1>
        <button type="button" onClick={() => renderer.current?.reset()}>
          Reset View
        </button>
      </header>
      {node && (
        <div
          ref={overlay}
          className="knowledge-web__node-tools"
          data-node-id={node.id}
          onPointerEnter={keep}
          onPointerDown={(event) => event.stopPropagation()}
          onPointerLeave={hide}
          onFocus={keep}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) hide()
          }}
        >
          <span className="knowledge-web__node-name">{node.name}</span>
          {editing ? (
            <form
              onSubmit={(event) => {
                event.preventDefault()
                finishRename(true)
              }}
            >
              <input
                aria-label="Node name"
                value={name}
                autoFocus
                maxLength={120}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') finishRename(false)
                }}
              />
              <input
                type="color"
                aria-label="Node color"
                title="Node color"
                value={color}
                onChange={(event) => setColor(event.target.value)}
              />
              <button type="submit" aria-label="Save node name" disabled={!name.trim()}>
                Save
              </button>
              <button type="button" aria-label="Cancel rename" onClick={() => finishRename(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <div
              className="knowledge-web__actions"
              role="group"
              aria-label={`Actions for ${node.name}`}
            >
              <button
                type="button"
                title="Edit node name and color"
                aria-label={`Rename ${node.name}`}
                disabled={busy}
                onClick={() => {
                  keep()
                  setName(node.name)
                  setColor(nodeColor(node))
                  setEditing(true)
                  editingRef.current = true
                }}
              >
                <NodeIcon kind="rename" />
              </button>
              <button
                type="button"
                title="Add connected node"
                aria-label={`Add node connected to ${node.name}`}
                disabled={busy}
                onClick={() => add(node)}
              >
                <NodeIcon kind="add" />
              </button>
              <button
                type="button"
                title="Node information"
                aria-label={`Information for ${node.name}`}
                disabled={busy}
                onClick={() => {
                  setInformationId(node.id)
                  setEditingInformation(!node.information)
                  dismiss()
                }}
              >
                <NodeIcon kind="information" />
              </button>
              <button
                type="button"
                title="Delete node"
                aria-label={`Delete ${node.name}`}
                disabled={busy}
                onClick={() => {
                  change(deleteNode(graphRef.current, node.id))
                  setActive(null)
                  activeId.current = null
                  if (selected === node.id) {
                    setSelected(null)
                    onSelect.current?.(null)
                  }
                }}
              >
                <NodeIcon kind="delete" />
              </button>
            </div>
          )}
        </div>
      )}
      {informationNode && (
        <SkillNodeContent
          key={informationNode.id}
          scope="web"
          node={{
            id: informationNode.id,
            label: informationNode.name,
            information: informationNode.information,
            children: []
          }}
          editing={editingInformation}
          onEdit={() => setEditingInformation(true)}
          onSave={saveInformation}
          onCancel={() => {
            setEditingInformation(false)
            if (!informationNode.information) setInformationId(null)
          }}
          onClose={() => setInformationId(null)}
        />
      )}
      {selectedNode && (
        <>
          <button
            className="knowledge-web__navigate knowledge-web__navigate--left"
            type="button"
            aria-label="Previous connected node"
            title="Previous connected node (Left arrow)"
            disabled={busy}
            onClick={() => renderer.current?.navigate(-1)}
          >
            &#8592;
          </button>
          <button
            className="knowledge-web__navigate knowledge-web__navigate--right"
            type="button"
            aria-label="Next connected node"
            title="Next connected node (Right arrow)"
            disabled={busy}
            onClick={() => renderer.current?.navigate(1)}
          >
            &#8594;
          </button>
        </>
      )}
      {!graph.nodes.length && (
        <button
          className="knowledge-web__empty"
          type="button"
          onClick={() => {
            change({ nodes: [{ ...sampleData.nodes[0], id: crypto.randomUUID() }], links: [] })
          }}
        >
          Create starting node
        </button>
      )}
      <div className="knowledge-web__selection" role="status" aria-live="polite">
        {error || selectedNode?.name}
      </div>
    </section>
  )
}
