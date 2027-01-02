import { randomBytes } from 'node:crypto'
import type { Queryable } from '../db.ts'

/**
 * A piece of Claude's work taken by one server at a time (audit of 1 January 2027): a thread of the operations mailbox
 * being read, or a morning's to-do list being made.
 *
 * During a deploy the server going and the one coming run side by side for a while, each on its own timer. Every other
 * sender writes down that the work is its own before it starts (day-cards.ts, send-once.ts); these two only looked
 * after themselves inside one server, so both could read one new enquiry: two jobs, two draft quotes, and Claude asked
 * twice.
 *
 * A claim lasts a while and goes when the work is done. One whose server was stopped part way lapses by itself, and
 * whoever takes it next is told what had been made under it (a new enquiry's job), so that is carried on with and
 * never made a second time.
 */
export class Work {
  /** This server's own name on what it holds: nobody reads it. */
  private readonly holder = randomBytes(9).toString('base64url')

  constructor(
    private readonly q: Queryable,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Takes the work for this long, if nobody else holds it. What an earlier try had made under it, or undefined when
   * another server has it now.
   */
  async take(id: string, forMs: number): Promise<{ made: string | null } | undefined> {
    const now = this.now()
    const { rows } = await this.q.query<{ made: string | null }>(
      `INSERT INTO assistant_work (id, holder, until) VALUES ($1, $2, $3)
       ON CONFLICT (id) DO UPDATE SET holder = $2, until = $3 WHERE assistant_work.until <= $4 OR assistant_work.holder = $2
       RETURNING made`,
      [id, this.holder, new Date(now.getTime() + forMs), now],
    )
    return rows[0]
  }

  /** What has been made under it so far, for whoever takes it up should this server stop here. */
  async made(id: string, made: string): Promise<void> {
    await this.q.query('UPDATE assistant_work SET made = $2 WHERE id = $1 AND holder = $3', [id, made, this.holder])
  }

  /** Done: nothing of it is kept. */
  async done(id: string): Promise<void> {
    await this.q.query('DELETE FROM assistant_work WHERE id = $1 AND holder = $2', [id, this.holder])
  }

  /** Not done, and not for a stopped server: open to the next try at once, with what it made still written down. */
  async left(id: string): Promise<void> {
    await this.q.query('UPDATE assistant_work SET until = $3 WHERE id = $1 AND holder = $2', [id, this.holder, this.now()])
  }

  /** What nobody came back for in a month goes. */
  async tidy(): Promise<void> {
    await this.q.query(`DELETE FROM assistant_work WHERE until < $1::timestamptz - interval '30 days'`, [this.now()])
  }
}
