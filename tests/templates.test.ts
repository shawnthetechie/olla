import { describe, expect, it } from 'vitest'
import { isLink, resolveBoard } from '../src/geometry'
import { templates } from '../src/templates'
import { parseWorkspace } from '../src/validation'

describe('template gallery', () => {
  it('produces valid pages that survive a workspace backup and import together', () => {
    const pages = templates.map((template) => template.create())
    expect(new Set(pages.map((page) => page.title)).size).toBe(templates.length)
    const workspace = { schema: 1, name: 'New project', folders: [], pages }
    expect(parseWorkspace(JSON.parse(JSON.stringify(workspace)))).toEqual(workspace)
  })

  for (const template of templates) {
    it(`${template.title} starts with distinct editable content and live previews`, () => {
      const page = template.create()
      const copy = template.create()
      expect(page.id).not.toBe(copy.id)
      expect(page.icon).toBe(template.mode === 'sketch' ? 'sketch' : 'flow')
      expect(page.notes).toContain('data-type="taskList"')
      for (const mode of ['sketch', 'diagram'] as const) {
        expect(page.notes).toContain(`<div data-olla-board="${mode}"></div>`)
        expect(page[mode]).toEqual(copy[mode])
        expect(page[mode][0]).not.toBe(copy[mode][0])
      }
      expect(page.sketch.some((item) => item.kind === 'pen')).toBe(true)
      const links = resolveBoard(page.diagram).filter(isLink)
      expect(links.length).toBeGreaterThan(0)
      for (const item of links) {
        expect(item.start).toBeDefined()
        expect(item.end).toBeDefined()
        expect(Math.hypot(item.w, item.h)).toBeGreaterThan(0)
      }
    })
  }
})
