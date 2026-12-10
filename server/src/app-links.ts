import type { FastifyInstance } from 'fastify'

/**
 * Links to this address open the phone app rather than a browser (ADR 0271). A phone only hands a link to an app when
 * the address itself says the app may have it, in a file at a fixed place that the phone's maker fetches: Apple's as
 * the app is installed, Google's when it is installed and from time to time after. Both are public and name no one.
 *
 * Which links: the app itself (the address alone, with the screen after the #) and a freelancer's own page. A client's
 * quote, the Apply and privacy pages, calendar feeds and the API stay with the browser, or whatever asked for them.
 */

/** Apple's name for the iPhone app: the team, then the app. */
const IPHONE_APP = 'URPQ9675K6.com.sessionhire.app'
const ANDROID_APP = 'com.sessionhire.app'

const APPLE = {
  applinks: {
    details: [
      {
        appIDs: [IPHONE_APP],
        components: [{ '/': '/f/*/calendar.ics', exclude: true }, { '/': '/f/*' }, { '/': '/' }],
      },
    ],
  },
}

/**
 * The marks of the certificates the Android app is signed with (SHA-256, as Play Console › App integrity shows them),
 * from ANDROID_APP_FINGERPRINTS, several with commas between. They are not secrets: every copy of the app carries its
 * own. With none set, Android is told of no app, and links open in the browser as before.
 */
export function androidFingerprints(given = process.env.ANDROID_APP_FINGERPRINTS): string[] {
  return (given ?? '')
    .split(',')
    .map((one) => one.trim().toUpperCase())
    .filter((one) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(one))
}

export function registerAppLinks(app: FastifyInstance) {
  // Apple asks for it with no ending, and takes it only as JSON.
  app.get('/.well-known/apple-app-site-association', async (_req, reply) => reply.header('cache-control', 'public, max-age=3600').type('application/json').send(APPLE))

  app.get('/.well-known/assetlinks.json', async (_req, reply) => {
    const marks = androidFingerprints()
    return reply
      .header('cache-control', 'public, max-age=3600')
      .type('application/json')
      .send(
        marks.length
          ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: ANDROID_APP, sha256_cert_fingerprints: marks } }]
          : []
      )
  })
}
