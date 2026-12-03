import { useMemo, useState, type JSX } from 'react'
import SkillTreeMenu from '../components/SkillTreeMenu/SkillTreeMenu'
import AllTreeItems from '../components/SkillTreeMenu/AllTreeItems'
import Tabs from '../components/ui/Tabs'
import type { SkillTreeNode } from '../components/SkillTreeMenu/skillTreeGraph'
import { treeOfWisdom } from '../data/treeOfWisdom'

export default function TreeOfWisdomPage({
  roots,
  onSave
}: {
  roots: readonly SkillTreeNode[]
  onSave: (roots: readonly SkillTreeNode[]) => Promise<void>
}): JSX.Element {
  const [tab, setTab] = useState('tree')
  const definition = useMemo(() => ({ ...treeOfWisdom, roots }), [roots])
  const saveRoots = onSave
  return (
    <div className="tree-of-wisdom-page">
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
