import { createSignal, Show } from 'solid-js'
import { ArrowRight, HardDrive, Hourglass } from 'lucide-solid'
import { api, storageDescription, type Session } from './storage'
import { Logo } from './Logo'

type AuthStep = 'login' | 'signup' | 'reset-password'

function validatePassword(password: string, confirm?: string) {
  if (password.length < 12) throw Error('Use at least 12 characters.')
  if (new TextEncoder().encode(password).length > 128)
    throw Error('This password exceeds 128 bytes. Try a shorter password.')
  if (confirm !== undefined && password !== confirm) throw Error('The passwords don’t match.')
}

function NewPassword() {
  return (
    <>
      <label>
        New password
        <input
          name="password"
          type="password"
          required
          minLength={12}
          maxLength={128}
          autocomplete="new-password"
          placeholder="At least 12 characters"
        />
      </label>
      <label>
        Confirm password
        <input name="confirm" type="password" required maxLength={128} autocomplete="new-password" />
      </label>
    </>
  )
}

export function SignIn(props: { session: Session; open: (s: Session, guest?: boolean) => Promise<void> }) {
  const state = props.session
  const [step, setStep] = createSignal<AuthStep>('login')
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  const [notice, setNotice] = createSignal('')
  const signup = () => step() === 'signup'
  const reset = () => step() === 'reset-password'
  const invite = state.registration === 'invite'
  const codeRequired = () => reset() || (signup() && invite)
  let form!: HTMLFormElement
  function switchTo(next: AuthStep) {
    setError('')
    setNotice('')
    for (const input of form.querySelectorAll<HTMLInputElement>('input:not([type=email])')) input.value = ''
    setStep(next)
  }
  async function authenticate() {
    if (busy()) return
    setError('')
    setBusy(true)
    try {
      const data = new FormData(form)
      const email = String(data.get('email')).trim()
      const password = String(data.get('password'))
      if (step() !== 'login') validatePassword(password, reset() ? String(data.get('confirm')) : undefined)
      const credentials = {
        email,
        password,
        code: codeRequired() ? String(data.get('code')).trim() : undefined,
      }
      if (reset()) {
        await api('reset-password', credentials)
        switchTo('login')
        setNotice('Password updated. Sign in with your new password.')
        return
      }
      const response = await api<Pick<Session, 'user'>>(step(), credentials)
      if (state.guests !== 'off') sessionStorage.removeItem('olla.guest')
      await props.open({ ...state, user: response.user })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not sign in.')
    } finally {
      setBusy(false)
    }
  }
  async function guest() {
    if (busy() || state.guests === 'off') return
    setBusy(true)
    try {
      await props.open({ ...state, mode: state.guests }, true)
      sessionStorage.setItem('olla.guest', state.guests)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Allow browser storage to continue as a guest.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main class="welcome">
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault()
          authenticate()
        }}
      >
        <Logo />
        <h1>{reset() ? 'Reset your password' : signup() ? 'Create your account' : 'Sign in to Olla'}</h1>
        <Show when={notice()}>
          <p class="auth-notice" role="status">
            {notice()}
          </p>
        </Show>
        <Show
          when={reset()}
          fallback={
            <>
              <Show when={state.accountStorage}>
                {(policy) => (
                  <p>
                    Signed-in workspaces stay {policy() === 'browser' ? 'in this browser' : 'in this tab'} and
                    don’t sync across devices.
                  </p>
                )}
              </Show>
              <Show when={signup() && invite}>
                <p>Use the email address and invitation code from your Olla administrator.</p>
              </Show>
              <Show when={state.registration === 'closed'}>
                <p>Your administrator has closed new registrations.</p>
              </Show>
            </>
          }
        >
          <p>
            Ask your Olla administrator for a single-use reset code. It expires in 30 minutes. Resetting signs
            you out on every device.
          </p>
        </Show>
        <label>
          Email
          <input
            name="email"
            type="email"
            required
            maxLength={254}
            placeholder="you@example.com"
            autocomplete="username"
          />
        </label>
        <Show when={codeRequired()}>
          <label>
            {reset() ? 'Reset code' : 'Invitation code'}
            <input
              name="code"
              required
              type="text"
              autocomplete="one-time-code"
              autocapitalize="off"
              spellcheck={false}
              maxLength={100}
              placeholder="Paste your code"
            />
          </label>
        </Show>
        <Show
          when={reset()}
          fallback={
            <label>
              Password
              <input
                name="password"
                type="password"
                minLength={signup() ? 12 : 1}
                maxLength={128}
                required
                placeholder={signup() ? 'At least 12 characters' : ''}
                autocomplete={signup() ? 'new-password' : 'current-password'}
              />
            </label>
          }
        >
          <NewPassword />
        </Show>
        <Show when={error()}>
          <p class="error" role="alert">
            {error()}
          </p>
        </Show>
        <button class="primary" disabled={busy()}>
          {reset() ? 'Reset password' : signup() ? 'Sign up' : 'Sign in'}
          <ArrowRight size={16} />
        </button>
        <Show
          when={step() === 'login'}
          fallback={
            <button class="link" type="button" disabled={busy()} onClick={() => switchTo('login')}>
              Back to sign in
            </button>
          }
        >
          <div class="auth-links">
            <Show when={state.registration !== 'closed'}>
              <button class="link" type="button" disabled={busy()} onClick={() => switchTo('signup')}>
                {invite ? 'Use invitation' : 'Create an account'}
              </button>
            </Show>
            <button class="link" type="button" disabled={busy()} onClick={() => switchTo('reset-password')}>
              Forgot password?
            </button>
          </div>
        </Show>
        <Show when={!reset() && state.guests !== 'off'}>
          <hr />
          <button type="button" class="secondary" disabled={busy()} onClick={guest}>
            {state.guests === 'temporary' ? <Hourglass size={17} /> : <HardDrive size={17} />}Continue as
            guest
          </button>
          <p>{state.guests === 'temporary' ? storageDescription.temporary : storageDescription.browser}</p>
        </Show>
      </form>
    </main>
  )
}

export function AccountAction(props: {
  email: string
  password: boolean
  flush: () => Promise<void>
  back: () => void
}) {
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  async function submit(form: HTMLFormElement) {
    if (busy()) return
    setBusy(true)
    setError('')
    try {
      const data = new FormData(form)
      const password = String(data.get('password'))
      if (props.password) validatePassword(password, String(data.get('confirm')))
      await props.flush()
      if (props.password)
        await api('change-password', { currentPassword: data.get('currentPassword'), password }, props.email)
      else await api('logout-all', {}, props.email)
      location.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.')
      setBusy(false)
    }
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        submit(event.currentTarget)
      }}
    >
      <strong>{props.email}</strong>
      <p>
        {props.password
          ? 'Changing your password will sign you out on every device.'
          : 'End all sessions for this account, including this one. Work saved in a browser or tab will stay there.'}
      </p>
      <Show when={props.password}>
        <input type="hidden" name="username" autocomplete="username" value={props.email} />
        <label>
          Current password
          <input
            name="currentPassword"
            autocomplete="current-password"
            type="password"
            maxLength={128}
            required
          />
        </label>
        <NewPassword />
      </Show>
      <Show when={error()}>
        <p class="error" role="alert">
          {error()}
        </p>
      </Show>
      <div class="actions">
        <button type="button" class="secondary" disabled={busy()} onClick={props.back}>
          Cancel
        </button>
        <button class="primary" disabled={busy()}>
          {props.password ? 'Update password' : 'Sign out everywhere'}
        </button>
      </div>
    </form>
  )
}
