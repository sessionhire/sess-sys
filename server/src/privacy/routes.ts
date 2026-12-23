import type { FastifyInstance } from 'fastify'
import type { Db } from '../db.ts'
import { renderPrivacy } from './page.ts'
import { privacyFacts, type PrivacySetUp } from './services.ts'

/** How we look after people's details (ADRs 0193, 0308), for anyone, with no sign-in: read afresh each time, as it says what's switched on now. */
export function registerPrivacy(app: FastifyInstance, db: Db, set: PrivacySetUp) {
  app.get('/privacy', async (_req, reply) =>
    reply
      .header('cache-control', 'no-cache')
      .type('text/html')
      .send(renderPrivacy(await privacyFacts(db.reads, set)))
  )
}
