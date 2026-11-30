import type { SkillTreeDefinition } from '../components/SkillTreeMenu/skillTreeGraph'

export const treeOfWisdom: SkillTreeDefinition = {
  id: 'tree-of-wisdom',
  label: 'Starting nodes',
  roots: [
    {
      id: 'foundations',
      label: 'Foundations',
      children: [
        { id: 'workstation', label: 'Workstation' },
        {
          id: 'networking',
          label: 'Networking',
          children: [
            { id: 'wifi', label: 'Wi-Fi' },
            { id: 'dns', label: 'DNS', children: [{ id: 'lookup', label: 'Name lookup' }] }
          ]
        }
      ]
    },
    {
      id: 'workflows',
      label: 'Workflows',
      children: [
        { id: 'documentation', label: 'Documentation' },
        { id: 'automation', label: 'Automation', children: [{ id: 'scripts', label: 'Scripts' }] }
      ]
    }
  ]
}
