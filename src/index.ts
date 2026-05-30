export {
  Session,
  diffText,
  replayTrace,
  type LaunchOptions,
  type TextOptions,
  type Key,
  type SnapshotScope,
  type TerminalProfileName,
  type MousePosition,
  type MouseOptions,
  type MouseModifiers,
  type MouseButton,
  type Rect,
  type TextMatch,
  type TerminalState,
  type TraceEvent,
  type SessionTrace,
} from './session.js'

import { Session, type LaunchOptions } from './session.js'

export async function launchTerminal(
  options: LaunchOptions & { waitForData?: boolean; waitForDataTimeout?: number },
): Promise<Session> {
  const session = new Session(options)
  if (options.waitForData !== false) {
    await session.waitForData({ timeout: options.waitForDataTimeout ?? 5000 })
    await session.waitIdle()
  }
  return session
}
