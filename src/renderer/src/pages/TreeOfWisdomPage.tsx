import { useMemo, useState, type JSX } from 'react'
import SkillTreeMenu from '../components/SkillTreeMenu/SkillTreeMenu'
import AllTreeItems from '../components/SkillTreeMenu/AllTreeItems'
import Tabs from '../components/ui/Tabs'
import type {
  SkillNodeInformation,
  SkillTreeNode
} from '../components/SkillTreeMenu/skillTreeGraph'
import { isWebsite } from '../utils/resources'
import { isImageFilename } from '../../../shared/imageFiles'
import { treeOfWisdom } from '../data/treeOfWisdom'

const storageKey = 'tree-of-wisdom:nodes'

function isImageList(value: unknown): boolean {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.length <= 10 &&
      value.every((entry) => typeof entry === 'string' && isImageFilename(entry)))
  )
}

function isInformation(value: unknown): value is SkillNodeInformation {
  if (!value || typeof value !== 'object' || !('format' in value)) return false
  if (value.format === 'timeline') {
    return (
      'steps' in value &&
      Array.isArray(value.steps) &&
      value.steps.length > 0 &&
      value.steps.every((step: unknown) => {
        if (typeof step === 'string') return true
        if (!step || typeof step !== 'object' || !('body' in step)) return false
        const item = step as {
          body: unknown
          links?: unknown
          imageFiles?: unknown
          videoFiles?: unknown
        }
        return (
          typeof item.body === 'string' &&
          isImageList(item.imageFiles) &&
          (item.links === undefined ||
            (Array.isArray(item.links) &&
              item.links.length <= 10 &&
              item.links.every((link) => typeof link === 'string' && isWebsite(link)))) &&
          (item.videoFiles === undefined ||
            (Array.isArray(item.videoFiles) &&
              item.videoFiles.length <= 10 &&
              item.videoFiles.every((file) => typeof file === 'string')))
        )
      })
    )
  }
  if (
    value.format !== 'tutorial' ||
    !('tutorial' in value) ||
    !value.tutorial ||
    typeof value.tutorial !== 'object'
  )
    return false
  const item = value.tutorial as Partial<
    Extract<SkillNodeInformation, { format: 'tutorial' }>['tutorial']
  >
  const isString = (entry: unknown): entry is string => typeof entry === 'string'
  return (
    isString(item.id) &&
    isString(item.title) &&
    isString(item.category) &&
    isString(item.summary) &&
    Number.isFinite(item.estimatedMinutes) &&
    (item.videoFile === undefined || isString(item.videoFile)) &&
    isImageList(item.imageFiles) &&
    Array.isArray(item.steps) &&
    item.steps.every(
      (step) =>
        step &&
        isString(step.title) &&
        isString(step.body) &&
        isImageList(step.imageFiles) &&
        (step.links === undefined ||
          (Array.isArray(step.links) &&
            step.links.every((link) => isString(link) && isWebsite(link)))) &&
        (step.videoFiles === undefined ||
          (Array.isArray(step.videoFiles) && step.videoFiles.every(isString)))
    )
  )
}

function isNodeList(value: unknown): value is SkillTreeNode[] {
  return (
    Array.isArray(value) &&
    value.every((node: unknown) => {
      if (!node || typeof node !== 'object') return false
      const { id, label, children, information } = node as Partial<SkillTreeNode>
      return (
        typeof id === 'string' &&
        typeof label === 'string' &&
        (information === undefined || isInformation(information)) &&
        (children === undefined || isNodeList(children))
      )
    })
  )
}

export default function TreeOfWisdomPage(): JSX.Element {
  const [tab, setTab] = useState('tree')
  const [roots, setRoots] = useState(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      if (isNodeList(stored)) return stored
    } catch {
      // Fall back to the starting tree if local data is unavailable.
    }
    return treeOfWisdom.roots
  })
  const [storageError, setStorageError] = useState(false)
  const definition = useMemo(() => ({ ...treeOfWisdom, roots }), [roots])

  function saveRoots(nextRoots: readonly SkillTreeNode[]): void {
    setRoots(nextRoots)
    try {
      localStorage.setItem(storageKey, JSON.stringify(nextRoots))
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }

  return (
    <div className="tree-of-wisdom-page">
      {storageError && <p role="alert">Tree changes could not be saved on this device.</p>}
      <Tabs
        label="Tree of Wisdom views"
        value={tab}
        onChange={setTab}
        items={[
          {
            id: 'tree',
            label: 'Tree',
            content: <SkillTreeMenu definition={definition} onChange={saveRoots} />
          },
          {
            id: 'all',
            label: 'All Tree Items',
            content: <AllTreeItems roots={roots} onChange={saveRoots} />
          }
        ]}
      />
    </div>
  )
}
