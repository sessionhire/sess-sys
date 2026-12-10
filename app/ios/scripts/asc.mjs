#!/usr/bin/env node
/**
 * Signing for the iPhone app's TestFlight build (ADR 0259), through the
 * App Store Connect API with the key in the repository's secrets
 * (ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8).
 *
 *   node asc.mjs prepare <dir>   app ID (with push, ADR 0267), a fresh distribution certificate
 *                                from <dir>/dist.csr and an App Store
 *                                profile, written into <dir>
 *   node asc.mjs cleanup <dir>   deletes that profile and revokes that
 *                                certificate
 *
 * Each run makes its own certificate and revokes it at the end, so no
 * private key is kept anywhere and the team's limit on certificates is
 * never reached. A build already uploaded stays good after its
 * certificate is revoked.
 *
 * Never prints a secret: only ids, names and Apple's error messages.
 */
import { createSign } from 'node:crypto'
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'

const BUNDLE_ID = 'com.sessionhire.app'
const APP_NAME = 'Session Hire'
const API = 'https://api.appstoreconnect.apple.com/v1'

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 } = process.env
if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_P8) fail('ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8 must all be set.')

function fail(message) {
  console.error(`::error::${message}`)
  process.exit(1)
}

function b64url(data) {
  return Buffer.from(data).toString('base64url')
}

/** A short-lived token signed with the API key (ES256), as Apple asks. */
function token() {
  const now = Math.floor(Date.now() / 1000)
  const head = b64url(JSON.stringify({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' }))
  const body = b64url(JSON.stringify({ iss: ASC_ISSUER_ID, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' }))
  const signer = createSign('SHA256')
  signer.update(`${head}.${body}`)
  const sig = signer.sign({ key: ASC_KEY_P8.replace(/\\n/g, '\n'), dsaEncoding: 'ieee-p1363' })
  return `${head}.${body}.${b64url(sig)}`
}

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${token()}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204) return null
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const why = (json.errors ?? []).map((e) => `${e.title}: ${e.detail}`).join('; ') || res.statusText
    throw new Error(`${method} ${path.split('?')[0]} → ${res.status} ${why}`)
  }
  return json
}

function output(name, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
  console.log(`${name}=${value}`)
}

async function prepare(dir) {
  // The app ID: registered here the first time.
  let found = await api('GET', `/bundleIds?filter[identifier]=${BUNDLE_ID}&filter[platform]=IOS&limit=10`)
  let bundle = found.data.find((b) => b.attributes.identifier === BUNDLE_ID)
  if (!bundle) {
    console.log(`Registering the app ID ${BUNDLE_ID}`)
    bundle = (await api('POST', '/bundleIds', { data: { type: 'bundleIds', attributes: { identifier: BUNDLE_ID, name: APP_NAME, platform: 'IOS' } } })).data
  } else console.log(`App ID ${BUNDLE_ID} is registered`)
  output('team_id', bundle.attributes.seedId)

  // What the app ID may do, so the profile made below lets the app do it: be sent notifications (ADR 0267), and open
  // from links to its address (ADR 0271). Each is turned on once.
  const caps = await api('GET', `/bundleIds/${bundle.id}/bundleIdCapabilities`)
  for (const [capabilityType, said] of [
    ['PUSH_NOTIFICATIONS', 'push notifications'],
    ['ASSOCIATED_DOMAINS', 'links to its address'],
  ]) {
    if (caps.data.some((c) => c.attributes.capabilityType === capabilityType)) {
      console.log(`The app ID has ${said} on`)
      continue
    }
    console.log(`Turning on ${said} for the app ID`)
    await api('POST', '/bundleIdCapabilities', {
      data: { type: 'bundleIdCapabilities', attributes: { capabilityType }, relationships: { bundleId: { data: { type: 'bundleIds', id: bundle.id } } } },
    })
  }

  // The app in App Store Connect: Apple's API can't make it, a person does once.
  const apps = await api('GET', `/apps?filter[bundleId]=${BUNDLE_ID}&limit=10`)
  if (!apps.data.length) {
    fail(
      `App Store Connect has no app for ${BUNDLE_ID} yet. In App Store Connect › Apps press +, New App: iOS, name "${APP_NAME}", ` +
        `primary language English (U.K.), bundle ID ${BUNDLE_ID}, SKU session-hire, Full Access. Then run this again.`,
    )
  }
  console.log(`App Store Connect app ${apps.data[0].attributes.name} (${apps.data[0].id})`)

  // A fresh distribution certificate for this run.
  const csr = readFileSync(join(dir, 'dist.csr'), 'utf8')
  const cert = (await api('POST', '/certificates', { data: { type: 'certificates', attributes: { certificateType: 'DISTRIBUTION', csrContent: csr } } })).data
  writeFileSync(join(dir, 'cert-id'), cert.id)
  writeFileSync(join(dir, 'dist.cer'), Buffer.from(cert.attributes.certificateContent, 'base64'))
  console.log(`Made certificate ${cert.id}, ${cert.attributes.name}, until ${cert.attributes.expirationDate}`)

  // An App Store profile for the app with that certificate.
  const name = `Session Hire GitHub ${process.env.GITHUB_RUN_ID ?? Date.now()}`
  const profile = (
    await api('POST', '/profiles', {
      data: {
        type: 'profiles',
        attributes: { name, profileType: 'IOS_APP_STORE' },
        relationships: {
          bundleId: { data: { type: 'bundleIds', id: bundle.id } },
          certificates: { data: [{ type: 'certificates', id: cert.id }] },
        },
      },
    })
  ).data
  writeFileSync(join(dir, 'profile-id'), profile.id)
  writeFileSync(join(dir, 'app.mobileprovision'), Buffer.from(profile.attributes.profileContent, 'base64'))
  console.log(`Made profile "${name}" (${profile.attributes.uuid})`)
  output('profile_name', name)
  output('profile_uuid', profile.attributes.uuid)
}

async function cleanup(dir) {
  for (const [file, path, what] of [
    ['profile-id', '/profiles/', 'profile'],
    ['cert-id', '/certificates/', 'certificate'],
  ]) {
    let id
    try {
      id = readFileSync(join(dir, file), 'utf8').trim()
    } catch {
      continue
    }
    try {
      await api('DELETE', `${path}${id}`)
      console.log(`Removed ${what} ${id}`)
    } catch (e) {
      console.log(`::warning::Couldn't remove ${what} ${id}: ${e.message}`)
    }
  }
}

const [cmd, dir] = process.argv.slice(2)
if (!dir) fail('Usage: node asc.mjs prepare|cleanup <dir>')
try {
  if (cmd === 'prepare') await prepare(dir)
  else if (cmd === 'cleanup') await cleanup(dir)
  else fail(`Unknown step ${cmd}`)
} catch (e) {
  fail(e.message)
}
