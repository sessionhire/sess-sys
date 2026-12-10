import { afterEach, describe, expect, it } from 'vitest'
import { androidFingerprints } from '../src/app-links.ts'
import { server } from './people.ts'

/** Links to the app's address open the phone app (ADR 0271): the two files a phone's maker reads to allow it. */

const MARK = '14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5'

describe('links that open the phone app (ADR 0271)', () => {
  afterEach(() => {
    delete process.env.ANDROID_APP_FINGERPRINTS
  })

  it('tells Apple which links are the iPhone app’s, with no sign-in', async () => {
    const { app } = await server()
    const res = await app.inject({ url: '/.well-known/apple-app-site-association' })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('application/json')
    const [detail] = res.json().applinks.details
    expect(detail.appIDs).toEqual(['URPQ9675K6.com.sessionhire.app'])
    // The app itself and a freelancer's page; their calendar feed stays with the calendar that asked.
    expect(detail.components).toEqual([{ '/': '/f/*/calendar.ics', exclude: true }, { '/': '/f/*' }, { '/': '/' }])
  })

  it('tells Android of the app only once its signing marks are set', async () => {
    const { app } = await server()
    const none = await app.inject({ url: '/.well-known/assetlinks.json' })
    expect(none.statusCode).toBe(200)
    expect(none.json()).toEqual([])

    process.env.ANDROID_APP_FINGERPRINTS = ` ${MARK.toLowerCase()}, not a mark `
    const res = await app.inject({ url: '/.well-known/assetlinks.json' })
    expect(res.headers['content-type']).toContain('application/json')
    expect(res.json()).toEqual([
      { relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.sessionhire.app', sha256_cert_fingerprints: [MARK] } },
    ])
  })

  it('reads several marks and drops what is not one', () => {
    expect(androidFingerprints(`${MARK},${MARK.replace('14', 'AB')},abc`)).toEqual([MARK, MARK.replace('14', 'AB')])
    expect(androidFingerprints(undefined)).toEqual([])
  })
})
