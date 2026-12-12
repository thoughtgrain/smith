import { describe, expect, test } from 'bun:test'
import { formatSkillIndex } from '../skill-index.ts'
import type { LoadedSkill } from '../types.ts'

const skill = (slug: string, source: LoadedSkill['source'], folder: string, description = `Does ${slug}.`): LoadedSkill => ({
  slug, source, path: `${folder}/${slug}`, content: '', metadata: { name: slug, description },
})

describe('the skill list the agent sees', () => {
  test('nothing without skills', () => {
    expect(formatSkillIndex([])).toBeNull()
  })

  test('grouped by folder, highest level first, one line each', () => {
    const text = formatSkillIndex([
      skill('design-polish', 'bundled', '/app/resources/skills'),
      skill('a11y-focus', 'bundled', '/app/resources/skills', 'Check focus\n  visibility.'),
      skill('deploy', 'project', '/p/.agents/skills'),
    ])!
    expect(text).toBe([
      '<available_skills>',
      'Skills are short instructions for one kind of job. When a request clearly fits one, read its SKILL.md first, then follow it. Mention which skill you used. Don\'t use one that doesn\'t fit.',
      '',
      'this project (/p/.agents/skills/<slug>/SKILL.md):',
      '- deploy: Does deploy.',
      '',
      'built into Smith (/app/resources/skills/<slug>/SKILL.md):',
      '- a11y-focus: Check focus visibility.',
      '- design-polish: Does design-polish.',
      '</available_skills>',
    ].join('\n'))
  })

  test('long descriptions are cut, and a huge list is capped', () => {
    const many = Array.from({ length: 90 }, (_, i) => skill(`s${String(i).padStart(2, '0')}`, 'global', '/g', 'x'.repeat(300)))
    const text = formatSkillIndex(many)!
    expect(text).toContain(`${'x'.repeat(139)}…`)
    expect(text).toContain('(10 more not listed; the user can name them.)')
  })
})
