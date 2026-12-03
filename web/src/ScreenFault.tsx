import { Component, type ReactNode } from 'react'
import { reportFault } from './errors.ts'

/**
 * The safety net round each screen (audit of 3 December 2026, R3). A fault
 * while a screen draws used to take the whole app with it: React lets go of
 * everything, and the person was left with a blank page and no way round,
 * as with the product pages of 1.248.1. Now the fault stays in the screen:
 * the bar and the menu stay, so every other screen is a press away, and the
 * screen's place says what happened and what to do, in the words of an
 * error that says where, what and what next (the design system's rule 18).
 *
 * It lets go of the fault when the address changes, so moving to another
 * screen shows that screen and coming back tries this one again. The fault
 * is reported like any other (errors.ts), since a boundary that catches it
 * keeps it from the reporter's own listener.
 */
interface Props {
  /** The address the screen is drawn for: a change of it is a move, and tries again. */
  at: string
  children: ReactNode
}

interface State {
  failed?: unknown
  at: string
}

export class ScreenFault extends Component<Props, State> {
  state: State = { at: this.props.at }

  static getDerivedStateFromError(failed: unknown): Partial<State> {
    return { failed }
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.at === state.at ? null : { failed: undefined, at: props.at }
  }

  componentDidCatch(err: unknown) {
    reportFault(err instanceof Error ? err : new Error(String(err)))
  }

  private again = () => this.setState({ failed: undefined })

  render() {
    const { failed } = this.state
    if (failed === undefined) return this.props.children
    const said = failed instanceof Error ? failed.message : String(failed)
    return (
      <div className="app">
        <section className="card attention screen-fault" role="alert">
          <h1>This screen couldn't be shown</h1>
          <p>Something went wrong while it was being drawn. Nothing you saved is lost, and the rest of the app still works.</p>
          <div className="actions">
            <button type="button" className="primary" onClick={this.again}>
              Try again
            </button>
            <button type="button" onClick={() => location.reload()}>
              Reload the app
            </button>
          </div>
          {said && (
            <details>
              <summary>What the app said</summary>
              <p className="hint">{said}</p>
            </details>
          )}
        </section>
      </div>
    )
  }
}
