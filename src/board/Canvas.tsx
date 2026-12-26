import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, untrack } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import {
  Circle,
  AlignStartVertical,
  ListChecks,
  Diamond,
  Minus,
  ArrowUpRight,
  Hand,
  MousePointer2,
  Pencil,
  RectangleHorizontal,
  StickyNote,
  Type,
  Redo2,
  Undo2,
  Plus,
  Maximize,
  ChevronDown,
  Trash2,
  Copy,
  MoreHorizontal,
  Group,
  Ungroup,
  Eraser,
  Square,
  Shapes,
  Database,
  MoveUp,
  MoveDown,
  Map as MapIcon,
  Scan,
  Scaling,
  MoveRight,
  CornerDownRight,
  Spline,
  PaintBucket,
  ArrowRightLeft,
  ZoomIn,
} from 'lucide-solid'
import type { Board, Item, Kind, Point, Box, Color } from '../model'
import {
  anchor,
  bounds,
  center,
  clamp,
  copyItems,
  dist,
  duplicate,
  isLink,
  isShape,
  move,
  normalize,
  overlaps,
  pen,
  remove,
  resolveBoard,
  sides,
  snap,
  uid,
} from '../geometry'
import type { History } from './history'
import Art, { palette, textSize } from './Art'
import { arrange, units, prepareGuides, type Guide } from './alignment'
import ArrangeMenu from './ArrangeMenu'
import './canvas.css'

type Tool = Kind | 'select' | 'hand' | 'eraser'
type Camera = Point & { z: number }
type Drag = {
  kind: 'pan' | 'move' | 'box' | 'create' | 'scale' | 'erase' | 'start' | 'end'
  origin: Point
  at: Point
  before: Board
  target?: Item
  points?: Point[]
  align?: ReturnType<typeof prepareGuides>
  pickOnTap?: string
  moved?: boolean
  camera: Camera
  add?: string[]
}
const tools = [
  ['select', 'Select', MousePointer2, 'V'],
  ['hand', 'Pan', Hand, 'H'],
  ['rect', 'Rectangle', Square, 'R'],
  ['diamond', 'Diamond', Diamond, 'D'],
  ['ellipse', 'Ellipse', Circle, 'O'],
  ['arrow', 'Arrow', ArrowUpRight, 'A'],
  ['pen', 'Draw', Pencil, 'P'],
  ['text', 'Text', Type, 'T'],
  ['sticky', 'Sticky note', StickyNote, 'S'],
  ['eraser', 'Eraser', Eraser, 'E'],
] as const
const other = [
  ['line', 'Line', Minus, 'L'],
  ['pill', 'Terminator', RectangleHorizontal, 'B'],
  ['database', 'Database', Database, 'U'],
] as const
let copied: Board = []
const colors = Object.keys(palette) as Color[]
export default function Canvas(props: {
  incoming?: string[]
  onReceived: () => void
  onTransfer: (items: Board) => void
  state: History
  active: boolean
  sketch: boolean
  onHelp: () => void
  camera?: Camera
  onCamera: (c: Camera) => void
}) {
  const history = props.state,
    items = history.items
  let stroke!: SVGPolylineElement, surface!: SVGSVGElement, host!: HTMLDivElement, drag: Drag | undefined
  const [tool, setTool] = createSignal<Tool>(
    props.sketch && (!items().length || !matchMedia('(max-width:660px)').matches) ? 'pen' : 'select',
  )
  const [menu, setMenu] = createSignal('')
  const [multi, setMulti] = createSignal(false)
  const [selected, setSelected] = createSignal<string[]>([])
  const [camera, setCamera] = createSignal<Camera>(props.camera ?? { x: 0, y: 0, z: 1 })
  const [guides, setGuides] = createSignal<Guide[]>([])
  const [area, setArea] = createSignal<Box>()
  const [dragging, setDragging] = createSignal(false)
  const [space, setSpace] = createSignal(false)
  const [ink, setInk] = createSignal<Color>('ink')
  const [weight, setWeight] = createSignal(3)
  const [editing, setEditing] = createSignal<string>()
  const [draft, setDraft] = createSignal('')
  const [port, setPort] = createSignal<Point>()
  const [mapOpen, setMapOpen] = createSignal(false)
  const [size, setSize] = createSignal({ w: 0, h: 0 })
  const selectedIds = createMemo(() => new Set(selected()))
  const resolved = createMemo(() => resolveBoard(items()))
  const picks = createMemo(() => resolved().filter((b) => selectedIds().has(b.id)))
  const selection = createMemo(() => (picks().length > 1 ? units(picks()) : []))
  const single = () => (picks().length === 1 ? picks()[0] : undefined)
  const frame = createMemo(() => bounds(picks()))
  const contents = createMemo(() => bounds(resolved()))
  const view = () => ({
    x: -camera().x / camera().z,
    y: -camera().y / camera().z,
    w: size().w / camera().z,
    h: size().h / camera().z,
  })
  const mini = () => bounds([contents(), view()])
  const transform = () => 'translate(' + camera().x + ' ' + camera().y + ') scale(' + camera().z + ')'
  const world = (p: Point, c = camera()) => ({ x: (p.x - c.x) / c.z, y: (p.y - c.y) / c.z })
  function local(e: MouseEvent) {
    const rect = surface.getBoundingClientRect()
    return { x: e.clientX - rect.x, y: e.clientY - rect.y }
  }
  let fitted = !props.camera
  function pan(c: Camera) {
    fitted = false
    setCamera(c)
    props.onCamera(c)
  }
  const overview = () => size().w < 660 && z() < 0.68 && items().length > 0 && mode() === 'select'
  function focusShape(b: Box) {
    const mid = center(b),
      z = clamp(Math.min((size().w - 70) / Math.max(1, b.w), (size().h - 225) / Math.max(1, b.h)), 0.75, 1.4)
    pan({ z, x: size().w / 2 - mid.x * z, y: size().h / 2 - 32 - mid.y * z })
    select()
  }
  function zoom(z: number, p = { x: size().w / 2, y: size().h / 2 }) {
    z = clamp(z, 0.08, 5)
    const o = world(p)
    pan({ z, x: p.x - o.x * z, y: p.y - o.y * z })
  }
  function fit() {
    const { w, h } = size(),
      b = contents(),
      mid = center(b)
    const pad = w < 660 ? 30 : Math.min(w * 0.17, 175)
    const scale = items().length
      ? clamp(Math.min((w - pad) / (b.w || 1), (h - (w < 660 ? 224 : 194)) / (b.h || 1)), 0.08, 1.25)
      : 1
    const z = Math.floor(scale * 100) / 100
    pan({ z, x: w / 2 + (w < 660 ? 0 : 23) - mid.x * z, y: h / 2 + (w < 660 ? -18 : 9) - mid.y * z })
    fitted = true
  }
  function select(id?: string, add = false) {
    if (!id) {
      setSelected([])
      return
    }
    const group = items().find((b) => b.id === id)?.group
    const groupIds = group
      ? items()
          .filter((b) => b.group === group)
          .map((b) => b.id)
      : [id]
    setSelected((prev) =>
      !add
        ? groupIds
        : prev.includes(id)
          ? prev.filter((k) => !groupIds.includes(k))
          : [...new Set([...prev, ...groupIds])],
    )
  }
  function toggleMulti() {
    setMenu('')
    setTool('select')
    setMulti(!multi())
    tap.id = ''
  }
  function choose(t: Tool) {
    setMulti(false)
    setTool(t)
    setMenu('')
    select()
  }
  const toggle = (s: string) => setMenu(menu() === s ? '' : s)
  function update(patch: Partial<Item>) {
    history.commit(items().map((b) => (selectedIds().has(b.id) ? { ...b, ...patch } : b)))
  }
  function del() {
    history.commit(remove(items(), selectedIds()))
    select()
  }
  function paste(source: Board) {
    if (!source.length) return
    const additions = duplicate(source)
    history.commit([...items(), ...additions])
    choose('select')
    setSelected(additions.map((b) => b.id))
  }
  function group() {
    const id = uid()
    update({ group: picks().every((b) => b.group && b.group === picks()[0].group) ? undefined : id })
  }
  function layer(front: boolean) {
    const rest = items().filter((b) => !selectedIds().has(b.id))
    const chosen = items().filter((b) => selectedIds().has(b.id))
    history.commit(front ? [...rest, ...chosen] : [...chosen, ...rest])
    setMenu('')
  }
  function edit(id: string) {
    const item = items().find((b) => b.id === id)
    if (!item || item.kind === 'pen') return
    setMenu('')
    setDraft(item.text || '')
    setEditing(id)
    setSelected([id])
  }
  function finishText(cancel = false) {
    const id = editing()
    if (!id) return
    setEditing(undefined)
    const isNew = pendingItem === id
    pendingItem = undefined
    const text = draft().trim()
    const item = items().find((b) => b.id === id)
    if (!item) return
    if ((cancel || (!text && item.kind === 'text')) && isNew) {
      history.revert()
      select()
    } else if (!cancel) {
      if (item.kind === 'text' && !text) {
        del()
        return
      }
      const h = textSize({ ...item, text }).h
      const extra = isLink(item) ? 0 : item.kind === 'diamond' ? 32 : 20
      const next = isLink(item)
        ? { ...item, text: text.replace(/\n/g, ' ') }
        : { ...item, text, h: item.kind === 'text' ? h : Math.max(item.h, h + extra) }
      history.commit(items().map((b) => (b.id === id ? next : b)))
    }
  }
  function create(t: Kind, p: Point): Item {
    const common = { id: uid(), x: p.x, y: p.y, kind: t }
    if (t === 'arrow' || t === 'line') {
      const { point, binding } = snap(items(), p, 16 / camera().z)
      return {
        ...common,
        ...point,
        color: 'ink',
        start: binding,
        route: t === 'arrow' && !props.sketch ? 'elbow' : 'straight',
        w: 136,
        h: 0,
      }
    }
    if (t === 'pen') return { ...common, color: ink(), stroke: weight(), w: 0, h: 0, points: [[0, 0]] }
    const [w, h] =
      t === 'diamond' ? [166, 116] : t === 'text' ? [194, 30] : t === 'sticky' ? [182, 166] : [164, 80]
    const color =
      t === 'sticky'
        ? 'yellow'
        : t === 'text' || props.sketch
          ? 'ink'
          : t === 'diamond'
            ? 'orange'
            : t === 'pill'
              ? 'green'
              : 'blue'
    return {
      ...common,
      color,
      x: t === 'text' ? p.x : p.x - w / 2,
      y: p.y - h / 2,
      w,
      h,
      hand: props.sketch || t === 'sticky',
      size: t === 'text' || t === 'sticky' ? 22 : 16,
      align: t === 'text' ? 'left' : 'center',
      fill: !props.sketch || t === 'sticky',
    }
  }
  function hit(target: EventTarget | null) {
    return target instanceof Element
      ? (target.closest('[data-item]')?.getAttribute('data-item') ?? undefined)
      : undefined
  }
  const touches = new Map<number, Point>()
  let pinch: { camera: Camera; span: number; origin: Point } | undefined
  function start(e: PointerEvent) {
    if (e.button === 2) return
    finishText()
    surface.setPointerCapture(e.pointerId)
    setMenu('')
    const at = local(e),
      p = world(at)
    touches.set(e.pointerId, at)
    if (touches.size >= 2) {
      const [a, b] = [...touches.values()]
      pinch = {
        camera: camera(),
        span: Math.max(1, dist(a, b)),
        origin: world({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }),
      }
      cancelDrag()
      return
    }
    const base = { at, origin: p, camera: camera(), before: items() }
    const id = hit(e.target),
      handle = (e.target as Element).getAttribute('data-handle')
    const t = tool()
    setDragging(true)
    if (space() || t === 'hand' || e.button === 1) {
      drag = { ...base, kind: 'pan' }
      return
    }
    // Defer toggling until pointer-up so a pan or pinch keeps the current selection.
    if (multi()) {
      drag = { ...base, kind: 'pan', pickOnTap: id }
      return
    }
    if (handle === 'scale' || handle === 'start' || handle === 'end') {
      drag = { ...base, kind: handle, target: single() }
      return
    }
    if (handle && single()) {
      const item = create('arrow', p)
      const target = {
        ...item,
        ...anchor(single()!, handle as import('../model').Side),
        start: { id: single()!.id, side: handle as import('../model').Side },
      }
      select()
      drag = { ...base, kind: 'create', target }
      return
    }
    if (t === 'select') {
      if (id) {
        if (!selectedIds().has(id) || e.shiftKey) select(id, e.shiftKey)
        drag = {
          ...base,
          kind: 'move',
          align: props.sketch ? undefined : prepareGuides(items(), selectedIds()),
        }
      } else {
        if (!e.shiftKey) select()
        drag = { ...base, kind: e.pointerType === 'touch' ? 'pan' : 'box', add: selected() }
      }
    } else if (t === 'eraser') {
      drag = { ...base, kind: 'erase' }
      if (id) history.preview(remove(items(), new Set([id])))
    } else {
      select()
      const target = create(t, p)
      drag = { ...base, kind: 'create', target, points: [p] }
      if (t === 'pen') {
        stroke.points.clear()
        addPoint(p)
      }
    }
  }
  function linkTo(item: Item, p: Point, first = false) {
    const { point, binding } = snap(items(), p, 18 / camera().z, first ? item.end?.id : item.start?.id)
    setPort(binding ? point : undefined)
    return first
      ? { ...item, ...point, start: binding, w: item.x + item.w - point.x, h: item.y + item.h - point.y }
      : { ...item, end: binding, w: point.x - item.x, h: point.y - item.y }
  }
  // Append samples directly to a transient path. Tessellate the finished ink just once.
  function addPoint(p: Point) {
    const pt = surface.createSVGPoint()
    pt.x = p.x
    pt.y = p.y
    stroke.points.appendItem(pt)
  }
  function motion(e: PointerEvent) {
    const now = local(e)
    if (touches.has(e.pointerId)) touches.set(e.pointerId, now)
    if (pinch && touches.size >= 2) {
      const [a, b] = [...touches.values()],
        z = clamp((pinch.camera.z * dist(a, b)) / pinch.span, 0.08, 5)
      pan({ z, x: (a.x + b.x) / 2 - pinch.origin.x * z, y: (a.y + b.y) / 2 - pinch.origin.y * z })
      return
    }
    const d = drag
    if (!d) return
    const p = world(now),
      dx = p.x - d.origin.x,
      dy = p.y - d.origin.y
    if (!d.moved && dist(now, d.at) < (d.pickOnTap ? 7 : 2)) return
    d.moved = true
    const b = d.target!
    switch (d.kind) {
      case 'pan':
        pan({ ...d.camera, x: d.camera.x + now.x - d.at.x, y: d.camera.y + now.y - d.at.y })
        break
      case 'move': {
        const snap = !e.altKey && d.align ? d.align({ x: dx, y: dy }, 5 / camera().z) : undefined
        if (d.align) setGuides(snap?.guides ?? [])
        history.preview(move(d.before, selectedIds(), snap?.dx ?? dx, snap?.dy ?? dy))
        break
      }
      case 'box': {
        const box = normalize({ ...d.origin, w: dx, h: dy })
        setArea(box)
        const found = resolved().filter((b) => overlaps(box, normalize(b)))
        const groups = new Set(found.map((b) => b.group).filter(Boolean))
        setSelected([
          ...new Set([
            ...d.add!,
            ...found.map((b) => b.id),
            ...items()
              .filter((b) => groups.has(b.group) && b.group)
              .map((b) => b.id),
          ]),
        ])
        break
      }
      case 'scale': {
        const w = Math.max(40, b.w + dx),
          h = Math.max(32, b.h + dy)
        const points = b.points?.map(([x, y]): [number, number] => [
          (x * w) / (b.w || 1),
          (y * h) / (b.h || 1),
        ])
        history.preview(d.before.map((item) => (item.id === b.id ? { ...b, w, h, points } : item)))
        break
      }
      case 'start':
      case 'end':
        history.preview(d.before.map((item) => (item.id === b.id ? linkTo(b, p, d.kind === 'start') : item)))
        break
      case 'erase': {
        const id = hit(document.elementFromPoint(e.clientX, e.clientY))
        if (id) history.preview(remove(items(), new Set([id])))
        break
      }
      case 'create': {
        let next = b
        if (isLink(b)) next = linkTo(b, p)
        else if (b.kind === 'pen') {
          const samples = e.getCoalescedEvents?.() ?? []
          for (const event of samples.length ? samples : [e]) {
            const pt = world({ x: now.x + event.clientX - e.clientX, y: now.y + event.clientY - e.clientY })
            if (dist(pt, d.points!.at(-1)!) < 0.8 / camera().z) continue
            d.points!.push(pt)
            addPoint(pt)
          }
          return
        } else {
          const box = normalize({ ...d.origin, w: dx, h: e.shiftKey ? (dy < 0 ? -1 : 1) * Math.abs(dx) : dy })
          next = { ...b, ...box, w: Math.max(40, box.w), h: Math.max(32, box.h) }
        }
        history.preview([...d.before, next])
        break
      }
    }
  }
  function cancelDrag() {
    stroke.points.clear()
    if (drag) history.revert()
    drag = undefined
    setDragging(false)
    setArea(undefined)
    setGuides([])
    setPort(undefined)
  }
  let pendingItem: string | undefined
  let tap = { id: '', when: 0 }
  function end(e: PointerEvent) {
    touches.delete(e.pointerId)
    pinch = undefined
    if (e.type === 'pointercancel') {
      cancelDrag()
      return
    }
    const d = drag
    if (!d) return
    drag = undefined
    setDragging(false)
    setArea(undefined)
    setGuides([])
    setPort(undefined)
    if (d.pickOnTap && !d.moved) {
      select(d.pickOnTap, true)
      return
    }
    if (d.kind === 'create') {
      const b = d.target!
      if (b.kind === 'pen') {
        stroke.points.clear()
        history.preview([...d.before, { ...b, ...pen(d.points!) }])
      } else if (!d.moved) history.preview([...d.before, b])
      if (b.kind !== 'pen') {
        choose('select')
        select(b.id)
        if (b.kind === 'text' || b.kind === 'sticky') {
          pendingItem = b.id
          edit(b.id)
          return
        }
      }
    }
    if (d.kind === 'move' && !d.moved && overview() && picks().length) {
      focusShape(frame())
      return
    }
    if (d.kind === 'move' && !d.moved && single()) {
      const id = single()!.id
      if (tap.id === id && performance.now() - tap.when < 400) {
        edit(id)
        tap.id = ''
      } else tap = { id, when: performance.now() }
    }
    history.commit()
  }
  function undo(redo = false) {
    select()
    setMenu('')
    if (redo) history.redo()
    else history.undo()
  }
  function keys(e: KeyboardEvent) {
    if (
      !props.active ||
      document.querySelector('dialog[open]') ||
      (e.target as HTMLElement)?.closest?.('input,textarea,[contenteditable=true],select')
    )
      return
    if (e.code === 'Space' && (e.target as HTMLElement)?.closest?.('button')) return
    if (e.key === 'Escape') {
      cancelDrag()
      choose('select')
      return
    }
    if (drag || editing()) return
    const k = e.key.toLowerCase()
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z' || k === 'y') undo(e.shiftKey || k === 'y')
      else if (k === 'a') setSelected(items().map((b) => b.id))
      else if (k === 'd') paste(copyItems(items(), selectedIds()))
      else if (k === 'g' && picks().length > 1) group()
      else if (k === 'c' || k === 'x') {
        copied = copyItems(items(), selectedIds())
        if (k === 'x') del()
      } else if (k === 'v') paste(copied)
      else return
    } else if (e.altKey) return
    else if (e.code === 'Space') setSpace(true)
    else if (k === 'delete' || k === 'backspace') {
      if (picks().length) del()
    } else if (k === 'enter' && single()) edit(single()!.id)
    else if (k.startsWith('arrow') && picks().length) {
      const n = e.shiftKey ? 10 : 1
      history.commit(
        move(
          items(),
          selectedIds(),
          k === 'arrowright' ? n : k === 'arrowleft' ? -n : 0,
          k === 'arrowup' ? -n : k === 'arrowdown' ? n : 0,
        ),
      )
    } else if (k === '0') fit()
    else if (k === '+' || k === '=') zoom(camera().z * 1.2)
    else if (k === '-') zoom(camera().z / 1.2)
    else {
      const found = [...tools, ...other].find((t) => t[3].toLowerCase() === k)
      if (!found) return
      choose(found[0])
    }
    e.preventDefault()
  }
  // Wait for the destination view to have a layout before revealing a copied selection.
  createEffect(() => {
    const ids = props.incoming
    if (!props.active || !ids || !size().w) return
    untrack(() => {
      choose('select')
      setSelected(ids)
      const b = frame(),
        v = view()
      if (b.x < v.x || b.y < v.y || b.x + b.w > v.x + v.w || b.y + b.h > v.y + v.h) {
        const zoom = clamp(
          Math.min(camera().z, (size().w - 84) / Math.max(1, b.w), (size().h - 200) / Math.max(1, b.h)),
          0.08,
          3,
        )
        pan({ z: zoom, x: size().w / 2 - center(b).x * zoom, y: size().h / 2 - center(b).y * zoom })
      }
      props.onReceived()
    })
  })
  onMount(() => {
    const resize = new ResizeObserver(() => {
      const w = host.clientWidth,
        h = host.clientHeight
      if (!w || !h) return
      const prev = size()
      setSize({ w, h })
      if (fitted) fit()
      else if (prev.w)
        pan({ ...camera(), x: camera().x + (w - prev.w) / 2, y: camera().y + (h - prev.h) / 2 })
    })
    resize.observe(host)
    const release = () => setSpace(false)
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') release()
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.deltaMode !== 0 ||
        (!e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY))
      )
        zoom(camera().z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.009 : 0.002)), local(e))
      else pan({ ...camera(), x: camera().x - e.deltaX, y: camera().y - e.deltaY })
    }
    surface.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', keys)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', release)
    onCleanup(() => {
      resize.disconnect()
      window.removeEventListener('keydown', keys)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', release)
      surface.removeEventListener('wheel', wheel)
    })
  })
  const z = () => camera().z
  const floating = () => !dragging() && !editing() && picks().length > 0
  const mode = () => (space() ? 'hand' : tool())
  const editBox = () => {
    const b = single()
    if (!b) return {}
    const mid = center(b),
      w = Math.max(144, (isLink(b) ? 180 : b.w) * z()),
      h = Math.max(54, Math.min(260, (draft().split('\n').length + 1) * (b.size ?? 16) * 1.35 * z()))
    return {
      width: w + 'px',
      height: h + 'px',
      left: clamp(mid.x * z() + camera().x - w / 2, 0, size().w - w) + 'px',
      top: clamp(mid.y * z() + camera().y - h / 2, 0, size().h - h) + 'px',
      'font-size': Math.max(16, (b.size ?? 16) * z()) + 'px',
      'font-family': b.hand ? 'Caveat, cursive' : 'inherit',
      'text-align': b.align ?? ('center' as const),
    }
  }
  return (
    <div class="board" ref={host}>
      <svg
        ref={surface}
        class="paper"
        aria-label={props.sketch ? 'Sketch canvas' : 'Diagram canvas'}
        style={{
          'background-size': 22 * z() * (z() < 0.55 ? 2 : 1) + 'px ' + 22 * z() * (z() < 0.55 ? 2 : 1) + 'px',
          'background-position': camera().x + 'px ' + camera().y + 'px',
          cursor:
            mode() === 'hand'
              ? dragging()
                ? 'grabbing'
                : 'grab'
              : mode() === 'select'
                ? 'default'
                : mode() === 'text'
                  ? 'text'
                  : 'crosshair',
        }}
        onPointerDown={start}
        onPointerMove={motion}
        onPointerUp={end}
        onPointerCancel={end}
        onContextMenu={(e) => {
          e.preventDefault()
          const id = hit(e.target)
          if (id) {
            choose('select')
            select(id)
            setMenu('order')
          }
        }}
      >
        <g transform={transform()}>
          <Art items={items()} />
          <polyline
            ref={stroke}
            fill="none"
            stroke={palette[ink()][2]}
            stroke-width={weight()}
            stroke-linecap="round"
            stroke-linejoin="round"
            pointer-events="none"
          />
          <For each={guides()}>
            {(guide) => (
              <line
                class="alignment-guide"
                x1={guide.axis === 'x' ? guide.at : guide.from - 9 / z()}
                x2={guide.axis === 'x' ? guide.at : guide.to + 9 / z()}
                y1={guide.axis === 'y' ? guide.at : guide.from - 9 / z()}
                y2={guide.axis === 'y' ? guide.at : guide.to + 9 / z()}
                stroke="#dd4097"
                stroke-width={1.15 / z()}
                pointer-events="none"
              />
            )}
          </For>
          <Show when={area()}>
            {(box) => (
              <rect
                {...box()}
                fill="#4168ff16"
                stroke="#315efb"
                stroke-width={1 / z()}
                pointer-events="none"
              />
            )}
          </Show>
          <Show when={multi()}>
            <g pointer-events="none" stroke="#315efb" stroke-width={1.7 / z()} fill="#315efb10">
              <For each={picks()}>
                {(item) => {
                  const box = normalize(item)
                  const pad = 4 / z()
                  return (
                    <rect
                      x={box.x - pad}
                      y={box.y - pad}
                      width={box.w + 2 * pad}
                      height={box.h + 2 * pad}
                      rx={pad}
                    />
                  )
                }}
              </For>
            </g>
          </Show>
          <Show when={!multi() && picks().length && !editing()}>
            <g stroke="#315efb" stroke-width={1.6 / z()} fill="#fff">
              <Show when={!single() || !isLink(single()!)}>
                <rect
                  x={frame().x - 5 / z()}
                  y={frame().y - 5 / z()}
                  width={frame().w + 10 / z()}
                  height={frame().h + 10 / z()}
                  fill="none"
                  pointer-events="none"
                />
                <Show when={single()}>
                  <rect
                    data-handle="scale"
                    x={frame().x + frame().w - 1 / z()}
                    y={frame().y + frame().h - 1 / z()}
                    width={12 / z()}
                    height={12 / z()}
                    rx={2 / z()}
                    style="cursor:nwse-resize"
                  />
                  <Show when={isShape(single()!)}>
                    <For each={sides}>
                      {(side) => (
                        <circle
                          data-handle={side}
                          cx={anchor(frame(), side).x}
                          cy={anchor(frame(), side).y}
                          r={5 / z()}
                          style="cursor:crosshair"
                        />
                      )}
                    </For>
                  </Show>
                </Show>
              </Show>
              <Show when={single() && isLink(single()!)}>
                <circle
                  data-handle="start"
                  cx={single()!.x}
                  cy={single()!.y}
                  r={6 / z()}
                  style="cursor:move"
                />
                <circle
                  data-handle="end"
                  cx={single()!.x + single()!.w}
                  cy={single()!.y + single()!.h}
                  r={6 / z()}
                  style="cursor:move"
                />
              </Show>
            </g>
          </Show>
          <Show when={port()}>
            {(p) => <circle cx={p().x} cy={p().y} r={6 / z()} fill="#315efb" pointer-events="none" />}
          </Show>
        </g>
      </svg>
      <Show when={multi()}>
        <div class="zoom-hint" role="status">
          {picks().length ? picks().length + ' selected · Tap to add or remove' : 'Tap items to select them'}
        </div>
      </Show>
      <Show when={!multi() && overview() && !dragging()}>
        <div class="zoom-hint">
          <ZoomIn size={15} />
          Tap an item to zoom in
        </div>
      </Show>
      <Show when={editing()}>
        <textarea
          class="canvas-input"
          aria-label="Edit canvas text"
          style={editBox()}
          ref={(el) =>
            queueMicrotask(() => {
              el.focus()
              el.select()
            })
          }
          value={draft()}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onBlur={() => finishText()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') finishText(true)
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
              e.preventDefault()
              finishText()
            }
          }}
        />
      </Show>
      <div class="palette-bar float" role="toolbar" aria-label="Canvas tools">
        <For each={tools}>
          {([id, label, Icon, key]) => (
            <>
              {(id === 'rect' || id === 'pen') && <span class="rule" />}
              <button
                data-tip={label + '  ' + key}
                aria-label={label}
                aria-pressed={mode() === id}
                onClick={(e) => {
                  choose(id)
                  e.currentTarget.blur()
                }}
              >
                <Icon size={20} fill={id === 'select' ? 'currentColor' : 'none'} />
              </button>
            </>
          )}
        </For>
        <span class="rule" />
        <button
          aria-label="More shapes"
          aria-pressed={menu() === 'extra' || other.some((t) => t[0] === mode())}
          onClick={() => toggle('extra')}
        >
          <Shapes size={20} />
        </button>
      </div>
      <Show when={menu() === 'extra'}>
        <div class="more-shapes popup">
          <button class="compact-only" onClick={() => choose('diamond')}>
            <Diamond size={17} />
            Diamond
          </button>
          <For each={other}>
            {([id, label, Icon, key]) => (
              <button onClick={() => choose(id)}>
                <Icon size={17} />
                {label}
                <kbd>{key}</kbd>
              </button>
            )}
          </For>
        </div>
      </Show>
      <Show
        when={
          (floating() || tool() === 'pen') && !editing() && !dragging() && (!multi() || picks().length > 1)
        }
      >
        <div
          class="properties float"
          classList={{ 'multi-style': multi() }}
          role="toolbar"
          aria-label="Style"
        >
          <For each={colors.slice(0, 9)}>
            {(c) => (
              <button
                aria-label={'Color ' + c}
                class="swatch"
                classList={{ picked: (tool() === 'pen' ? ink() : picks()[0]?.color) === c }}
                style={{ '--swatch': palette[c][0] }}
                onClick={() => (tool() === 'pen' ? setInk(c) : update({ color: c }))}
              />
            )}
          </For>
          <span class="rule" />
          <Show
            when={tool() === 'pen' || single()?.kind === 'pen'}
            fallback={
              <>
                <Show
                  when={single() && isLink(single()!)}
                  fallback={
                    <button
                      title="Toggle shape fill"
                      onClick={() => update({ fill: picks()[0]?.fill === false })}
                    >
                      <PaintBucket size={17} />
                    </button>
                  }
                >
                  <For each={['straight', 'elbow', 'curve'] as const}>
                    {(r) => (
                      <button title={r} onClick={() => update({ route: r })}>
                        <Dynamic
                          component={r === 'curve' ? Spline : r === 'elbow' ? CornerDownRight : MoveRight}
                          size={17}
                        />
                      </button>
                    )}
                  </For>
                </Show>
                <Show when={single()}>
                  <button title="Edit text" onClick={() => edit(single()!.id)}>
                    <Type size={17} />
                  </button>
                </Show>
              </>
            }
          >
            <For each={[2, 4, 8]}>
              {(n) => (
                <button
                  title={n + ' px'}
                  classList={{ chosen: (tool() === 'pen' ? weight() : single()?.stroke) === n }}
                  onClick={() => (tool() === 'pen' ? setWeight(n) : update({ stroke: n }))}
                >
                  <span class="weight" style={{ height: n + 'px' }} />
                </button>
              )}
            </For>
          </Show>
          <Show when={floating()}>
            <Show when={selection().length >= 2}>
              <button
                title="Align and distribute"
                aria-label="Align and distribute"
                onClick={() => toggle('arrange')}
              >
                <AlignStartVertical size={17} />
              </button>
              <Show when={menu() === 'arrange'}>
                <ArrangeMenu
                  count={selection().length}
                  apply={(axis, position) => {
                    history.commit(arrange(items(), selection(), axis, position))
                    setMenu('')
                  }}
                />
              </Show>
            </Show>
            <Show when={picks().length > 1}>
              <button title="Group or ungroup" onClick={group}>
                <Dynamic component={picks()[0].group ? Ungroup : Group} size={17} />
              </button>
            </Show>
            <button title="Duplicate" onClick={() => paste(copyItems(items(), selectedIds()))}>
              <Copy size={17} />
            </button>
            <button title="Delete" onClick={del}>
              <Trash2 size={17} />
            </button>
            <button title="More options" onClick={() => toggle('order')}>
              <MoreHorizontal size={17} />
            </button>
            <Show when={menu() === 'order'}>
              <div class="popup order-menu">
                <button
                  onClick={() => {
                    setMenu('')
                    props.onTransfer(copyItems(items(), selectedIds()))
                  }}
                >
                  <ArrowRightLeft size={16} />
                  Copy to {props.sketch ? 'diagram' : 'sketch'}
                </button>
                <button onClick={() => layer(true)}>
                  <MoveUp size={16} />
                  Bring to front
                </button>
                <button onClick={() => layer(false)}>
                  <MoveDown size={16} />
                  Send to back
                </button>
                <button
                  onClick={() => {
                    update({ dashed: !picks()[0]?.dashed })
                    setMenu('')
                  }}
                >
                  <Minus size={16} />
                  Toggle dashed line
                </button>
                <button onClick={() => update({ size: Math.min(80, (picks()[0]?.size ?? 16) + 2) })}>
                  <Plus size={16} />
                  Larger type
                </button>
                <button onClick={() => update({ size: Math.max(10, (picks()[0]?.size ?? 16) - 2) })}>
                  <Minus size={16} />
                  Smaller type
                </button>
                <button
                  onClick={() => {
                    update({ hand: !picks()[0]?.hand })
                    setMenu('')
                  }}
                >
                  <Pencil size={16} />
                  Toggle handwriting
                </button>
              </div>
            </Show>
          </Show>
        </div>
      </Show>
      <div class="bottom-left">
        <div class="float undo-bar">
          <button aria-label="Undo" title="Undo" disabled={!history.canUndo()} onClick={() => undo()}>
            <Undo2 size={17} />
          </button>
          <button aria-label="Redo" title="Redo" disabled={!history.canRedo()} onClick={() => undo(true)}>
            <Redo2 size={17} />
          </button>
        </div>
        <div class="float zoom-bar">
          <button aria-label="Zoom out" onClick={() => zoom(z() / 1.2)}>
            <Minus size={16} />
          </button>
          <button aria-label="Zoom options" class="zoom-value" onClick={() => toggle('zoom')}>
            {Math.round(z() * 100)}%<ChevronDown size={12} />
          </button>
          <button aria-label="Zoom in" onClick={() => zoom(z() * 1.2)}>
            <Plus size={16} />
          </button>
          <span class="rule" />
          <button aria-label="Fit to screen" title="Fit to screen (0)" onClick={fit}>
            <Maximize size={16} />
          </button>
          <Show when={menu() === 'zoom'}>
            <div class="popup zoom-menu">
              <button
                onClick={() => {
                  fit()
                  setMenu('')
                }}
              >
                <Scan size={16} />
                Fit to screen
              </button>
              <For each={[0.5, 1, 2]}>
                {(value) => (
                  <button
                    onClick={() => {
                      zoom(value)
                      setMenu('')
                    }}
                  >
                    <Scaling size={16} />
                    {value * 100}%
                  </button>
                )}
              </For>
              <button
                onClick={() => {
                  setMapOpen(!mapOpen())
                  setMenu('')
                }}
              >
                <MapIcon size={16} />
                {mapOpen() ? 'Hide' : 'Show'} minimap
              </button>
            </div>
          </Show>
        </div>
      </div>
      <Show when={mapOpen()}>
        <svg
          class="minimap float"
          viewBox={[mini().x, mini().y, mini().w, mini().h].join(' ')}
          onPointerDown={(e) => {
            const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
              e.currentTarget.getScreenCTM()!.inverse(),
            )
            pan({ x: size().w / 2 - p.x * z(), y: size().h / 2 - p.y * z(), z: z() })
          }}
        >
          <For each={resolved().filter((b) => !isLink(b))}>
            {(b) => <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={palette[b.color][0]} />}
          </For>
          <rect {...view()} fill="#315efb16" stroke="#315efb" stroke-width="8" />
        </svg>
      </Show>
      <button
        aria-label="Select multiple"
        title="Select multiple"
        class="float help-btn touch-multi"
        aria-pressed={multi()}
        onClick={toggleMulti}
      >
        <ListChecks size={21} />
      </button>
      <button aria-label="Keyboard shortcuts" class="float help-btn keyboard-help" onClick={props.onHelp}>
        ?
      </button>
    </div>
  )
}
