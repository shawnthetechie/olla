import { pen } from './geometry'
import type { Board, Color, Item } from './model'

/** Each handset is a group of ordinary, editable canvas items. */
export function onboardingSketch(): Board {
  const board: Board = []

  function phone(left: number, step: number, accent: Color, title: string, action: string, link: string) {
    const group = 'screen-' + step
    function add(item: Omit<Item, 'id'>) {
      board.push({ ...item, x: left + item.x, y: 54 + item.y, id: 'wire-' + board.length, group })
    }

    function draw(color: Color, stroke: number, path: [number, number][]) {
      add({ kind: 'pen', color, stroke, ...pen(path.map(([x, y]) => ({ x, y }))) })
    }

    function label(y: number, text: string, size = 20, color: Color = 'ink', x = 10, w = 210) {
      const h = Math.ceil(size * 1.25 * text.split('\n').length)
      add({ kind: 'text', x, y: y - h / 2, w, h, text, color, size, hand: true })
    }

    function field(y: number, text: string) {
      add({
        kind: 'rect',
        x: 23,
        y,
        w: 184,
        h: 41,
        text,
        hand: true,
        color: 'gray',
        fill: false,
        stroke: 1.5,
        size: 19,
      })
    }

    // The uneven contour, speaker and home indicator are pen strokes.
    add({ kind: 'rect', x: 1, y: 1, w: 228, h: 394, fill: true, color: 'white', stroke: 0 })
    draw('ink', 3.2, [
      [24, 0],
      [13, 1],
      [5, 7],
      [1, 14],
      [0, 25],
      [1, 149],
      [-1, 272],
      [0, 372],
      [1, 383],
      [7, 392],
      [15, 396],
      [26, 397],
      [107, 395],
      [204, 397],
      [216, 396],
      [226, 389],
      [230, 380],
      [231, 367],
      [229, 228],
      [230, 102],
      [230, 23],
      [228, 12],
      [222, 4],
      [212, 1],
      [199, 0],
      [100, 1],
      [20, 0],
    ])
    draw('ink', 5, [
      [96, 17],
      [110, 16],
      [135, 17],
    ])
    draw('ink', 3.5, [
      [82, 376],
      [113, 377],
      [148, 376],
    ])

    add({
      kind: 'ellipse',
      x: 2,
      y: -47,
      w: 31,
      h: 31,
      color: accent,
      stroke: 1.6,
      fill: true,
      text: String(step),
      hand: true,
      size: 21,
    })
    add({
      kind: 'text',
      x: 46,
      y: -51,
      w: 180,
      h: 38,
      color: 'ink',
      text: title,
      hand: true,
      size: 28,
      align: 'left',
    })

    // One prominent action at the same height on all three screens.
    add({
      kind: 'rect',
      x: 23,
      y: 267,
      w: 184,
      h: 45,
      color: accent,
      stroke: 2,
      fill: true,
      text: action,
      hand: true,
      size: 21,
    })
    label(339, link, 18)

    add({ kind: 'ellipse', x: 82, y: 39, w: 66, h: 66, color: accent, fill: true, stroke: 0 })
    draw(accent, 2.4, [
      [149, 49],
      [156, 41],
    ])
    draw(accent, 2.4, [
      [154, 56],
      [165, 53],
    ])
    draw(accent, 2.4, [
      [153, 64],
      [161, 66],
    ])
    return { label, draw, field }
  }

  // A paper plane with a looping trail.
  const signup = phone(42, 1, 'blue', 'Sign up', 'Create account', 'Sign in instead')
  signup.draw('blue', 2.6, [
    [88, 71],
    [111, 62],
    [139, 51],
    [132, 72],
    [126, 92],
    [114, 81],
    [105, 90],
    [104, 77],
    [88, 71],
  ])
  signup.draw('blue', 2, [
    [104, 77],
    [137, 53],
    [111, 78],
    [116, 83],
  ])
  signup.draw('blue', 1.8, [
    [105, 89],
    [111, 78],
  ])
  signup.draw('ink', 1.7, [
    [52, 83],
    [60, 92],
    [70, 95],
    [80, 91],
    [82, 84],
    [78, 81],
    [73, 85],
    [74, 93],
    [82, 98],
    [93, 96],
    [99, 91],
  ])
  signup.label(126, 'Welcome to Olla', 25)
  signup.field(151, 'Email address')
  signup.field(204, 'Password')

  // An envelope with a check mark on the letter.
  const verify = phone(360, 2, 'violet', 'Verify email', 'Verify email', 'Resend code')
  verify.draw('violet', 2.6, [
    [89, 68],
    [89, 90],
    [91, 94],
    [139, 94],
    [141, 91],
    [141, 68],
    [115, 81],
    [89, 68],
  ])
  verify.draw('violet', 2.2, [
    [89, 68],
    [98, 61],
    [98, 72],
    [98, 51],
    [131, 50],
    [131, 73],
    [131, 60],
    [141, 68],
  ])
  verify.draw('violet', 2.1, [
    [90, 92],
    [106, 78],
  ])
  verify.draw('violet', 2.1, [
    [140, 92],
    [123, 78],
  ])
  verify.draw('ink', 2.8, [
    [108, 63],
    [113, 68],
    [122, 58],
  ])
  verify.label(126, 'Check your inbox', 25)
  verify.label(170, 'Enter the code sent to\nalex@example.com', 18)
  for (const [index, digit] of ['4', '8', '2', ''].entries()) {
    const x = 23 + 48 * index
    const color = digit ? 'ink' : 'violet'
    verify.draw(color, 1.6, [
      [x, 242],
      [x + 18, 243],
      [x + 39, 242],
    ])
    if (digit) verify.label(222, digit, 24, color, x, 39)
  }
  verify.draw('violet', 2, [
    [186, 211],
    [187, 233],
  ])

  // Avatar placeholder.
  const profile = phone(678, 3, 'green', 'Personalize', 'Open dashboard', 'Skip for now')
  profile.draw('green', 2.8, [
    [102, 64],
    [103, 57],
    [109, 51],
    [117, 50],
    [125, 54],
    [128, 61],
    [127, 68],
    [121, 74],
    [113, 75],
    [105, 71],
    [102, 63],
  ])
  profile.draw('green', 2.8, [
    [91, 94],
    [94, 86],
    [103, 80],
    [115, 79],
    [128, 80],
    [136, 85],
    [139, 94],
    [112, 93],
    [91, 94],
  ])
  profile.label(126, 'Make it yours', 25)
  profile.label(161, 'Add a photo', 18, 'green')
  profile.label(190, 'Display name', 17)
  profile.field(204, 'Alex')

  for (const x of [286, 604]) {
    board.push({
      id: 'next-' + x,
      kind: 'arrow',
      color: 'ink',
      stroke: 2.5,
      x,
      y: 239,
      w: 59,
      h: 0,
      route: 'straight',
    })
  }

  // Leave the design notes loose so they can move independently of each screen.
  for (const [index, text] of [
    'Keep the form short',
    'Allow code autofill',
    'A photo is optional!',
  ].entries()) {
    const x = 42 + index * 318
    board.push({
      kind: 'text',
      id: 'note-' + index,
      x,
      y: 478,
      w: 224,
      h: 36,
      text,
      hand: true,
      size: 24,
      color: 'blue',
      angle: -3,
    })
    const y = [278, 289, 392][index]
    const h = 490 - y
    board.push({
      kind: 'pen',
      id: 'pointer-' + index,
      x: x + 210,
      y,
      w: 58,
      h,
      stroke: 2.3,
      color: 'blue',
      points: [
        [0, h],
        [21, h - 8],
        [40, h - 23],
        [51, h - 41],
        [57, h * 0.56],
        [58, h * 0.36],
        [54, 28],
        [42, 11],
        [25, 0],
        [32, 16],
        [25, 0],
        [43, 0],
      ],
    })
  }
  return board
}
