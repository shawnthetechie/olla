import { ErrorBoundary, Show, createSignal, onMount } from 'solid-js'
import { api, repository, type Repository, type Session, type Snapshot } from './storage'
import WorkspaceView from './Workspace'
import { starter } from './examples'
import { Logo } from './Logo'
import { installOffline } from './offline'
import { SignIn } from './Account'

function Problem(props: { message: string }) {
  return (
    <main class="welcome">
      <section>
        <Logo />
        <h1>Couldn’t open Olla</h1>
        <p>{props.message}</p>
        <button class="primary" onClick={() => location.reload()}>
          Try again
        </button>
      </section>
    </main>
  )
}
function Start() {
  const [opened, setOpened] = createSignal<{ repo: Repository; data: Snapshot; guest: boolean }>()
  const [session, setSession] = createSignal<Session>()
  const [failure, setFailure] = createSignal('')
  async function open(s: Session, guest = false) {
    const repo = repository(s)
    const [data] = await Promise.all([
      repo.load(),
      document.fonts.load('550 16px "Inter Variable"', 'Olla').catch(() => {}),
      document.fonts.load('600 18px Caveat').catch(() => {}),
    ])
    data.workspace ??= starter()
    setOpened({ repo, data, guest })
  }
  onMount(async () => {
    try {
      if (import.meta.env.MODE === 'pages') void installOffline()
      const state: Session =
        import.meta.env.MODE === 'pages'
          ? { mode: import.meta.env.OLLA_PAGES_STORAGE, guests: 'off', user: null }
          : await api<Session>('session')
      if (state.mode !== 'accounts' || state.user) return await open(state)
      if (state.guests !== 'off' && sessionStorage.getItem('olla.guest') === state.guests)
        return await open({ ...state, mode: state.guests }, true)
      setSession(state)
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Check your connection and try again.')
    }
  })
  return (
    <Show
      when={opened()}
      keyed
      fallback={
        <Show
          when={session()}
          fallback={
            failure() ? (
              <Problem message={failure()} />
            ) : (
              <div class="loading">
                <Logo />
              </div>
            )
          }
        >
          {(s) => <SignIn session={s()} open={open} />}
        </Show>
      }
    >
      {(data) => <WorkspaceView {...data} />}
    </Show>
  )
}
export default function App() {
  return (
    <ErrorBoundary fallback={(error) => <Problem message={error.message} />}>
      <Start />
    </ErrorBoundary>
  )
}
