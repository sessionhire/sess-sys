#!/usr/bin/env node
/**
 * Signing for the iPhone app's TestFlight build (ADR 0259), through the
 * App Store Connect API with the key in the repository's secrets
 * (ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8).
 *
 *   node asc.mjs prepare <dir>   app IDs (the app's with push, ADR 0267, and the
 *                                Lock Screen card's, ADR 0346), a fresh
 *                                distribution certificate from <dir>/dist.csr
 *                                and an App Store profile for each, written
 *                                into <dir>
 *   node asc.mjs cleanup <dir>   deletes those profiles and revokes that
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
/** The card on the Lock Screen, a part of the app that Apple signs by itself (ADR 0346). It needs nothing turned on. */
const CARD_ID = 'com.sessionhire.app.callcard'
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

/** An app ID by its name, registered here the first time. */
async function appId(identifier, name) {
  // The filter also finds longer ones that begin the same.
  const found = await api('GET', `/bundleIds?filter[identifier]=${identifier}&filter[platform]=IOS&limit=10`)
  const bundle = found.data.find((b) => b.attributes.identifier === identifier)
  if (bundle) {
    console.log(`App ID ${identifier} is registered`)
    return bundle
  }
  console.log(`Registering the app ID ${identifier}`)
  return (await api('POST', '/bundleIds', { data: { type: 'bundleIds', attributes: { identifier, name, platform: 'IOS' } } })).data
}

async function prepare(dir) {
  const bundle = await appId(BUNDLE_ID, APP_NAME)
  const card = await appId(CARD_ID, `${APP_NAME} Lock Screen card`)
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

  // An App Store profile with that certificate for each part. Each one's id is written down as it's made, so that a run
  // that stops part way still deletes it.
  const ids = []
  for (const [file, id, name] of [
    ['app', bundle.id, `Session Hire GitHub ${process.env.GITHUB_RUN_ID ?? Date.now()}`],
    ['card', card.id, `Session Hire card GitHub ${process.env.GITHUB_RUN_ID ?? Date.now()}`],
  ]) {
    const profile = (
      await api('POST', '/profiles', {
        data: {
          type: 'profiles',
          attributes: { name, profileType: 'IOS_APP_STORE' },
          relationships: {
            bundleId: { data: { type: 'bundleIds', id } },
            certificates: { data: [{ type: 'certificates', id: cert.id }] },
          },
        },
      })
    ).data
    ids.push(profile.id)
    writeFileSync(join(dir, 'profile-id'), ids.join('\n'))
    writeFileSync(join(dir, `${file}.mobileprovision`), Buffer.from(profile.attributes.profileContent, 'base64'))
    console.log(`Made profile "${name}" (${profile.attributes.uuid})`)
    output(`${file}_profile_name`, name)
    output(`${file}_profile_uuid`, profile.attributes.uuid)
  }
}

async function cleanup(dir) {
  for (const [file, path, what] of [
    ['profile-id', '/profiles/', 'profile'],
    ['cert-id', '/certificates/', 'certificate'],
  ]) {
    let ids
    try {
      ids = readFileSync(join(dir, file), 'utf8').split(/\s+/).filter(Boolean)
    } catch {
      continue
    }
    for (const id of ids) {
      try {
        await api('DELETE', `${path}${id}`)
        console.log(`Removed ${what} ${id}`)
      } catch (e) {
        console.log(`::warning::Couldn't remove ${what} ${id}: ${e.message}`)
      }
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
