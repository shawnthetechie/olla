import { blank } from './examples'
import { pen } from './geometry'
import type { Board, Color, Item, Page, Side } from './model'

type Content = Pick<Page, 'notes' | 'diagram' | 'sketch'>

// Keep template coordinates at the center of each node so shapes of different
// sizes can share the same row or column without offsets in their connectors.
function node(
  id: string,
  text: string,
  color: Color,
  cx: number,
  cy: number,
  w: number,
  h: number,
  style: Partial<Item> = {},
): Item {
  return {
    id,
    kind: 'rect',
    color,
    x: cx - w / 2,
    y: cy - h / 2,
    w,
    h,
    text,
    size: 20,
    stroke: 2.3,
    ...style,
  }
}

function arrow(a: string, b: string, text?: string, from: Side = 'right', to: Side = 'left'): Item {
  return {
    id: a + '-' + b,
    kind: 'arrow',
    color: 'ink',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    stroke: 2.3,
    size: 16,
    start: { id: a, side: from },
    end: { id: b, side: to },
    route: 'elbow',
    text,
  }
}

function ink(id: string, color: Color, ...points: [number, number][]): Item {
  return { id, kind: 'pen', color, stroke: 4, ...pen(points.map(([x, y]) => ({ x, y }))) }
}

function caption(id: string, text: string, x: number, y: number, width: number, color: Color = 'ink') {
  return node(id, text, color, x, y, width, 40, { kind: 'text', hand: true, size: 28 })
}

function card(id: string, text: string, color: Color, x: number, y: number, angle: number) {
  return node(id, text, color, x, y, 200, 119, { kind: 'sticky', hand: true, size: 26, angle })
}

const sketch = '<div data-olla-board="sketch"></div>'
const diagram = '<div data-olla-board="diagram"></div>'
function tasks(...labels: string[]) {
  return (
    '<ul data-type="taskList">' +
    labels.map((label) => `<li data-type="taskItem" data-checked="false"><p>${label}</p></li>`).join('') +
    '</ul>'
  )
}

function sprint(): Content {
  const board: Board = []
  const lanes = [
    ['Ready', 'violet', 'Test empty results', 'Try three tags\nat once'],
    ['In progress', 'blue', 'Build the\nfilter menu', 'Index tags\nfor search'],
    ['Done', 'green', 'Collect sample\nsearches', 'Sketch the\nfilter menu'],
  ] as const
  lanes.forEach(([title, color, first, second], i) => {
    const x = 120 + i * 263
    board.push(
      caption('lane-' + i, title, x, 24, 220, color),
      ink('underline-' + i, color, [x - 81, 51], [x - 21, 48], [x + 36, 49], [x + 76, 47]),
      card('first-' + i, first, i === 0 ? 'yellow' : color, x - 2, 144, i === 1 ? 3 : -3),
      card('second-' + i, second, color, x + 3, 300, i === 1 ? -2 : 2),
    )
  })
  return {
    notes: `<h2>Sprint goal</h2>
      <p>Help a teammate find a project by tag, even if they forget its name.</p>
      <p>Move each card as work starts or finishes. Keep at most two tasks in progress.</p>${sketch}
      <h2>What depends on what?</h2>
      <p>The search index and filter menu can move in parallel. Agree on how multiple tags combine before connecting them.</p>${diagram}
      <h2>Ready for the demo</h2>
      ${tasks('Try a project with three tags.', 'Check that clearing the filter brings every project back.', 'Show how to recover from an empty search.')}
      <h2>Retrospective</h2><p>Which task waited the longest, and what would have unblocked it sooner?</p>`,
    sketch: board,
    diagram: [
      arrow('rules', 'index', undefined, 'top', 'left'),
      arrow('rules', 'menu', undefined, 'bottom', 'left'),
      arrow('index', 'connect', undefined, 'right', 'top'),
      arrow('menu', 'connect', undefined, 'right', 'bottom'),
      arrow('connect', 'test'),
      node('rules', 'Agree on\ntag rules', 'violet', 98, 194, 192, 95, { icon: 'users' }),
      node('index', 'Index tags', 'blue', 356, 58, 190, 86, { kind: 'database' }),
      node('menu', 'Filter menu', 'blue', 356, 330, 190, 86, { icon: 'layout' }),
      node('connect', 'Connect\nthe filter', 'orange', 615, 194, 184, 95),
      node('test', 'Test search', 'green', 889, 194, 204, 80, { kind: 'pill', icon: 'check' }),
    ],
  }
}

function services(): Content {
  const wireframes: Board = []
  const states = [
    ['Uploading', 'blue'],
    ['Preview ready', 'green'],
    ['Timed out', 'orange'],
  ] as const
  states.forEach(([title, color], i) => {
    const x = 125 + i * 290
    const group = 'tile-' + i
    const frame = [
      caption('title-' + i, title, x, 22, 238, color),
      node(group + '-frame', '', 'ink', x, 192, 240, 238),
      node(group + '-image', '', color, x, 162, 198, 134, { dashed: i !== 1, stroke: 1.6 }),
      caption(group + '-name', 'alpine.jpg', x, 267, 190),
    ]
    if (i === 0)
      frame.push(
        node('progress', '', 'white', x, 162, 156, 13, { kind: 'pill', stroke: 0 }),
        node('filled', '', 'blue', x - 30, 162, 94, 13, { kind: 'pill' }),
        caption('percent', '60%', x, 199, 126, 'blue'),
      )
    if (i === 1)
      frame.push(
        node('sun', '', 'yellow', x + 48, 130, 30, 30, { kind: 'ellipse' }),
        ink('mountains', 'green', [x - 97, 202], [x - 51, 136], [x + 4, 201], [x + 38, 165], [x + 96, 208]),
      )
    if (i === 2)
      frame.push(
        node('warning', '!', 'orange', x, 136, 43, 43, { kind: 'ellipse', size: 26 }),
        node('retry', 'Try again', 'ink', x, 192, 129, 40, { kind: 'pill', hand: true, size: 23 }),
      )
    wireframes.push(...frame.map((item) => ({ ...item, group })))
  })
  return {
    notes: `<h2>Image previews</h2>
      <p>Keep the upload fast by generating a small preview in the background. The gallery can show progress while it waits.</p>
      ${diagram}
      <h2>How a photo moves through the system</h2>
      <ol><li><p>The API saves the original and queues a job with its file ID.</p></li>
      <li><p>A worker loads the original and writes a preview under the same ID.</p></li>
      <li><p>The gallery requests the preview and offers a retry if it takes too long.</p></li></ol>
      <h2>What the user sees</h2>${sketch}
      <h2>Before launch</h2>
      ${tasks('Name an owner for each service.', 'Run the same job twice and check for duplicate previews.', 'Measure how long users wait for a preview at peak traffic.')}`,
    diagram: [
      arrow('client', 'api', 'Photo'),
      arrow('api', 'jobs', 'File ID'),
      arrow('api', 'store', 'Original', 'bottom', 'top'),
      arrow('jobs', 'worker', 'Job', 'bottom', 'top'),
      arrow('worker', 'store', 'Preview', 'left', 'right'),
      arrow('store', 'gallery', 'Image', 'left', 'right'),
      node('client', 'Upload', 'blue', 100, 57, 192, 78, { kind: 'pill', icon: 'file' }),
      node('api', 'Files API', 'violet', 403, 57, 190, 86, { icon: 'lock' }),
      node('jobs', 'Job queue', 'orange', 706, 57, 192, 78, { kind: 'pill' }),
      node('worker', 'Worker', 'orange', 706, 290, 192, 86, { icon: 'wand' }),
      node('store', 'File store', 'green', 403, 290, 190, 108, { kind: 'database' }),
      node('gallery', 'Gallery', 'blue', 100, 290, 192, 78, { kind: 'pill', icon: 'layout' }),
    ],
    sketch: wireframes,
  }
}

function decision(): Content {
  return {
    notes: `<h2>How should we handle this issue?</h2>
      <p>Start with the task the customer wants to finish. A blocked customer cannot complete that task at all.</p>${diagram}
      <h2>Compare examples</h2>
      <p>Move a report up as urgency grows and to the right as more people are affected.</p>${sketch}
      <h2>Ticket handoff</h2>
      ${tasks('Write down the affected task and who is blocked.', 'Confirm any workaround with the customer.', 'Record the next owner and when they will respond.')}
      <blockquote><p>When would we change the outcome? Record the evidence that would change this decision.</p></blockquote>`,
    diagram: [
      arrow('report', 'blocked'),
      arrow('blocked', 'queue', 'No'),
      arrow('blocked', 'fix', 'Yes', 'bottom', 'top'),
      arrow('fix', 'share', 'Yes', 'left', 'right'),
      arrow('fix', 'raise', 'No'),
      node('report', 'New issue', 'blue', 99, 88, 188, 82, { kind: 'pill', icon: 'mail' }),
      node('blocked', 'Blocked?', 'orange', 398, 88, 235, 166, { kind: 'diamond' }),
      node('queue', 'Normal queue', 'green', 711, 88, 205, 80, { kind: 'pill' }),
      node('fix', 'Quick fix?', 'violet', 398, 353, 235, 166, { kind: 'diamond' }),
      node('share', 'Share fix', 'blue', 99, 353, 188, 80, { kind: 'pill', icon: 'send' }),
      node('raise', 'Escalate', 'red', 711, 353, 205, 80, { kind: 'pill', icon: 'flag' }),
    ],
    sketch: [
      ink('horizontal', 'gray', [5, 215], [218, 216], [398, 213], [635, 215], [780, 213]),
      ink('vertical', 'gray', [390, 8], [391, 115], [388, 317], [391, 421]),
      caption('urgent', 'Urgent', 390, -23, 180, 'red'),
      caption('later', 'Can wait', 390, 453, 170, 'green'),
      caption('one', 'One person', -70, 214, 135),
      caption('many', 'Whole team', 859, 214, 142),
      card('locked', 'Team lead\nlocked out', 'orange', 204, 108, -4),
      card('offline', 'All uploads\nare failing', 'red', 576, 108, 3),
      card('profile', 'Avatar looks\nblurry', 'blue', 204, 322, 2),
      card('labels', 'Old labels in\nthe sidebar', 'yellow', 576, 322, -3),
    ],
  }
}

function journey(): Content {
  const board: Board = [
    ink(
      'feeling',
      'blue',
      [98, 167],
      [158, 157],
      [237, 111],
      [305, 98],
      [365, 103],
      [436, 171],
      [490, 205],
      [539, 212],
      [614, 161],
      [675, 105],
      [740, 87],
    ),
  ]
  const stages = [
    ['Browse', 'Found my size!', 'blue', 167, 'smile'],
    ['Cart', 'Fits my budget', 'green', 98, 'smile'],
    ['Delivery', 'Another fee?', 'orange', 212, 'frown'],
    ['Receipt', 'Order confirmed', 'violet', 87, 'smile'],
  ] as const
  stages.forEach(([title, thought, color, y, mood], i) => {
    const x = 98 + 214 * i
    const group = 'face-' + i
    const mouth = mood === 'smile' ? 8 : -8
    board.push(
      caption('step-' + i, title, x, 13, 195),
      {
        id: 'guide-' + i,
        kind: 'line',
        color: 'gray',
        x,
        y: y + 34,
        h: 268 - y - 34,
        w: 0,
        dashed: true,
        stroke: 1.4,
      },
      node('outline-' + i, '', color, x, y, 58, 58, { kind: 'ellipse', group }),
      { ...ink('left-eye-' + i, 'ink', [x - 10, y - 8], [x - 10, y - 3]), group },
      { ...ink('right-eye-' + i, 'ink', [x + 10, y - 8], [x + 10, y - 3]), group },
      {
        ...ink(
          'mouth-' + i,
          'ink',
          [x - 12, y + 9 - mouth / 2],
          [x, y + 9 + mouth],
          [x + 12, y + 9 - mouth / 2],
        ),
        group,
      },
      node('thought-' + i, thought, color, x, 328, 182, 91, {
        kind: 'sticky',
        hand: true,
        size: 24,
        angle: i % 2 ? 3 : -3,
      }),
    )
  })
  return {
    notes: `<h2>Shopping for running shoes</h2>
      <p>A shopper has a fixed budget. They find the right size, then see the shipping fee for the first time at checkout.</p>
      <h2>What the shopper might feel</h2>
      <p>These reactions are hypotheses. Replace each sticky with the shopper’s own words during a walkthrough.</p>${sketch}
      <h2>Where the journey branches</h2>${diagram}
      <h2>Next interview</h2>
      ${tasks('Ask when the shopper expects to see the full price.', 'Observe what happens when shipping puts the total over budget.', 'Try a version with the delivery estimate in the cart.')}
      <p><strong>What changed our mind?</strong> Capture the strongest observation here.</p>`,
    sketch: board,
    diagram: [
      arrow('cart', 'cost'),
      arrow('cost', 'budget'),
      arrow('budget', 'buy', 'No'),
      arrow('budget', 'pickup', 'Yes', 'bottom', 'top'),
      arrow('pickup', 'save', 'No', 'left', 'right'),
      arrow('pickup', 'new-total', 'Yes'),
      arrow('new-total', 'buy', undefined, 'top', 'bottom'),
      node('cart', 'Cart', 'blue', 75, 85, 146, 78, { kind: 'pill', icon: 'layout' }),
      node('cost', 'Add delivery\nfee', 'violet', 309, 85, 186, 94),
      node('budget', 'Over\nbudget?', 'orange', 612, 85, 239, 170, { kind: 'diamond' }),
      node('buy', 'Checkout', 'green', 916, 85, 191, 78, { kind: 'pill', icon: 'check' }),
      node('pickup', 'Use\npickup?', 'blue', 612, 356, 239, 170, { kind: 'diamond' }),
      node('save', 'Save for later', 'pink', 309, 356, 186, 78, { kind: 'pill' }),
      node('new-total', 'Remove fee', 'violet', 916, 356, 191, 78),
    ],
  }
}

function template(title: string, description: string, mode: 'sketch' | 'diagram', build: () => Content) {
  return {
    title,
    description,
    mode,
    create(): Page {
      return { ...blank(title, mode === 'diagram' ? 'flow' : 'sketch'), ...build() }
    },
  }
}

export const templates = [
  template('Sprint planning', 'Move tasks from ready to done.', 'sketch', sprint),
  template('Service map', 'Trace a file through an app.', 'diagram', services),
  template('Decision tree', 'Route issues by urgency.', 'diagram', decision),
  template('User journey', 'Spot friction during checkout.', 'sketch', journey),
]
