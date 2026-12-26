// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { blank, starter } from '../src/examples'
import type { Item, Workspace } from '../src/model'
import { parseWorkspace } from '../src/validation'

const shape: Item = { id: 'target', color: 'ink', kind: 'rect', x: 3, y: -12, w: 12, h: 20 }
const link: Item = {
  id: 'edge',
  color: 'red',
  kind: 'line',
  x: 0,
  y: 10,
  w: -36,
  h: -40,
  end: { id: 'target', side: 'bottom' },
}

function fixture(): Workspace {
  return {
    schema: 1,
    name: 'Studio',
    folders: [{ id: 'project', title: 'Project' }],
    pages: [{ ...blank('My page', 'flow', 'project'), id: 'page', diagram: [{ ...link }, { ...shape }] }],
  }
}

describe('parseWorkspace', () => {
  it('loads all starter content, including hand-drawn wireframes and forward references', () => {
    const demo = starter()
    expect(parseWorkspace(demo)).toEqual(demo)
    const backup = JSON.parse(JSON.stringify(demo))
    expect(parseWorkspace(backup)).toStrictEqual(backup)
  })

  it('accepts untitled, long Unicode, trashed and blank pages without rewriting their notes', () => {
    const input = fixture()
    input.pages.push(blank(''), {
      ...blank('大きな計画 🎨'.repeat(1000)),
      trash: Date.now(),
      notes: '<p>π &amp; 🍝</p>',
    })
    expect(parseWorkspace(input)).toStrictEqual(input)
  })

  it('scopes IDs independently to folders, pages and each board', () => {
    const input = fixture()
    input.pages[0].id = 'project'
    input.pages[0].sketch = [{ ...shape, id: 'project' }, shape]
    input.pages.push({ ...blank(), diagram: [shape] })
    expect(parseWorkspace(input)).toEqual(input)
  })

  it('accepts single-point strokes, horizontal lines, zero-width borders and grouped objects', () => {
    const input = fixture()
    input.pages[0].sketch = [
      { ...shape, stroke: 0, group: 'a' },
      { ...shape, kind: 'pen', id: 'dot', w: 0, h: 0, points: [[0, 0]], group: 'a' },
      { ...link, h: 0, end: undefined },
    ]
    expect(parseWorkspace(input)).toEqual(input)
  })

  it.each([null, {}, 'not a workspace', { schema: 99 }, { schema: 1, name: 'a', pages: [{}], folders: [] }])(
    'rejects an invalid backup %#',
    (input) => {
      expect(() => parseWorkspace(input)).toThrow(Error)
    },
  )

  it('reports invalid timestamps and the page that contains them', () => {
    const input = fixture()
    input.pages[0].updated = Infinity
    expect(() => parseWorkspace(input)).toThrow(/pages.0.updated/)
  })

  it('checks the declared schema before accepting an otherwise valid backup', () => {
    expect(() => parseWorkspace({ ...fixture(), schema: 2 })).toThrow(/version 1/i)
  })

  it('rejects duplicate page, folder and local item IDs', () => {
    const input = fixture()
    for (const field of ['pages', 'folders'] as const) {
      expect(() => parseWorkspace({ ...input, [field]: [...input[field], ...input[field]] })).toThrow(
        /same ID/i,
      )
    }
    input.pages[0].diagram.push({ ...shape, kind: 'diamond' })
    expect(() => parseWorkspace(input)).toThrow(/same ID/i)
  })

  it('rejects missing folders, including on trashed pages', () => {
    const input = fixture()
    input.pages[0].trash = 1
    input.folders = []
    expect(() => parseWorkspace(input)).toThrow(/folder/i)
  })

  it('requires both ends of a bound connector to point to shapes on its own board', () => {
    const input = fixture()
    const page = input.pages[0]
    page.sketch = [shape]
    page.diagram = [link]
    expect(() => parseWorkspace(input)).toThrow(/connector/i)
    page.diagram = [link, { ...shape, kind: 'text' }]
    expect(() => parseWorkspace(input)).toThrow(/connector/i)
    page.diagram = [{ ...link, start: { id: 'edge', side: 'left' } }, shape]
    expect(() => parseWorkspace(input)).toThrow(/connector/i)
  })

  it.each([
    { id: '' },
    { kind: 'unknown' },
    { color: 'invisible' },
    { icon: 'toString' },
    { w: -1 },
    { x: Infinity },
    { h: NaN },
    { angle: -Infinity },
    { size: 0 },
    { stroke: -1 },
    { start: { id: 'edge', side: 'north' } },
    { kind: 'pen' },
    { kind: 'pen', points: [] },
    { kind: 'pen', points: [[1, 2, 3]] },
    { kind: 'pen', points: [[1, NaN]] },
    { kind: 'pen', points: [[2, 'x']] },
  ])('rejects malformed or nonfinite item data %#', (patch) => {
    const input = fixture()
    input.pages[0].sketch = [Object.assign({ ...shape }, patch)]
    expect(() => parseWorkspace(input)).toThrow(Error)
  })
})
