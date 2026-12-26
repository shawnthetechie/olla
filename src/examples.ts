import type { Board, Color, Item, Page, Side, Workspace } from './model'
import { pen, uid } from './geometry'
import { onboardingSketch } from './sketch'

export function blank(title = 'Untitled', icon: Page['icon'] = 'note', folder?: string): Page {
  return { id: uid(), icon, title, folder, notes: '', diagram: [], sketch: [], updated: Date.now() }
}
function node(
  id: string,
  text: string,
  color: Color,
  cx: number,
  cy: number,
  w = 182,
  h = 74,
  icon?: Item['icon'],
  kind: Item['kind'] = 'rect',
): Item {
  return { id, kind, color, x: cx - w / 2, y: cy - h / 2, w, h, icon, text, size: 17 }
}
function arrow(a: string, b: string, from: Side = 'right', to: Side = 'left', text?: string): Item {
  return {
    id: a + '-' + b,
    kind: 'arrow',
    color: 'ink',
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    start: { id: a, side: from },
    end: { id: b, side: to },
    route: 'elbow',
    text,
  }
}
function doodle(id: string, pairs: number[][]): Item {
  return { id, kind: 'pen', color: 'blue', stroke: 3, ...pen(pairs.map(([x, y]) => ({ x, y }))) }
}
export function flow(): Board {
  return [
    arrow('start', 'signup'),
    arrow('signup', 'verify'),
    arrow('verify', 'decision', 'bottom', 'top'),
    arrow('decision', 'resend', 'right', 'left', 'No'),
    arrow('resend', 'verify', 'top', 'right'),
    arrow('decision', 'profile', 'bottom', 'top', 'Yes'),
    arrow('profile', 'dash'),
    node('start', 'Start', 'green', 76, 52, 132, 60, 'play', 'pill'),
    node('signup', 'Sign up', 'blue', 302, 52, 166, 76, 'user'),
    node('verify', 'Verify email', 'violet', 565, 52, 192, 76, 'mail'),
    node('decision', 'Email\nverified?', 'orange', 565, 265, 208, 146, undefined, 'diamond'),
    node('resend', 'Resend email', 'red', 848, 265, 194, 76, 'send'),
    node('profile', 'Set up profile', 'blue', 565, 476, 192, 76, 'users'),
    node('dash', 'Dashboard', 'green', 848, 476, 192, 66, 'layout', 'pill'),
    {
      id: 'tip',
      kind: 'sticky',
      x: 78,
      y: 224,
      w: 219,
      h: 165,
      angle: -6,
      color: 'yellow',
      text: 'Keep signup simple.\nJust email and\npassword for now!',
      size: 25,
      hand: true,
    },
    doodle('pointer', [
      [278, 205],
      [300, 197],
      [323, 186],
      [338, 169],
      [342, 150],
      [340, 136],
      [332, 118],
    ]),
    doodle('head', [
      [330, 139],
      [331, 117],
      [351, 127],
    ]),
    {
      id: 'annotation',
      kind: 'text',
      x: 117,
      y: 446,
      w: 212,
      h: 46,
      angle: -4,
      color: 'blue',
      text: 'Make this optional?',
      hand: true,
      size: 25,
    },
    doodle('underline', [
      [139, 493],
      [171, 488],
      [215, 484],
      [260, 481],
      [298, 480],
    ]),
    doodle('profile-line', [
      [323, 464],
      [348, 452],
      [374, 449],
      [400, 453],
      [417, 462],
      [435, 474],
      [420, 455],
      [435, 475],
      [409, 477],
    ]),
  ]
}
export function starter(): Workspace {
  const page = (
    id: string,
    title: string,
    icon: Page['icon'],
    folder: string | undefined,
    notes: string,
    diagram: Board = [],
    favorite = false,
  ): Page => ({ ...blank(title, icon, folder), id, notes, diagram, favorite })
  const items = (values: string[]) =>
    '<ul data-type="taskList">' +
    values.map((v) => '<li data-type="taskItem" data-checked="false"><p>' + v + '</p></li>').join('') +
    '</ul>'
  return {
    schema: 1,
    name: 'My workspace',
    folders: [
      { id: 'product', title: 'Product' },
      { id: 'design', title: 'Design' },
      { id: 'engineering', title: 'Engineering' },
    ],
    pages: [
      page(
        'roadmap',
        'Product roadmap',
        'map',
        'product',
        '<h2>Now</h2><p>Make it easier for new users to reach their dashboard. See the <a href="#page/onboarding">onboarding flow</a> for the proposed changes.</p><h2>Next</h2>' +
          items(['Test the signup form on mobile', 'Prototype team invitations', 'Add workspace templates']),
        [
          node('now', 'Now\nOnboarding', 'blue', 80, 120, 220, 132),
          node('next', 'Next\nTeam invitations', 'violet', 390, 120, 220, 132),
          node('later', 'Later\nTemplates', 'green', 700, 120, 220, 132),
          arrow('now', 'next'),
          arrow('next', 'later'),
        ],
        true,
      ),
      {
        ...page(
          'onboarding',
          'Onboarding flow',
          'flow',
          'product',
          '<p>Help new users get from sign up to their first dashboard in under a minute.</p><h2>The first session</h2><ol><li><p>Ask for an email and password. Save everything else for later.</p></li><li><p>Send a verification code and make it easy to request a new one.</p></li><li><p>Let people add a name and photo before opening their dashboard.</p></li></ol><div data-olla-board="diagram"></div><blockquote><p>What can we remove from setup without making the dashboard feel empty?</p></blockquote><h2>Design review</h2>' +
            items([
              'Walk through the verification loop',
              'Review the mobile wireframes',
              'Test with a new account',
            ]) +
            '<p><a href="#view/sketch">Open wireframes</a> · <a href="#view/diagram">View the flow</a></p>',
          flow(),
        ),
        sketch: onboardingSketch(),
      },
      page(
        'research',
        'User research',
        'users',
        'product',
        '<h2>Interview guide</h2><p>Ask each participant to create an account. Note where they pause or go back.</p>' +
          items([
            'What did you expect after sign up?',
            'Was the verification email easy to find?',
            'What would you do first on the dashboard?',
          ]),
      ),
      page(
        'board',
        'Wireframes',
        'sketch',
        'design',
        '<h2>Concepts</h2><p>Explore a shorter path to the dashboard. Start in Sketch or see <a href="#page/onboarding">Onboarding flow</a>.</p>',
      ),
      page(
        'brand',
        'Design system',
        'layout',
        'design',
        '<h2>Interface principles</h2><p>Use one primary action per view. Keep labels short, use familiar icons, and make every action accessible from the keyboard.</p>',
      ),
      page(
        'launch',
        'Launch checklist',
        'rocket',
        'engineering',
        '<h2>Before launch</h2>' +
          items([
            'Test sign up and email verification',
            'Review accessibility on mobile',
            'Verify backup and restore',
            'Publish release notes',
          ]),
        [],
        true,
      ),
    ],
  }
}
