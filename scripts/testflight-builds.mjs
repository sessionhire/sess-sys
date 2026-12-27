#!/usr/bin/env node
/**
 * How the last few iPhone builds stand with Apple (ADR 0259): whether each is processed, and can be tested. An upload that
 * worked can still be held or turned down afterwards. It only reads, with the key in the repository's secrets (ASC_KEY_ID,
 * ASC_ISSUER_ID, ASC_KEY_P8), and prints only versions, dates and Apple's words for the state. Kept out of app/, where a
 * change would send both phone apps out again.
 */
import { createSign } from 'node:crypto'

const { ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8 } = process.env
if (!ASC_KEY_ID || !ASC_ISSUER_ID || !ASC_KEY_P8) throw new Error('ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8 must all be set.')

const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const claim = `${part({ alg: 'ES256', kid: ASC_KEY_ID, typ: 'JWT' })}.${part({ iss: ASC_ISSUER_ID, iat: now, exp: now + 300, aud: 'appstoreconnect-v1' })}`
const signature = createSign('SHA256').update(claim).sign({ key: ASC_KEY_P8.replace(/\\n/g, '\n'), dsaEncoding: 'ieee-p1363' }).toString('base64url')

async function get(path) {
  const res = await fetch(`https://api.appstoreconnect.apple.com/v1${path}`, { headers: { authorization: `Bearer ${claim}.${signature}` } })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${path.split('?')[0]}: ${res.status} ${(json.errors ?? []).map((e) => e.detail).join('; ')}`)
  return json
}

const app = (await get('/apps?filter[bundleId]=com.sessionhire.app&limit=1')).data[0]
const got = await get(`/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=5&include=buildBetaDetail,preReleaseVersion`)
const also = (build, name) => got.included?.find((i) => i.type === build.relationships[name]?.data?.type && i.id === build.relationships[name].data.id)?.attributes
for (const b of got.data) {
  const { version, uploadedDate, processingState, expired } = b.attributes
  const testing = also(b, 'buildBetaDetail')?.internalBuildState
  console.log(`${also(b, 'preReleaseVersion')?.version} (${version}), uploaded ${uploadedDate}: ${processingState}, testing: ${testing}${expired ? ', expired' : ''}`)
}
