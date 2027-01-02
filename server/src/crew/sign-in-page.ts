import { pageFoot, pageHead } from './link-check-page.ts'
import { fieldError, h, invalid } from './page.ts'

/**
 * Where a freelancer signs in with a code (ADR 0312). One job: let them in to their own page with nothing to sign up
 * for or remember. Plain HTML with ordinary forms, as their page is (ADR 0002). It doesn't send anyone to the phone:
 * Colly's call, 24 December 2026.
 */
export type SignInState =
  | 'ask'
  /** Just signed out here. */
  | 'signed-out'
  /** Not an email. */
  | 'not-read'
  /** A code is on its way, if it was someone's. */
  | 'sent'
  /** Not the code, or it has run out: the one answer for both, and for someone we don't know. */
  | 'wrong'
  /** The mailbox can't send just now. */
  | 'not-sent'
  /** Too many wrong codes across everyone today. */
  | 'paused'
  /** Too many wrong codes from the address this came from today (ADR 0388). */
  | 'stopped-here'
  /** The office hasn't turned it on. */
  | 'off'

const STAFF = '<p class="small">On the staff? <a href="/">Sign in with Google</a> instead.</p>'

export function renderSignIn(d: { state: SignInState; who?: string }): string {
  const title = 'Sign in'
  if (d.state === 'off' || d.state === 'paused' || d.state === 'stopped-here') {
    const said =
      d.state === 'paused'
        ? 'Signing in with a code is stopped until tomorrow.'
        : d.state === 'stopped-here'
          ? 'Too many wrong codes have been typed from this Wi-Fi or network today, so signing in with a code is stopped here until tomorrow.'
          : "Signing in with a code isn't switched on."
    return `${pageHead(d.state === 'off' ? title : `Error: ${title}`, title, 'For freelance crew')}
<p${d.state === 'off' ? '' : ' class="flash warn" role="status"'}>${said} Use the link the office sent you.</p>${STAFF}${pageFoot}`
  }
  if (d.state === 'sent' || d.state === 'wrong') {
    const wrong = d.state === 'wrong'
    const who = `<input type="hidden" name="who" value="${h(d.who ?? '')}">`
    return `${pageHead(wrong ? 'Error: Type your code' : 'Type your code', 'Type your code', 'For freelance crew')}
${wrong ? '' : '<p class="flash ok" role="status">Check your email.</p>'}
<p>If <b>${h((d.who ?? '').trim())}</b> is what the office has for you, a six-digit code is on its way to your email. It works for 15 minutes.</p>
<form method="post" action="/signin/code">${who}
  <div class="field"><label for="code">The code from the email</label>
    <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="9" required autofocus${wrong ? invalid('code-error') : ''}></div>
  ${wrong ? fieldError('code-error', "That code isn't right, or it has run out. Check the newest email, or send a new code.") : ''}
  <button class="yes">Sign in</button>
</form>
<form method="post" action="/signin">${who}<button>Send a new code</button></form>
<p class="small">Nothing after a few minutes? Check your spam folder, or <a href="/signin">try another email</a>. The code only comes to the email the office has for you.</p>${pageFoot}`
  }
  const bad = d.state === 'not-read'
  return `${pageHead(bad ? `Error: ${title}` : title, title, 'For freelance crew')}
${d.state === 'signed-out' ? '<p class="flash ok" role="status">You\'re signed out on this device.</p>' : ''}${d.state === 'not-sent' ? '<p class="flash bad" role="alert">We can\'t send codes just now. Try again in a few minutes, or use the link the office sent you.</p>' : ''}
<p>See your offers, bookings and days off. We'll email you a code, so there's no password, and you'll stay signed in on this device.</p>
<form method="post" action="/signin">
  <div class="field"><label for="who">Your email</label>
    <input id="who" name="who" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="200" required value="${h(d.who ?? '')}" aria-describedby="who-hint${bad ? ' who-error' : ''}"${bad ? ' aria-invalid="true" autofocus' : ''}>
    <small id="who-hint">The one the office has for you.</small></div>
  ${bad ? fieldError('who-error', "That doesn't look like an email. Codes only go to an email for now, not to a mobile.") : ''}
  <button class="yes">Email me a code</button>
</form>
${STAFF}${pageFoot}`
}
