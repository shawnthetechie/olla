import { For, Show, createMemo } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { getStroke } from 'perfect-freehand'
import {
  Sparkles,
  Mail,
  UserRoundPlus,
  House,
  CircleCheck,
  Rocket,
  LayoutDashboard,
  Users,
  Flag,
  Play,
  Lock,
  Globe,
  LogIn,
  FileText,
  WandSparkles,
  Send,
  Heart,
} from 'lucide-solid'
import type { Item, Color, Board } from '../model'
import { center, isLink, pathRounded, resolve, route } from '../geometry'

export const icons = {
  sparkles: Sparkles,
  mail: Mail,
  user: UserRoundPlus,
  home: House,
  check: CircleCheck,
  rocket: Rocket,
  layout: LayoutDashboard,
  users: Users,
  flag: Flag,
  play: Play,
  lock: Lock,
  globe: Globe,
  login: LogIn,
  file: FileText,
  wand: WandSparkles,
  send: Send,
  heart: Heart,
}
// border, surface, icon/ink
export const palette: Record<Color, string[]> = {
  ink: ['#30384a', '#ffffff', '#222a39'],
  gray: ['#8994a6', '#f3f5f8', '#576275'],
  blue: ['#5486ff', '#e6efff', '#265bea'],
  violet: ['#9c7afa', '#f0eaff', '#7646e9'],
  pink: ['#ed82b4', '#ffe6f3', '#dc3881'],
  red: ['#fb7c77', '#ffebe9', '#df4144'],
  orange: ['#f6a446', '#fff0d9', '#dd7713'],
  yellow: ['#f6cd4b', '#fff3a5', '#cc9215'],
  green: ['#38b68a', '#ddf8ed', '#119361'],
  white: ['#ffffff', '#ffffff', '#ffffff'],
}
function inkPath(b: Item) {
  const trace = getStroke(b.points ?? [], {
    size: b.stroke ?? 3,
    thinning: 0.36,
    smoothing: 0.6,
    streamline: 0.34,
    last: true,
  })
  if (!trace.length) return ''
  let d = 'M' + trace[0].join(' ') + ' Q'
  for (let i = 0; i < trace.length; i++) {
    const [x, y] = trace[i],
      [u, v] = trace[(i + 1) % trace.length]
    d += x + ' ' + y + ' ' + (x + u) / 2 + ' ' + (y + v) / 2 + ' '
  }
  return d + 'Z'
}
let measuring: CanvasRenderingContext2D | null
function measure(text: string, size: number, hand?: boolean) {
  measuring ??= document.createElement('canvas').getContext('2d')
  if (!measuring) return text.length * size * 0.54
  measuring.font = (hand ? '600 ' : '550 ') + size + 'px ' + (hand ? 'Caveat' : '"Inter Variable", Arial')
  return measuring.measureText(text).width
}
function linesFor(text: string, width: number, size: number, hand?: boolean) {
  const lines: string[] = []
  for (const line of text.split('\n')) {
    let current = ''
    for (const word of line.split(' ')) {
      if (current && measure(current + ' ' + word, size, hand) > width) {
        lines.push(current)
        current = ''
      }
      if (measure(word, size, hand) > width) {
        for (const c of word) {
          if (current && measure(current + c, size, hand) > width) {
            lines.push(current)
            current = ''
          }
          current += c
        }
      } else current += current ? ' ' + word : word
    }
    lines.push(current)
  }
  return lines
}
export function textSize(b: Item) {
  const size = b.size ?? (b.kind === 'sticky' ? 23 : 16)
  const space = (b.icon ? size + 12 : 0) + (b.kind === 'diamond' ? b.w * 0.33 : b.kind === 'text' ? 0 : 16)
  const lines = linesFor(b.text ?? '', Math.max(10, b.w - space), size, b.hand)
  return { lines, size, h: lines.length * size * 1.25 }
}
function Label(props: { b: Item }) {
  const b = props.b
  const { size, lines } = textSize(b)
  const mid = center(b)
  const iconSize = size * 1.27
  const offset = b.icon ? (iconSize + 9) / 2 : 0
  const textW = lines.reduce((w, line) => Math.max(measure(line, size, b.hand), w), 0)
  const color = palette[b.color][2]
  return (
    <g pointer-events="none">
      <Show when={b.icon}>
        {(icon) => (
          <g
            transform={
              'translate(' +
              (mid.x - offset - textW / 2 - iconSize / 2 + 4.5) +
              ' ' +
              (mid.y - iconSize / 2) +
              ')'
            }
          >
            <Dynamic
              component={icons[icon()]}
              size={iconSize}
              color={color}
              strokeWidth={2}
              fill={icon() === 'play' ? color : 'none'}
            />
          </g>
        )}
      </Show>
      <text
        font-family={b.hand ? 'Caveat, cursive' : 'Inter Variable, Arial, sans-serif'}
        font-size={String(size)}
        font-weight={b.hand ? '600' : '550'}
        text-anchor={b.align === 'left' ? 'start' : 'middle'}
        fill={b.kind === 'text' ? color : '#202736'}
      >
        {lines.map((line, i) => (
          <tspan
            x={b.align === 'left' ? b.x : mid.x + offset}
            y={mid.y + size * ((i - (lines.length - 1) / 2) * 1.25 + 0.35)}
          >
            {line}
          </tspan>
        ))}
      </text>
    </g>
  )
}
function Connector(props: { item: Item }) {
  const path = createMemo(() => route(props.item))
  const stroke = () => (props.item.color === 'ink' ? '#515d70' : palette[props.item.color][2])
  const labelWidth = () => measure(props.item.text || '', props.item.size ?? 14) + 14
  return (
    <g data-item={props.item.id}>
      <path d={path().d} stroke="transparent" stroke-width="16" fill="none" pointer-events="stroke" />
      <path
        d={path().d}
        stroke={stroke()}
        stroke-width={props.item.stroke ?? 1.8}
        stroke-dasharray={props.item.dashed ? '7 6' : undefined}
        stroke-linecap="round"
        fill="none"
      />
      <Show when={props.item.kind === 'arrow'}>
        <path
          transform={'translate(' + path().z.x + ' ' + path().z.y + ') rotate(' + path().angle + ')'}
          d="M-10 -5.5 L-1 0 L-10 5.5"
          fill="none"
          stroke={stroke()}
          stroke-width={props.item.stroke ?? 1.8}
          stroke-linejoin="round"
          stroke-linecap="round"
        />
      </Show>
      <Show when={props.item.text}>
        <g transform={'translate(' + path().label.x + ' ' + path().label.y + ')'}>
          <rect x={-labelWidth() / 2} y="-12" rx="6" width={labelWidth()} height="24" fill="white" />
          <text
            text-anchor="middle"
            y="5"
            font-size={String(props.item.size ?? 14)}
            font-weight="550"
            font-family="Inter Variable, Arial, sans-serif"
            fill={stroke()}
          >
            {props.item.text}
          </text>
        </g>
      </Show>
    </g>
  )
}
function Shape(props: { b: Item }) {
  const b = props.b,
    { x, y, w, h } = b
  const [border, bg, ink] = palette[b.color]
  const mid = center(b)
  const diamond = () =>
    pathRounded(
      [
        { x: mid.x, y },
        { x: x + w, y: mid.y },
        { x: mid.x, y: y + h },
        { x, y: mid.y },
      ],
      10,
      true,
    )
  const cylinder = () =>
    `M${x} ${y + 12}a${w / 2} 12 0 0 1 ${w} 0v${h - 24}a${w / 2} 12 0 0 1 -${w} 0ZM${x} ${y + 12}a${w / 2} 12 0 0 0 ${w} 0`
  return (
    <g
      data-item={b.id}
      transform={b.angle ? 'rotate(' + b.angle + ' ' + mid.x + ' ' + mid.y + ')' : undefined}
    >
      <g
        stroke={border}
        stroke-width={b.stroke ?? 1.8}
        fill={b.fill === false ? 'transparent' : bg}
        stroke-dasharray={b.dashed ? '7 6' : undefined}
      >
        {(b.kind === 'rect' || b.kind === 'pill') && (
          <rect x={x} y={y} width={w} height={h} rx={b.kind === 'pill' ? h / 2 : 12} />
        )}
        {b.kind === 'ellipse' && <ellipse cx={mid.x} cy={mid.y} rx={w / 2} ry={h / 2} />}
        {b.kind === 'diamond' && <path d={diamond()} />}
        {b.kind === 'database' && <path d={cylinder()} />}
        {b.kind === 'pen' && (
          <path transform={'translate(' + x + ' ' + y + ')'} d={inkPath(b)} stroke="none" fill={ink} />
        )}
        {b.kind === 'sticky' && (
          <g stroke="none" transform={'translate(' + x + ' ' + y + ')'}>
            <g style="filter:drop-shadow(0 3px 4px #594b1621)">
              <path
                d={`M0 3 Q0 0 3 0 H${w - 3}Q${w} 0 ${w} 3 V${h - 22} L${w - 22} ${h}H3 Q0 ${h} 0 ${h - 3}Z`}
              />
              <path d={`M${w - 22} ${h}v-19q0-3 3-3h19Z`} fill={border} opacity=".55" />
            </g>
            <rect
              x={w * 0.3}
              y="-9"
              width={w * 0.4}
              height="21"
              fill={b.color === 'yellow' ? '#f5e6ae' : border}
              opacity=".68"
              transform={'rotate(-3 ' + w / 2 + ' 0)'}
            />
          </g>
        )}
        {b.kind === 'text' && <rect x={x} y={y} width={w} height={h} fill="transparent" stroke="none" />}
      </g>
      {(b.text || b.icon) && <Label b={b} />}
    </g>
  )
}
export default function Art(props: { items: Board }) {
  const byId = createMemo(() => new Map(props.items.map((b) => [b.id, b])))
  return (
    <g data-art="">
      <For each={props.items}>
        {(b) => (isLink(b) ? <Connector item={resolve(b, byId())} /> : <Shape b={b} />)}
      </For>
    </g>
  )
}
