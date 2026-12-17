import { useCallback, useLayoutEffect, useMemo, useRef, useState, type JSX } from 'react'
import { defaultTheme as expertreeTheme, type ThemeInput } from '@expertrees/core'
import { NODE_RADIUS } from './nodeCutouts'
import Button from '../ui/Button'
import Modal from '../ui/Modal'
import SkillNodeContent from './SkillNodeContent'
import TreeSearchField from './TreeSearchField'
import SkillTreeNodeForm, { type NodeFields, type TreeDraft } from './SkillTreeNodeForm'
import {
  createSkillGraph,
  getNodeKind,
  indexSkillNodes,
  MAX_CHILDREN,
  skillNodeId,
  updateSkillLevel,
  type SkillTreeDefinition,
  type SkillNodeInformation,
  type SkillTreeNode
} from './skillTreeGraph'
import { useSkillTreeEngine } from './useSkillTreeEngine'
import './SkillTreeMenu.css'

const defaultTheme: ThemeInput = {
  background: '#272727',
  node: { color: '#969696', glowColor: '#969696', labelColor: '#dddddd' },
  edge: { color: '#ffffff', width: 2, opacity: 1 },
  selectedColor: '#b0b0b0'
}

interface SkillTreeMenuProps {
  definition: SkillTreeDefinition
  theme?: ThemeInput
  onChange?: (roots: readonly SkillTreeNode[]) => Promise<void>
}

function InformationIcon({ edit = false }: { edit?: boolean }): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      {edit ? (
        <path d="M10 21H4V3h8l4 4v3 M12 3v5h4 M12 21l1-4 6-6 3 3-6 6z M17 13l3 3" />
      ) : (
        <path d="M6 3h8l4 4v14H6z M14 3v5h4 M9 12h6 M9 16h6" />
      )}
    </svg>
  )
}

export default function SkillTreeMenu({
  definition,
  theme = defaultTheme,
  onChange
}: SkillTreeMenuProps): JSX.Element {
  const [draft, setDraft] = useState<TreeDraft | null>(null)
  const [informationId, setInformationId] = useState<string | null>(null)
  const [editingContent, setEditingContent] = useState(false)
  const [editingNode, setEditingNode] = useState<SkillTreeNode>()
  const [search, setSearch] = useState('')
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const nodesById = useMemo(() => indexSkillNodes(definition.roots), [definition.roots])
  const deleteNode = deleteId ? nodesById.get(deleteId) : undefined
  const query = search.trim().toLowerCase()
  const match = query
    ? ([...nodesById.entries()].find(([, node]) => node.label.toLowerCase() === query) ??
      [...nodesById.entries()].find(([, node]) => node.label.toLowerCase().includes(query)))
    : undefined
  const matchId = match?.[0]
  const openInformation = useCallback(
    (id: string, toggle = false): boolean => {
      if (!nodesById.has(id)) return false
      setInformationId((current) => (toggle && current === id ? null : id))
      return true
    },
    [nodesById]
  )
  const informationNode =
    editingContent && editingNode
      ? editingNode
      : informationId
        ? nodesById.get(informationId)
        : undefined
  const branchColor = theme.edge?.color ?? expertreeTheme.edge.color
  const graph = useMemo(() => createSkillGraph(definition, branchColor), [definition, branchColor])
  // The tree renderer draws solid connections. Hide the automatic dotted parent lines.
  const canvasTheme = useMemo(
    () => ({ ...theme, edge: { ...theme.edge, color: 'transparent' } }),
    [theme]
  )
  const {
    canvasRef,
    navigationStack,
    hoveredNode,
    clearHover,
    keepHover,
    getNodePosition,
    enterContext,
    jumpToNavDepth,
    restoreContext,
    clearSelection
  } = useSkillTreeEngine(graph, canvasTheme, openInformation, matchId)
  const activeIndex = navigationStack.length - 1
  const { nodeId: activeId, label: activeLabel } = navigationStack[activeIndex]
  const availableNodes = graph.nodes.filter(
    (node) => (node.parentId ?? null) === activeId && nodesById.has(node.id)
  )
  const stage = useRef<HTMLDivElement>(null)
  const hoveredItem = hoveredNode ? nodesById.get(hoveredNode.id) : undefined
  const hoverId = hoveredItem ? hoveredNode?.id : hoveredNode?.parentId
  const canAddBranch = !!(
    onChange &&
    hoverId &&
    (nodesById.get(hoverId)?.children?.length ?? 0) < MAX_CHILDREN
  )
  const canAddInformation = !!(onChange && hoveredItem && !hoveredItem.information)
  const hoverTarget =
    !draft && !editingContent && (canAddBranch || canAddInformation || (onChange && hoverId))
      ? hoveredNode
      : null
  const ancestors: SkillTreeNode[] = []
  let ancestorId = matchId
  while (ancestorId) {
    const node = nodesById.get(ancestorId)
    if (node) ancestors.unshift(node)
    ancestorId = graph.nodes.find((node) => node.id === ancestorId)?.parentId
  }

  useLayoutEffect(() => {
    const container = stage.current
    if (!container) return
    const overlays = Array.from(container.querySelectorAll<HTMLElement>('[data-overlay-node]')).map(
      (element) => {
        const node = graph.nodes.find(({ id }) => id === element.dataset.overlayNode)!
        return {
          element,
          id: node.id,
          radius: NODE_RADIUS,
          badge: element.classList.contains('skill-tree-menu__info')
        }
      }
    )
    if (!overlays.length) return
    let frame = 0
    const positionOverlays = (): void => {
      const width = container.clientWidth
      const height = container.clientHeight
      for (const { element, id, radius, badge } of overlays) {
        const position = getNodePosition(id)
        if (
          !position ||
          position.x < 0 ||
          position.x > width ||
          position.y < 0 ||
          position.y > height
        ) {
          element.style.visibility = 'hidden'
          continue
        }
        const scaledRadius = radius * position.zoom
        const halfWidth = element.offsetWidth / 2
        const badgeScale = activeId ? 1 : Math.min(1, position.zoom)
        if (badge) element.style.transform = `translate(-50%, -50%) scale(${badgeScale})`
        const x = position.x + (badge ? Math.max(36 * badgeScale, scaledRadius * 0.72) : 0)
        const y =
          position.y - (badge ? Math.max(20 * badgeScale, scaledRadius * 0.72) : scaledRadius - 3)
        element.style.left = `${Math.max(halfWidth, Math.min(width - halfWidth, x))}px`
        element.style.top = `${Math.max(badge ? 43 : 58, y)}px`
        element.style.visibility = 'visible'
      }
      frame = requestAnimationFrame(positionOverlays)
    }
    positionOverlays()
    return () => cancelAnimationFrame(frame)
  }, [activeId, draft, getNodePosition, graph, hoverTarget, canAddBranch, canAddInformation])

  async function saveDraft(rows: NodeFields[], auto = false): Promise<void> {
    if (!draft || !onChange) return
    const fields = new Map(rows.map((node) => [node.id, node]))
    const added = draft.kind === 'add' ? { id: rows[0].id, label: rows[0].label } : undefined
    const roots = updateSkillLevel(definition.roots, draft.parentId, (nodes) => {
      if (added)
        return nodes.some((n) => n.id === added.id)
          ? nodes.map((n) => (n.id === added.id ? { ...n, label: added.label } : n))
          : [...nodes, added]
      return nodes.flatMap((node) => {
        // Keep siblings created on another machine after the editor opened.
        if (draft.kind === 'edit' && !draft.nodes.some((n) => n.id === skillNodeId(node.id)))
          return [node]
        const field = fields.get(skillNodeId(node.id))
        return field ? [{ ...node, label: field.label }] : []
      })
    })
    if (informationId && !indexSkillNodes(roots).has(informationId)) setInformationId(null)
    // Set the navigation target before publishing the new graph. A shared save
    // may await the server while React renders the locally pending graph.
    if (!auto) restoreContext(draft.parentId)
    await onChange(roots)
    if (auto) return
    setDraft(null)
  }

  async function saveInformation(
    information: SkillNodeInformation | undefined,
    auto = false
  ): Promise<void> {
    if (!onChange || !informationId) return
    const parentId = graph.nodes.find((node) => node.id === informationId)?.parentId ?? null
    await onChange(
      updateSkillLevel(definition.roots, parentId, (nodes) =>
        nodes.map((node) =>
          skillNodeId(node.id) === informationId ? { ...node, information } : node
        )
      )
    )
    if (!auto) setEditingContent(false)
  }

  return (
    <section className="skill-tree-menu" aria-label={definition.label}>
      <div className="skill-tree-menu__topbar">
        <nav className="skill-tree-menu__path" aria-label="Skill tree path">
          {navigationStack.map(({ nodeId, label }, index) =>
            index === activeIndex ? (
              <span key={nodeId ?? 'root'} aria-current="location">
                {label}
              </span>
            ) : (
              <Button
                key={nodeId ?? 'root'}
                variant="secondary"
                disabled={!!draft}
                onClick={() => jumpToNavDepth(index + 1)}
              >
                {label}
              </Button>
            )
          )}
        </nav>
        <TreeSearchField
          className="skill-tree-menu__search"
          label="Search nodes"
          placeholder="Search by node name..."
          value={search}
          disabled={!!draft || editingContent}
          onChange={(value) => {
            setSearch(value)
            setInformationId(null)
          }}
          match={match?.[1]}
          ancestors={ancestors}
        />
      </div>
      <div className="skill-tree-menu__layout">
        <div className="skill-tree-menu__diagram" inert={editingContent}>
          <div ref={stage} className="skill-tree-menu__stage" onPointerLeave={clearHover}>
            <canvas
              ref={canvasRef}
              className="skill-tree-menu__canvas"
              inert={!!draft}
              aria-label="Skill tree diagram. Open Current nodes below to navigate by keyboard."
              role="img"
            />
            {hoverTarget && (
              <div
                data-overlay-node={hoverTarget.id}
                className="skill-tree-menu__add"
                onPointerEnter={keepHover}
                onPointerLeave={clearHover}
              >
                {canAddBranch && (
                  <Button
                    data-tooltip="add new"
                    aria-label={`Add branch to ${hoverTarget.label}`}
                    onClick={() =>
                      setDraft({
                        kind: 'add',
                        parentId: hoverId || null,
                        parentLabel: hoverTarget.label
                      })
                    }
                  >
                    +
                  </Button>
                )}
                {canAddInformation && hoverId && (
                  <Button
                    data-tooltip="add info"
                    aria-label={`Add info to ${hoverTarget.label}`}
                    onClick={() => openInformation(hoverId)}
                  >
                    <InformationIcon edit />
                  </Button>
                )}
                {onChange && hoverId && (
                  <Button
                    variant="danger"
                    data-tooltip="delete node"
                    aria-label={`Delete ${hoverTarget.label}`}
                    onClick={() => {
                      setDeleteError('')
                      setDeleteId(hoverId)
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    >
                      <path d="M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7" />
                    </svg>
                  </Button>
                )}
              </div>
            )}
            {availableNodes.map(({ id, label }) =>
              nodesById.get(id)?.information ? (
                <Button
                  key={id}
                  className="skill-tree-menu__info"
                  variant="secondary"
                  data-overlay-node={id}
                  data-tooltip="view info"
                  aria-label={`View info for ${label}`}
                  disabled={!!draft}
                  onClick={() => openInformation(id, true)}
                >
                  <InformationIcon />
                </Button>
              ) : null
            )}
          </div>
          {draft ? (
            <Modal
              open
              title={draft.kind === 'add' ? 'New node' : 'Edit nodes'}
              initialFocus="input"
              onClose={() => setDraft(null)}
            >
              <SkillTreeNodeForm
                draft={draft}
                onSave={saveDraft}
                onDiscard={() => setDraft(null)}
              />
            </Modal>
          ) : (
            <div className="skill-tree-menu__footer">
              <details className="skill-tree-menu__current-nodes">
                <summary>Current nodes</summary>
                <div className="skill-tree-menu__nodes" role="group" aria-label="Available nodes">
                  {availableNodes.length > 0 ? (
                    availableNodes.map(({ id, label }) => {
                      const item = nodesById.get(id)!
                      const kind = getNodeKind(item)
                      return (
                        <Button
                          key={id}
                          data-tree-node
                          variant="secondary"
                          onClick={() =>
                            kind === 'information' ? openInformation(id) : enterContext(id)
                          }
                        >
                          {label}
                        </Button>
                      )
                    })
                  ) : (
                    <p>{activeId ? 'No further branches.' : 'No starting nodes.'}</p>
                  )}
                </div>
              </details>
              {onChange && (
                <div className="skill-tree-menu__actions">
                  <Button
                    variant="secondary"
                    disabled={!!activeId && availableNodes.length >= MAX_CHILDREN}
                    onClick={() =>
                      setDraft({ kind: 'add', parentId: activeId, parentLabel: activeLabel })
                    }
                  >
                    {activeId ? 'Add branch' : 'Add starting node'}
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={!availableNodes.length}
                    onClick={() =>
                      setDraft({
                        kind: 'edit',
                        parentId: activeId,
                        nodes: availableNodes
                      })
                    }
                  >
                    Edit
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
        {deleteNode && (
          <Modal
            open
            title={`Delete ${deleteNode.label}?`}
            onClose={() => {
              if (!deleting) setDeleteId(null)
            }}
          >
            <p>This deletes this node, its information and all its branches.</p>
            {deleteError && <p role="alert">{deleteError}</p>}
            <div className="ui-inline-actions">
              <Button
                variant="danger"
                disabled={deleting}
                onClick={async () => {
                  if (!onChange || !deleteId) return
                  setDeleting(true)
                  try {
                    const parentId =
                      graph.nodes.find((node) => node.id === deleteId)?.parentId ?? null
                    const roots = updateSkillLevel(definition.roots, parentId, (nodes) =>
                      nodes.filter((node) => skillNodeId(node.id) !== deleteId)
                    )
                    await onChange(roots)
                    restoreContext(parentId)
                    if (informationId && !indexSkillNodes(roots).has(informationId))
                      setInformationId(null)
                    setDeleteId(null)
                  } catch (error) {
                    setDeleteError((error as Error).message)
                  } finally {
                    setDeleting(false)
                  }
                }}
              >
                {deleting ? 'Deleting…' : 'Delete node'}
              </Button>
              <Button variant="secondary" disabled={deleting} onClick={() => setDeleteId(null)}>
                Cancel
              </Button>
            </div>
          </Modal>
        )}
        {informationNode && (
          <SkillNodeContent
            key={informationId}
            node={informationNode}
            editing={editingContent}
            onEdit={
              onChange && !draft
                ? () => {
                    setEditingNode(informationNode)
                    setEditingContent(true)
                  }
                : undefined
            }
            onSave={saveInformation}
            onCancel={() => setEditingContent(false)}
            onClose={() => {
              clearSelection()
              setInformationId(null)
              setEditingContent(false)
            }}
          />
        )}
      </div>
    </section>
  )
}
