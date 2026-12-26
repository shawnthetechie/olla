import { ErrorBoundary, Show, createSignal, onMount } from 'solid-js'
import { ArrowRight, HardDrive, Hourglass } from 'lucide-solid'
import { api, repository, storageDescription, type Repository, type Session, type Snapshot } from './storage'
import WorkspaceView from './Workspace'
import { starter } from './examples'

import { Logo } from './Logo'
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
  const [signup, setSignup] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal('')
  const [failure, setFailure] = createSignal('')
  async function open(s: Session, guest = false) {
    const repo = repository(s)
    const [data] = await Promise.all([
      repo.load(),
      document.fonts.load('550 16px "Inter Variable"').catch(() => {}),
      document.fonts.load('600 18px Caveat').catch(() => {}),
    ])
    data.workspace ??= starter()
    setOpened({ repo, data, guest })
  }
  onMount(async () => {
    try {
      const state: Session =
        import.meta.env.MODE === 'pages'
          ? { mode: 'browser', guests: 'off', user: null }
          : await api<Session>('session')
      if (state.mode !== 'accounts' || state.user) return await open(state)
      if (state.guests !== 'off' && sessionStorage.getItem('olla.guest') === state.guests)
        return await open({ ...state, mode: state.guests }, true)
      setSession(state)
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Check your connection and try again.')
    }
  })
  async function authenticate(form: HTMLFormElement) {
    setMessage('')
    setBusy(true)
    try {
      const body = Object.fromEntries(new FormData(form))
      const response = await api<Pick<Session, 'user'>>(signup() ? 'signup' : 'login', body)
      sessionStorage.removeItem('olla.guest')
      await open({ ...session()!, user: response.user })
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }
  async function guest() {
    const s = session()!
    if (s.guests === 'off') return
    try {
      sessionStorage.setItem('olla.guest', s.guests)
      await open({ ...s, mode: s.guests }, true)
    } catch {
      setMessage('Allow browser storage to continue as a guest.')
    }
  }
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
          {(s) => (
            <main class="welcome">
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  authenticate(e.currentTarget)
                }}
              >
                <Logo />
                <h1>{signup() ? 'Create your account' : 'Sign in to Olla'}</h1>
                <Show when={s().accountStorage}>
                  {(policy) => (
                    <p>
                      Signed-in workspaces stay {policy() === 'browser' ? 'in this browser' : 'in this tab'}{' '}
                      and don’t sync across devices.
                    </p>
                  )}
                </Show>
                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    maxLength={254}
                    placeholder="you@example.com"
                    required
                    autocomplete="email"
                  />
                </label>
                <label>
                  Password
                  <input
                    name="password"
                    type="password"
                    minLength={signup() ? 12 : 1}
                    maxLength={128}
                    placeholder={signup() ? 'At least 12 characters' : ''}
                    required
                    autocomplete={signup() ? 'new-password' : 'current-password'}
                  />
                </label>
                <Show when={message()}>
                  <p class="error" role="alert">
                    {message()}
                  </p>
                </Show>
                <button class="primary" disabled={busy()}>
                  {signup() ? 'Sign up' : 'Sign in'}
                  <ArrowRight size={16} />
                </button>
                <button
                  class="link"
                  type="button"
                  onClick={() => {
                    setSignup(!signup())
                    setMessage('')
                  }}
                >
                  {signup() ? 'Already have an account? Sign in' : 'Create an account'}
                </button>
                <Show when={s().guests !== 'off'}>
                  <hr />
                  <button class="secondary" type="button" disabled={busy()} onClick={guest}>
                    {s().guests === 'temporary' ? <Hourglass size={17} /> : <HardDrive size={17} />}Continue
                    as guest
                  </button>
                  <p>
                    {s().guests === 'temporary' ? storageDescription.temporary : storageDescription.browser}
                  </p>
                </Show>
              </form>
            </main>
          )}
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
