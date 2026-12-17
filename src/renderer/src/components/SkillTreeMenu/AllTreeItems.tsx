import Modal from '../ui/Modal'
import { useLayoutEffect, useRef, useState, type JSX } from 'react'
import Button from '../ui/Button'
import SelectField from '../ui/SelectField'
import NodePicker from './NodePicker'
import SkillNodeContent from './SkillNodeContent'
import TreeSearchField from './TreeSearchField'
import SkillTreeNodeForm, { type NodeFields } from './SkillTreeNodeForm'
import {
  indexSkillNodes,
  MAX_CHILDREN,
  skillNodeId,
  updateSkillLevel,
  type SkillTreeNode,
  type SkillNodeInformation
} from './skillTreeGraph'

interface Props {
  roots: readonly SkillTreeNode[]
  onChange: (roots: readonly SkillTreeNode[]) => Promise<void>
}

interface Entry {
  node: SkillTreeNode
  parentId: string | null
  path: string[]
  ancestorIds: string[]
}

export default function AllTreeItems({ roots, onChange }: Props): JSX.Element {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [sort, setSort] = useState('tree')
  const [expanded, setExpanded] = useState(new Map<string, boolean>())
  const categoriesRef = useRef<HTMLDivElement>(null)
  const filtersRef = useRef<HTMLDivElement>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [editingEntry, setEditingEntry] = useState<Entry>()
  const [draft, setDraft] = useState<{
    parentId: string | null
    parentLabel: string
    node?: SkillTreeNode
  } | null>(null)
  const entries: Entry[] = []
  function visit(
    nodes: readonly SkillTreeNode[],
    parentId: string | null,
    path: string[],
    ancestorIds: string[]
  ): void {
    for (const node of nodes) {
      entries.push({ node, parentId, path, ancestorIds })
      visit(
        node.children ?? [],
        skillNodeId(node.id),
        [...path, node.label],
        [...ancestorIds, node.id]
      )
    }
  }
  visit(roots, null, [], [])
  const activeCategory = entries.some(({ node }) => node.id === category) ? category : 'all'
  const activeEntry = entries.find(({ node }) => node.id === activeCategory)
  const displayedRoots = activeEntry ? [activeEntry.node] : roots
  const query = search.trim().toLowerCase()
  const matching = new Set(
    entries
      .filter(({ node, path, ancestorIds }) => {
        const tutorial =
          node.information?.format === 'tutorial' ? node.information.tutorial : undefined
        const text = [
          node.label,
          ...path,
          tutorial?.title ?? '',
          tutorial?.summary ?? '',
          tutorial?.category ?? ''
        ]
          .join(' ')
          .toLowerCase()
        return (
          (activeCategory === 'all' ||
            node.id === activeCategory ||
            ancestorIds.includes(activeCategory)) &&
          text.includes(query)
        )
      })
      .map(({ node }) => node.id)
  )
  const visible = new Set<string>()
  for (const entry of entries) {
    if (matching.has(entry.node.id)) {
      visible.add(entry.node.id)
      entry.ancestorIds.forEach((id) => visible.add(id))
    }
  }
  const selected =
    editing && editingEntry
      ? editingEntry
      : entries.find(({ node }) => skillNodeId(node.id) === selectedId)
  const candidates = query ? entries.filter(({ node }) => matching.has(node.id)) : []
  const searchMatch =
    candidates.find(({ node }) => node.label.toLowerCase() === query) ??
    candidates.find(({ node }) => node.label.toLowerCase().includes(query)) ??
    candidates[0]
  const searchMatchId = searchMatch?.node.id
  const searchAncestors = new Set(searchMatch?.ancestorIds ?? [])
  const previewAncestors = searchMatch
    ? [...searchMatch.ancestorIds, searchMatch.node.id].map(
        (id) => entries.find(({ node }) => node.id === id)!.node
      )
    : []

  useLayoutEffect(() => {
    const filters = filtersRef.current
    const page = filters?.closest<HTMLElement>('.tree-items')
    const panel = page?.closest<HTMLElement>('.ui-tabs-panel')
    if (!filters || !page || !panel) return
    const measure = (): void => {
      page.style.setProperty('--tree-items-header-height', `${filters.offsetHeight}px`)
      page.style.setProperty('--tree-items-panel-height', `${panel.clientHeight}px`)
      panel.style.scrollPaddingTop = `${filters.offsetHeight}px`
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(filters)
    observer.observe(panel)
    return () => {
      observer.disconnect()
      panel.style.scrollPaddingTop = ''
    }
  }, [])

  useLayoutEffect(() => {
    const targetId = draft?.node?.id ?? (draft ? draft.parentId : selectedId)
    if (!targetId) return
    const frame = requestAnimationFrame(() => {
      const targets = Array.from(
        categoriesRef.current?.querySelectorAll<HTMLElement>('[data-tree-item]') ?? []
      ).filter((element) =>
        draft?.node
          ? element.dataset.treeItem === draft.node.id
          : skillNodeId(element.dataset.treeItem ?? '') === targetId
      )
      const target = targets.find((element) => element.matches('.tutorial-option')) ?? targets[0]
      target?.scrollIntoView({ block: 'center', inline: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [selectedId, draft, editing])

  useLayoutEffect(() => {
    if (!searchMatchId && activeCategory === 'all') return
    const frame = requestAnimationFrame(() => {
      const panel = categoriesRef.current?.closest<HTMLElement>('.ui-tabs-panel')
      if (panel) panel.style.scrollPaddingTop = `${filtersRef.current?.offsetHeight ?? 0}px`
      const target = Array.from(
        categoriesRef.current?.querySelectorAll<HTMLElement>('[data-tree-item]') ?? []
      ).find((element) => element.dataset.treeItem === (searchMatchId ?? activeCategory))
      target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [query, searchMatchId, activeCategory])

  function ordered(nodes: readonly SkillTreeNode[]): SkillTreeNode[] {
    const result = [...nodes]
    if (sort !== 'tree')
      result.sort((a, b) =>
        sort === 'az' ? a.label.localeCompare(b.label) : b.label.localeCompare(a.label)
      )
    return result
  }

  function itemButton(node: SkillTreeNode): JSX.Element {
    return (
      <button
        type="button"
        className={`tutorial-option${selectedId === skillNodeId(node.id) ? ' selected' : ''}`}
        aria-pressed={selectedId === skillNodeId(node.id)}
        data-tree-item={node.id}
        data-search-match={searchMatchId === node.id || undefined}
        onClick={() => {
          setDraft(null)
          setSelectedId(skillNodeId(node.id))
          setEditing(false)
        }}
      >
        <strong>{node.label}</strong>
        {node.information?.format === 'tutorial' && (
          <span className="resource-muted">{node.information.tutorial.summary}</span>
        )}
        {node.information && (
          <span className="resource-muted">
            {node.information.format === 'tutorial'
              ? `${node.information.tutorial.steps.length} steps`
              : (node.information.format === 'information' && node.information.title) ||
                'Information'}
          </span>
        )}
      </button>
    )
  }

  function nodeActions(node: SkillTreeNode, parentId: string | null): JSX.Element {
    return (
      <div className="ui-inline-actions">
        <Button
          variant="secondary"
          disabled={(node.children?.length ?? 0) >= MAX_CHILDREN}
          onClick={() => setDraft({ parentId: skillNodeId(node.id), parentLabel: node.label })}
        >
          Add Node
        </Button>
        <Button
          variant="secondary"
          onClick={() => setDraft({ parentId, parentLabel: node.label, node })}
        >
          Edit Node
        </Button>
        {!node.information && (
          <Button
            variant="secondary"
            onClick={() => {
              setDraft(null)
              setSelectedId(skillNodeId(node.id))
              setEditingEntry(entries.find((e) => e.node.id === node.id))
              setEditing(true)
            }}
          >
            Add content
          </Button>
        )}
      </div>
    )
  }

  function renderNode(node: SkillTreeNode, parentId: string | null): JSX.Element | null {
    if (!visible.has(node.id)) return null
    if (node.information && !node.children?.length)
      return (
        <div key={node.id} className="tree-items__leaf">
          {itemButton(node)}
          {nodeActions(node, parentId)}
        </div>
      )
    return (
      <details
        key={node.id}
        className="tree-items__category"
        open={searchAncestors.has(node.id) || (expanded.get(node.id) ?? false)}
      >
        <summary
          data-tree-item={node.id}
          data-search-match={searchMatchId === node.id || undefined}
          onClick={(event) => {
            event.preventDefault()
            setExpanded((current) => {
              const next = new Map(current)
              next.set(node.id, !(current.get(node.id) ?? false))
              return next
            })
          }}
        >
          {node.label}
        </summary>
        <div className="tree-items__category-body">
          {nodeActions(node, parentId)}
          {node.information && itemButton(node)}
          <div className="tree-items__children">
            {ordered(node.children ?? []).map((child) => renderNode(child, skillNodeId(node.id)))}
          </div>
        </div>
      </details>
    )
  }

  async function saveDraft(rows: NodeFields[], auto = false): Promise<void> {
    if (!draft) return
    const added: SkillTreeNode = { id: rows[0]?.id ?? '', label: rows[0]?.label ?? '' }
    const next = updateSkillLevel(roots, draft.parentId, (nodes) =>
      draft.node
        ? nodes.flatMap((node) =>
            node.id !== draft.node!.id
              ? [node]
              : rows.length
                ? [{ ...node, label: rows[0].label }]
                : []
          )
        : nodes.some((n) => n.id === added.id)
          ? nodes.map((n) => (n.id === added.id ? { ...n, label: added.label } : n))
          : [...nodes, added]
    )
    await onChange(next)
    if (auto) return
    if (!draft.node) {
      const parent = entries.find(({ node }) => skillNodeId(node.id) === draft.parentId)
      setExpanded((current) => {
        const next = new Map(current)
        for (const id of [...(parent?.ancestorIds ?? []), ...(parent ? [parent.node.id] : [])])
          next.set(id, true)
        return next
      })
      setSearch('')
      if (!draft.parentId) setCategory('all')
      setSelectedId(skillNodeId(added.id))
      setEditing(false)
    }
    if (selectedId && !indexSkillNodes(next).has(selectedId)) {
      setSelectedId(null)
      setEditing(false)
    }
    setDraft(null)
    setEditing(false)
  }

  async function saveInformation(
    information: SkillNodeInformation | undefined,
    auto = false
  ): Promise<void> {
    if (!selected) return
    await onChange(
      updateSkillLevel(roots, selected.parentId, (nodes) =>
        nodes.map((node) => (node.id === selected.node.id ? { ...node, information } : node))
      )
    )
    if (!auto) setEditing(false)
  }

  return (
    <div className={`tree-items${draft ? ' tree-items--split' : ''}`}>
      <h1>Tree of Wisdom</h1>
      <div ref={filtersRef} className="tree-items__sticky-filters resource-filters">
        <TreeSearchField
          className="tree-items__search"
          label="Search tree items"
          placeholder="Search by title or node..."
          value={search}
          disabled={editing || !!draft}
          onChange={setSearch}
          match={searchMatch?.node}
          ancestors={previewAncestors}
        />
        <NodePicker
          roots={roots}
          value={activeCategory === 'all' ? null : activeCategory}
          disabled={editing || !!draft}
          onChange={(node) => {
            setCategory(node?.id ?? 'all')
            setSelectedId(node?.information ? skillNodeId(node.id) : null)
            setEditing(false)
            setDraft(null)
          }}
        />
      </div>
      <div className="tree-items__toolbar">
        <SelectField
          label="Sort"
          value={sort}
          disabled={editing || !!draft}
          onChange={(event) => setSort(event.target.value)}
          options={[
            { value: 'tree', label: 'Tree order' },
            { value: 'az', label: 'Name A–Z' },
            { value: 'za', label: 'Name Z–A' }
          ]}
        />
        <Button
          disabled={editing || !!draft}
          onClick={() => setDraft({ parentId: null, parentLabel: 'Starting nodes' })}
        >
          Add Node
        </Button>
      </div>
      <div className={`tree-items__layout${draft ? ' tree-items__layout--selected' : ''}`}>
        <div ref={categoriesRef} className="tree-items__categories" inert={editing || !!draft}>
          {ordered(displayedRoots).map((node) => renderNode(node, activeEntry?.parentId ?? null))}
          {!matching.size && <p className="resource-muted">No tree items match your search.</p>}
        </div>
        {selected || draft ? (
          <div className={draft ? 'tree-items__detail' : 'tree-items__modal'}>
            {draft ? (
              <Modal
                open
                title={draft.node ? 'Edit node' : 'New node'}
                initialFocus="input"
                onClose={() => setDraft(null)}
              >
                <SkillTreeNodeForm
                  key={`${draft.node?.id ?? 'new'}-${draft.parentId}`}
                  draft={
                    draft.node
                      ? {
                          kind: 'edit',
                          parentId: draft.parentId,
                          nodes: [{ id: skillNodeId(draft.node.id), label: draft.node.label }]
                        }
                      : { kind: 'add', parentId: draft.parentId, parentLabel: draft.parentLabel }
                  }
                  onSave={saveDraft}
                  onDiscard={() => setDraft(null)}
                />
              </Modal>
            ) : selected ? (
              <SkillNodeContent
                key={selected.node.id}
                node={selected.node}
                editing={editing}
                onEdit={() => {
                  setEditingEntry(selected)
                  setEditing(true)
                }}
                onSave={saveInformation}
                onCancel={() => setEditing(false)}
                onClose={() => {
                  setSelectedId(null)
                  setEditing(false)
                }}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
