#!/usr/bin/env node
/**
 * Sends a signed app bundle to Google Play's Internal testing (ADR 0269),
 * through the Google Play Developer API.
 *
 *   node play.mjs <app-release.aab> <version name> <build number>
 *
 * No Google key is kept anywhere. The run proves to Google that it is this
 * repository's main branch (GitHub's own short-lived identity token), and
 * Google hands back a token for the one service account that Play Console
 * lets release this app. Two names say where to ask; neither is a secret:
 *
 *   PLAY_PROVIDER          the workload identity provider, as
 *                          projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider>
 *   PLAY_SERVICE_ACCOUNT   the service account's email address
 *
 * Until an app's first release has been through review, Play only takes a
 * release as a draft: the script tries a finished release first and falls
 * back to a draft, saying which it was, so someone presses the last button
 * in Play Console.
 *
 * Never prints a token: only ids, names and Google's error messages.
 */
import { readFileSync, appendFileSync } from 'node:fs'

const PACKAGE = 'com.sessionhire.app'
const TRACK = 'internal'
const PLAY = 'https://androidpublisher.googleapis.com'

const [file, versionName, build] = process.argv.slice(2)
const { PLAY_PROVIDER, PLAY_SERVICE_ACCOUNT, ACTIONS_ID_TOKEN_REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN, GITHUB_STEP_SUMMARY } = process.env

function fail(message) {
  console.error(`::error::${message}`)
  process.exit(1)
}

function say(message) {
  console.log(message)
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${message}\n\n`)
}

if (!file || !versionName || !build) fail('Usage: node play.mjs <app-release.aab> <version name> <build number>')
if (!PLAY_PROVIDER || !PLAY_SERVICE_ACCOUNT) fail('PLAY_PROVIDER and PLAY_SERVICE_ACCOUNT must both be set.')
if (!ACTIONS_ID_TOKEN_REQUEST_URL || !ACTIONS_ID_TOKEN_REQUEST_TOKEN) fail("This job has no identity token to show Google: it needs 'id-token: write' in its permissions.")

/** One request, read as JSON; a refusal comes back as Google's own words. */
async function call(what, url, init = {}) {
  const res = await fetch(url, init)
  const text = await res.text()
  let body
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    body = { raw: text.slice(0, 500) }
  }
  if (!res.ok) {
    const message = body?.error?.message ?? body?.error_description ?? body?.raw ?? res.statusText
    const error = new Error(`${what}: ${res.status} ${typeof message === 'string' ? message : JSON.stringify(message)}`)
    error.status = res.status
    throw error
  }
  return body
}

const json = (token, body, method = 'POST') => ({
  method,
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

/** GitHub's identity token for this run, then Google's token for the service account. */
async function googleToken() {
  const audience = `//iam.googleapis.com/${PLAY_PROVIDER}`
  const github = await call(
    'Asking GitHub who this run is',
    `${ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${encodeURIComponent(`https:${audience}`)}`,
    { headers: { authorization: `Bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } }
  )
  const federated = await call(
    'Showing Google who this run is',
    'https://sts.googleapis.com/v1/token',
    json(null, {
      audience,
      grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
      requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
      subjectToken: github.value,
    })
  )
  const account = await call(
    // Named without the address: nothing read from the environment goes into a message that may be logged.
    'Acting as the Play service account',
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(PLAY_SERVICE_ACCOUNT)}:generateAccessToken`,
    json(federated.access_token, { scope: ['https://www.googleapis.com/auth/androidpublisher'] })
  )
  return account.accessToken
}

/** One edit: the bundle in, a release on the track, and the edit committed. */
async function release(token, bundle, status) {
  const app = `${PLAY}/androidpublisher/v3/applications/${PACKAGE}`
  const edit = await call('Opening an edit in Play', `${app}/edits`, json(token, {}))
  const uploaded = await call("Uploading the bundle", `${PLAY}/upload/androidpublisher/v3/applications/${PACKAGE}/edits/${edit.id}/bundles?uploadType=media`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
    body: bundle,
  })
  if (String(uploaded.versionCode) !== String(build)) fail(`Play read build ${uploaded.versionCode} from the bundle, not ${build}.`)
  await call(
    'Putting the release on Internal testing',
    `${app}/edits/${edit.id}/tracks/${TRACK}`,
    json(token, { track: TRACK, releases: [{ name: `${versionName} (${build})`, versionCodes: [String(build)], status }] }, 'PUT')
  )
  await call('Saving the release', `${app}/edits/${edit.id}:commit`, json(token, {}))
}

try {
  const token = await googleToken()
  const bundle = readFileSync(file)
  try {
    await release(token, bundle, 'completed')
    say(`Session Hire ${versionName} (${build}) is on Google Play's Internal testing: testers get it as an update.`)
  } catch (error) {
    // An app that has never been through review only takes drafts.
    if (error.status !== 400 || !/draft/i.test(error.message)) throw error
    await release(token, bundle, 'draft')
    say(
      `Session Hire ${versionName} (${build}) is in Play Console as a draft on Internal testing: Play only takes drafts until the app's first release has been reviewed. Open Testing › Internal testing, then Edit release, Next and Save to send it to testers.`
    )
  }
} catch (error) {
  fail(error.message)
}
