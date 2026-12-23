import { overTheApp } from './native.ts'
import { serverUrl } from './server.ts'

/**
 * How we look after people's details (ADR 0308), one press from where someone signs in and from You. It's the server's own
 * page, open to anyone, which the stores, the Apply page and crew's own pages link to as well.
 */
export const PrivacyLink = () => (
  <a href={serverUrl('/privacy')} target="_blank" rel="noopener" onClick={overTheApp}>
    How we look after your details
  </a>
)
