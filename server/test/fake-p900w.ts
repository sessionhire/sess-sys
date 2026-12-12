import { createServer, type AddressInfo, type Server, type Socket } from 'node:net'

/**
 * A pretend Brother PT-P900W on the network (ADR 0277, 0278), keeping to its
 * raster reference: it answers ESC i S with its 32-byte status, reads a job
 * as the printer would (nulls, initialise, then per label its commands and
 * raster lines up to a print), and says "printed" after each label.
 */
export class FakeP900w {
  /** Every byte it has been sent. */
  readonly got: number[] = []
  /** Labels printed, each as its count of raster lines. */
  readonly printed: number[] = []
  /** The cassette in it: width in mm as its status gives it, and kind (0x11 a 2:1 tube, 0x01 tape, 0 none). */
  media = { width: 9, kind: 0x11 }
  /** How many labels are left on the cassette, when it's to run out part way: the next one after stops with "end of media". */
  left = Infinity
  private srv: Server
  private sockets = new Set<Socket>()
  port = 0

  constructor() {
    this.srv = createServer((socket) => {
      this.sockets.add(socket)
      socket.on('close', () => this.sockets.delete(socket))
      let kept: number[] = []
      let lines = 0
      socket.on('data', (chunk) => {
        this.got.push(...chunk)
        kept.push(...chunk)
        // Read as far as whole commands go; keep any half command for the next chunk.
        let i = 0
        const need = (n: number) => i + n <= kept.length
        for (;;) {
          if (!need(1)) break
          const b = kept[i]!
          if (b === 0x00) i++
          else if (b === 0x1b) {
            if (!need(2)) break
            if (kept[i + 1] === 0x40) i += 2
            else if (kept[i + 1] === 0x69) {
              if (!need(3)) break
              const c = kept[i + 2]!
              const size = c === 0x53 ? 3 : c === 0x7a ? 13 : c === 0x64 ? 5 : 4
              if (!need(size)) break
              if (c === 0x53) socket.write(this.status(0x00))
              if (c === 0x7a) lines = 0
              i += size
            } else i += 2
          } else if (b === 0x4d) {
            if (!need(2)) break
            i += 2
          } else if (b === 0x5a) {
            lines++
            i++
          } else if (b === 0x47) {
            if (!need(3)) break
            const n = kept[i + 1]! | (kept[i + 2]! << 8)
            if (!need(3 + n)) break
            lines++
            i += 3 + n
          } else if (b === 0x0c || b === 0x1a) {
            if (this.printed.length >= this.left) socket.write(this.status(0x02, 0x02))
            else {
              this.printed.push(lines)
              socket.write(this.status(0x01))
            }
            i++
          } else i++
        }
        kept = kept.slice(i)
      })
    })
  }

  /** Its status: 0 an answer, 1 printing done, 2 an error, with the first error byte (02h the cassette ran out). */
  status(type: number, error = 0): Buffer {
    const s = Buffer.alloc(32)
    s.set([0x80, 0x20, 0x42, 0x30, 0x6f])
    s[8] = error
    s[10] = this.media.width
    s[11] = this.media.kind
    s[18] = type
    return s
  }

  listen(): Promise<this> {
    return new Promise((resolve) =>
      this.srv.listen(0, '127.0.0.1', () => {
        this.port = (this.srv.address() as AddressInfo).port
        resolve(this)
      })
    )
  }

  get address() {
    return `127.0.0.1:${this.port}`
  }

  close() {
    for (const s of this.sockets) s.destroy()
    this.srv.close()
  }
}
