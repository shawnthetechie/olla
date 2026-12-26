import * as z from 'zod/mini'
import { isLink, isShape } from './geometry'
import type { Board, Workspace } from './model'

const id = z.string().check(
  z.regex(/\S/),
  z.refine((s) => !/[\uD800-\uDFFF]/u.test(s)),
)
const endpoint = z.strictObject({ id, side: z.enum(['left', 'right', 'top', 'bottom']) })

// Long freehand strokes dominate large boards. Check each pair without copying
// the entire point array or accumulating one error for every malformed pair.
const points = z.custom<[number, number][]>((value) => {
  if (!Array.isArray(value)) return false
  for (const pair of value) {
    if (!Array.isArray(pair) || pair.length !== 2 || !Number.isFinite(pair[0]) || !Number.isFinite(pair[1]))
      return false
  }
  return true
})

const item = z.strictObject({
  id,
  kind: z.enum(['rect', 'ellipse', 'diamond', 'pill', 'text', 'sticky', 'pen', 'arrow', 'line', 'database']),
  color: z.enum(['ink', 'blue', 'violet', 'green', 'orange', 'red', 'yellow', 'gray', 'pink', 'white']),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  text: z.optional(z.string()),
  size: z.optional(z.number().check(z.positive())),
  stroke: z.optional(z.number().check(z.nonnegative())),
  fill: z.optional(z.boolean()),
  dashed: z.optional(z.boolean()),
  angle: z.optional(z.number()),
  group: z.optional(id),
  icon: z.optional(
    z.enum([
      'sparkles',
      'mail',
      'user',
      'home',
      'check',
      'rocket',
      'layout',
      'users',
      'flag',
      'play',
      'lock',
      'globe',
      'login',
      'file',
      'wand',
      'send',
      'heart',
    ]),
  ),
  hand: z.optional(z.boolean()),
  align: z.optional(z.enum(['left', 'center'])),
  points: z.optional(points),
  start: z.optional(endpoint),
  end: z.optional(endpoint),
  route: z.optional(z.enum(['straight', 'elbow', 'curve'])),
  labelAt: z.optional(z.number()),
})

const page = z.strictObject({
  id,
  title: z.string(),
  icon: z.enum(['flow', 'note', 'sketch', 'map', 'rocket', 'book', 'idea', 'flag', 'layout', 'users']),
  folder: z.optional(id),
  favorite: z.optional(z.boolean()),
  trash: z.optional(z.number()),
  updated: z.number(),
  notes: z.string(),
  sketch: z.array(item),
  diagram: z.array(item),
})

const workspace = z.strictObject({
  schema: z.literal(1),
  name: z.string(),
  pages: z.array(page),
  folders: z.array(z.strictObject({ id, title: z.string() })),
})

function uniqueIds(entries: { id: string }[], kind: string) {
  const ids = new Set<string>()
  for (const entry of entries) {
    if (ids.has(entry.id)) throw new Error(`Two ${kind} share the same ID in this workspace.`)
    ids.add(entry.id)
  }
  return ids
}

function validateBoard(board: Board) {
  uniqueIds(board, 'items on one canvas')
  const shapes = new Set<string>()
  for (const b of board) {
    if (isShape(b)) shapes.add(b.id)
    if (!isLink(b) && (b.w < 0 || b.h < 0)) throw new Error('A canvas item has negative dimensions.')
    if (b.kind === 'pen' && !b.points?.length) throw new Error('A pen stroke is missing its points.')
  }
  for (const b of board) {
    if (!b.start && !b.end) continue
    if (!isLink(b) || (b.start && !shapes.has(b.start.id)) || (b.end && !shapes.has(b.end.id)))
      throw new Error('A connector has an invalid shape reference on its canvas.')
  }
}

export function parseWorkspace(input: unknown): Workspace {
  const result = workspace.safeParse(input)
  if (!result.success) {
    const path = result.error.issues[0].path
    if (path[0] === 'schema')
      throw new Error('Olla cannot open this workspace format. Choose a version 1 backup.')
    if (!path.length) throw new Error('This file is not a valid Olla workspace.')
    throw new Error(`The workspace contains invalid data at ${path.join('.')}.`)
  }

  const data = result.data
  const folders = uniqueIds(data.folders, 'folders')
  uniqueIds(data.pages, 'pages')
  for (const entry of data.pages) {
    if (entry.folder && !folders.has(entry.folder)) throw new Error('A page refers to a missing folder.')
    validateBoard(entry.diagram)
    validateBoard(entry.sketch)
  }
  return data
}
