import { FILE_TYPES, type FileType } from '@sh/shared'
import type { FastifyReply } from 'fastify'
import { isGlb } from './venue-file.ts'

/**
 * A file on its way out: downloaded, never shown in the page that asked,
 * as the type its bytes say it is, with nothing a browser could guess
 * from, and its name made safe ("Pádraig Kenny - IPAF card.pdf", and the
 * same without the fada for browsers that want plain letters). Should a
 * browser show it anyway, the policy lets it load and run nothing, as if
 * from another site: a PDF or a photo can carry a web page after its
 * first bytes.
 */
export function sendFile(reply: FastifyReply, data: Buffer, type: FileType, called: string) {
  // A model kept as itself (ADR 0334) is a GLB by name too, so whatever opens one opens it.
  const model = type === 'venue' && isGlb(data)
  const name = model ? called.replace(/\.venue\.json$/, '.glb') : called
  const plain = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7e]|["\\]/g, '_')
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return reply
    .type(model ? 'model/gltf-binary' : FILE_TYPES[type].mime)
    .header('content-disposition', `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`)
    .header('x-content-type-options', 'nosniff')
    .header('content-security-policy', "default-src 'none'; sandbox; frame-ancestors 'none'")
    .header('cache-control', 'no-store')
    .send(data)
}
