import { PersistentTerminal, StyleFlags, type TerminalData, ptyToText } from 'ghostty-opentui'
import { spawn, type IPty } from 'tuistory/pty'
import fs from 'node:fs'
import path from 'node:path'

export interface LaunchOptions {
  command: string
  args?: string[]
  cols?: number
  rows?: number
  cwd?: string
  env?: Record<string, string | undefined>
  /** If true, include cursor marker in text snapshots. Default: false */
  showCursor?: boolean
  /** Human-readable command string for display (e.g. "pnpm dev"). Falls back to command + args. */
  label?: string
  /** Terminal capability/environment profile presented to the child process. */
  terminalProfile?: TerminalProfileName
}

export type SnapshotScope = 'all' | 'viewport' | 'scrollback'
export type TerminalProfileName = 'xterm-truecolor' | 'ghostty' | 'kitty' | 'wezterm' | 'iterm2' | 'tmux' | 'legacy-ansi'
export type MouseButton = 'left' | 'middle' | 'right'

export interface MousePosition { x: number; y: number }
export interface MouseModifiers { shift?: boolean; alt?: boolean; ctrl?: boolean }
export interface MouseOptions extends MouseModifiers { button?: MouseButton; clickCount?: number }
export interface Rect { x: number; y: number; width: number; height: number }
export interface TextMatch {
  text: string
  x: number
  y: number
  endX: number
  scope: SnapshotScope
  inViewport: boolean
  screenY: number | null
  styles: Array<{ text: string; fg: string | null; bg: string | null; flags: number; width: number }>
}

export interface FindTextOptions {
  scope?: SnapshotScope
  rect?: Rect
}

export interface TerminalTransition {
  type: string
  timestamp: number
  value?: string | boolean
}

export interface TerminalState {
  cols: number
  rows: number
  cursor: { x: number; y: number; visible: boolean; style: TerminalData['cursorStyle'] }
  totalLines: number
  viewportLines: number
  scrollbackLines: number
  activeScreen: 'primary' | 'alternate' | 'unknown'
  mouseTracking: 'off' | 'click' | 'drag' | 'move' | 'unknown'
  sgrMouse: boolean | null
  pixelMouse: boolean | null
  bracketedPaste: boolean | null
  focusReporting: boolean | null
  synchronizedOutput: boolean | null
  title: string | null
  osc52Writes: string[]
  hyperlinksSeen: number
  notificationsSeen: number
  transitions: TerminalTransition[]
  dead: boolean
  exitInfo: { exitCode: number; signal: number } | null
  terminalProfile: TerminalProfileName
}

export interface TraceEvent {
  sequence: number
  timestamp: number
  type: 'start' | 'pty-output' | 'write-raw' | 'type' | 'key' | 'mouse' | 'paste' | 'focus' | 'resize' | 'signal' | 'snapshot' | 'terminal-transition' | 'exit'
  data?: string
  metadata?: Record<string, unknown>
}

export interface SessionTrace {
  version: 1
  startedAt: number
  command: string
  cwd: string
  cols: number
  rows: number
  profile: TerminalProfileName
  events: TraceEvent[]
  finalState: TerminalState
}

interface TerminalProfile {
  env: Record<string, string>
  synchronizedOutput: boolean
  kittyKeyboard: boolean
  pixelMouse: boolean
  emojiWidth: boolean
  clipboard: boolean
  identity: string
  foreground?: string
  background?: string
}

const TERMINAL_PROFILES: Record<TerminalProfileName, TerminalProfile> = {
  'xterm-truecolor': { env: { TERM: 'xterm-truecolor', COLORTERM: 'truecolor' }, synchronizedOutput: false, kittyKeyboard: false, pixelMouse: false, emojiWidth: false, clipboard: false, identity: 'xterm' },
  ghostty: { env: { TERM: 'xterm-ghostty', TERM_PROGRAM: 'ghostty', COLORTERM: 'truecolor' }, synchronizedOutput: true, kittyKeyboard: true, pixelMouse: true, emojiWidth: true, clipboard: true, identity: 'ghostty 1.1.0', foreground: 'rgb:eeee/eeee/eeee', background: 'rgb:1111/1111/1111' },
  kitty: { env: { TERM: 'xterm-kitty', TERM_PROGRAM: 'kitty', COLORTERM: 'truecolor' }, synchronizedOutput: true, kittyKeyboard: true, pixelMouse: true, emojiWidth: true, clipboard: true, identity: 'kitty(0.40.0)' },
  wezterm: { env: { TERM: 'xterm-256color', TERM_PROGRAM: 'WezTerm', COLORTERM: 'truecolor' }, synchronizedOutput: true, kittyKeyboard: true, pixelMouse: true, emojiWidth: false, clipboard: true, identity: 'WezTerm 20240203' },
  iterm2: { env: { TERM: 'xterm-256color', TERM_PROGRAM: 'iTerm.app', COLORTERM: 'truecolor' }, synchronizedOutput: true, kittyKeyboard: false, pixelMouse: false, emojiWidth: false, clipboard: true, identity: 'iTerm2 3.5' },
  tmux: { env: { TERM: 'tmux-256color', TMUX: '/tmp/tuistory-tmux,1,0', COLORTERM: 'truecolor' }, synchronizedOutput: false, kittyKeyboard: false, pixelMouse: false, emojiWidth: false, clipboard: false, identity: 'tmux' },
  'legacy-ansi': { env: { TERM: 'vt100' }, synchronizedOutput: false, kittyKeyboard: false, pixelMouse: false, emojiWidth: false, clipboard: false, identity: 'VT100' },
}

function sanitizeTermcastDbSuffix(suffix: string): string {
  return suffix.replace(/[^a-zA-Z0-9_-]/g, '_')
}

function getTermcastDbArtifactPaths(options: {
  cwd: string
  suffix: string
}): string[] {
  const sanitizedSuffix = sanitizeTermcastDbSuffix(options.suffix)
  const basePath = path.join(
    options.cwd,
    '.termcast-bundle',
    `data-${sanitizedSuffix}.db`,
  )
  return [basePath, `${basePath}-shm`, `${basePath}-wal`]
}

export interface TextOptions {
  only?: {
    bold?: boolean
    italic?: boolean
    underline?: boolean
    foreground?: string
    background?: string
  }
  waitFor?: (text: string) => boolean
  timeout?: number
  /** If true, trim trailing whitespace/empty lines. Default: false */
  trimEnd?: boolean
  /** If true, return text immediately without waiting for idle. Useful for capturing intermediate frames. */
  immediate?: boolean
  /** Override session-level cursor visibility for this snapshot call. */
  showCursor?: boolean
  /** Which part of the emulated terminal to inspect. Existing behavior is `all`. */
  scope?: SnapshotScope
}

/** Unicode character used to indicate cursor position in snapshots. */
export const CURSOR_CHAR = '█'

// Define key arrays as const to derive types from them
const LETTERS = [
  'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j',
  'k', 'l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't',
  'u', 'v', 'w', 'x', 'y', 'z',
] as const

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const

const SPECIAL_KEYS = [
  'enter', 'return', 'esc', 'escape', 'tab', 'space', 'backspace', 'delete',
  'insert', 'up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown',
  'clear', 'linefeed', 'f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8', 'f9',
  'f10', 'f11', 'f12',
] as const

const MODIFIERS = ['ctrl', 'alt', 'shift', 'meta'] as const

const PUNCTUATION = [
  '-', '=', '[', ']', '\\', ';', "'", ',', '.', '/', '`',
  '!', '@', '#', '$', '%', '^', '&', '*', '(', ')', '_', '+',
  '{', '}', '|', ':', '"', '<', '>', '?', '~',
] as const

// Derive types from arrays
type Letter = typeof LETTERS[number]
type Digit = typeof DIGITS[number]
type SpecialKey = typeof SPECIAL_KEYS[number]
type Modifier = typeof MODIFIERS[number]
type Punctuation = typeof PUNCTUATION[number]

export type Key = SpecialKey | Modifier | Letter | Digit | Punctuation

// Build VALID_KEYS set from the arrays (always in sync with types)
export const VALID_KEYS = new Set<string>([
  ...LETTERS,
  ...DIGITS,
  ...SPECIAL_KEYS,
  ...MODIFIERS,
  ...PUNCTUATION,
])

export function isValidKey(key: string): key is Key {
  return VALID_KEYS.has(key.toLowerCase())
}

const CSI_U_KEYCODES: Record<string, number> = {
  enter: 13,
  return: 13,
  tab: 9,
  backspace: 127,
  escape: 27,
  esc: 27,
}

const KEY_CODES: Record<string, string> = {
  enter: '\r',
  return: '\r',
  esc: '\x1b',
  escape: '\x1b',
  tab: '\t',
  space: ' ',
  backspace: '\x7f',
  delete: '\x1b[3~',
  insert: '\x1b[2~',
  up: '\x1b[A',
  down: '\x1b[B',
  left: '\x1b[D',
  right: '\x1b[C',
  home: '\x1b[H',
  end: '\x1b[F',
  pageup: '\x1b[5~',
  pagedown: '\x1b[6~',
  clear: '\x1b[E',
  linefeed: '\n',
  f1: '\x1bOP',
  f2: '\x1bOQ',
  f3: '\x1bOR',
  f4: '\x1bOS',
  f5: '\x1b[15~',
  f6: '\x1b[17~',
  f7: '\x1b[18~',
  f8: '\x1b[19~',
  f9: '\x1b[20~',
  f10: '\x1b[21~',
  f11: '\x1b[23~',
  f12: '\x1b[24~',
}

const CTRL_CODES: Record<string, string> = {
  a: '\x01',
  b: '\x02',
  c: '\x03',
  d: '\x04',
  e: '\x05',
  f: '\x06',
  g: '\x07',
  h: '\x08',
  i: '\x09',
  j: '\x0a',
  k: '\x0b',
  l: '\x0c',
  m: '\x0d',
  n: '\x0e',
  o: '\x0f',
  p: '\x10',
  q: '\x11',
  r: '\x12',
  s: '\x13',
  t: '\x14',
  u: '\x15',
  v: '\x16',
  w: '\x17',
  x: '\x18',
  y: '\x19',
  z: '\x1a',
}

export class Session {
  private pty: IPty
  private term: PersistentTerminal
  private cols: number
  private rows: number
  private sessionCwd: string
  private sessionCommand: string
  private generatedTermcastDbSuffix?: string
  private idleResolvers: Array<() => void> = []
  private idleTimer?: ReturnType<typeof setTimeout>
  private hasReceivedData = false
  private dataResolvers: Array<() => void> = []
  private closed = false
  private showCursor: boolean
  private readonly terminalProfile: TerminalProfileName
  private protocolTail = ''
  private protocol = {
    activeScreen: 'primary' as 'primary' | 'alternate' | 'unknown',
    mouseTracking: 'off' as 'off' | 'click' | 'drag' | 'move' | 'unknown',
    sgrMouse: false as boolean | null,
    pixelMouse: false as boolean | null,
    bracketedPaste: false as boolean | null,
    focusReporting: false as boolean | null,
    synchronizedOutput: false as boolean | null,
    title: null as string | null,
    osc52Writes: [] as string[],
    hyperlinksSeen: 0,
    notificationsSeen: 0,
    transitions: [] as TerminalTransition[],
  }
  private virtualClipboardText = ''
  private traceRecording = false
  private traceEvents: TraceEvent[] = []
  private nextTraceSequence = 1
  // Original env options passed at launch (not the full process.env merge).
  // Stored so restart can faithfully recreate the session.
  private sessionEnv: Record<string, string | undefined>
  // Multiple simultaneous subscribers for attach clients (and future grid view).
  // Each subscriber receives raw PTY data chunks independently.
  private dataSubscribers: Set<(data: string) => void> = new Set()

  // Output buffering for `read()` — accumulates raw PTY data so callers can
  // retrieve new output since their last read, like a streaming log.
  private outputChunks: string[] = []
  private outputTotalChars = 0
  private outputReadIndex = 0  // index into outputChunks up to which read() has consumed
  private readonly maxOutputChars = 1_000_000 // ~1M character ring buffer cap
  /** Exit info from the PTY process, null if still running. */
  private dead = false
  exitInfo: { exitCode: number; signal: number } | null = null
  /** Timestamp (ms) when the PTY process exited, used for stale session eviction. */
  exitedAt: number | null = null
  /** Timestamp (ms) when the session was created. */
  readonly startedAt: number = Date.now()
  private exitListeners: Array<(info: { exitCode: number; signal: number }) => void> = []

  constructor(options: LaunchOptions) {
    this.cols = options.cols ?? 120
    this.rows = options.rows ?? 36
    this.showCursor = options.showCursor ?? false
    this.terminalProfile = options.terminalProfile ?? 'xterm-truecolor'
    this.sessionCwd = options.cwd ?? process.cwd()
    this.sessionCommand = options.label ?? [options.command, ...(options.args ?? [])].join(' ')
    this.sessionEnv = options.env ?? {}

    this.term = new PersistentTerminal({
      cols: this.cols,
      rows: this.rows,
    })

    const providedTermcastDbSuffix = options.env?.TERMCAST_DB_SUFFIX
    const termcastDbSuffix =
      providedTermcastDbSuffix ||
      `tuistory-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    if (!providedTermcastDbSuffix) {
      this.generatedTermcastDbSuffix = termcastDbSuffix
    }

    const profile = TERMINAL_PROFILES[this.terminalProfile]
    const env = {
      ...process.env,
      ...options.env,
      ...profile.env,
      TERMCAST_DB_SUFFIX: termcastDbSuffix,
    }

    this.pty = spawn(options.command, options.args ?? [], {
      cols: this.cols,
      rows: this.rows,
      cwd: this.sessionCwd,
      env,
    })

    this.pty.onData((data) => {
      if (this.closed) return
      this.term.feed(data)
      this.trackTerminalProtocol(data)
      this.recordTrace('pty-output', data)

      // Accumulate raw output for read() — drop oldest chunks when over cap
      this.outputChunks.push(data)
      this.outputTotalChars += data.length
      while (this.outputTotalChars > this.maxOutputChars && this.outputChunks.length > 1) {
        const dropped = this.outputChunks.shift()!
        this.outputTotalChars -= dropped.length
        // Adjust read cursor if it pointed into dropped chunks
        if (this.outputReadIndex > 0) {
          this.outputReadIndex--
        }
      }

      // Notify attach subscribers (raw PTY data forwarding)
      for (const sub of this.dataSubscribers) {
        sub(data)
      }

      if (!this.hasReceivedData) {
        this.hasReceivedData = true
        const dataResolvers = this.dataResolvers.splice(0)
        dataResolvers.forEach((fn) => fn())
      }
      clearTimeout(this.idleTimer)
      // Wait for content to stabilize after last data
      // TUI apps do multiple writes during render, so we need to wait until
      // no more data arrives for a period of time
      this.idleTimer = setTimeout(() => {
        if (this.closed) return
        const resolvers = this.idleResolvers.splice(0)
        resolvers.forEach((fn) => {
          fn()
        })
      }, 200) // Wait 200ms after last data for content to stabilize
    })

    // When the PTY child process exits, mark session as dead and resolve all
    // pending waiters so they don't hang forever. The session can still be
    // read (snapshot) but writes will fail with a clear error.
    this.pty.onExit((info) => {
      if (this.closed) return
      this.dead = true
      this.exitInfo = info
      this.exitedAt = Date.now()
      this.recordTrace('exit', undefined, info)
      this.drainResolvers()
      // Notify external listeners (e.g. the daemon for logging/cleanup)
      const listeners = this.exitListeners.splice(0)
      listeners.forEach((fn) => fn(info))
    })
  }

  /** Whether the PTY process has exited (session is dead but not yet closed). */
  get isDead(): boolean {
    return this.dead
  }

  get currentCols(): number {
    return this.cols
  }

  get currentRows(): number {
    return this.rows
  }

  get currentCwd(): string {
    return this.sessionCwd
  }

  get currentCommand(): string {
    return this.sessionCommand
  }

  get currentEnv(): Record<string, string | undefined> {
    return this.sessionEnv
  }

  get currentTerminalProfile(): TerminalProfileName {
    return this.terminalProfile
  }

  private recordTrace(type: TraceEvent['type'], data?: string, metadata?: Record<string, unknown>): void {
    if (!this.traceRecording && type !== 'start') return
    this.traceEvents.push({ sequence: this.nextTraceSequence++, timestamp: Date.now(), type, ...(data === undefined ? {} : { data }), ...(metadata ? { metadata } : {}) })
  }

  private transition(type: string, value?: string | boolean): void {
    const item: TerminalTransition = { type, timestamp: Date.now(), ...(value === undefined ? {} : { value }) }
    this.protocol.transitions.push(item)
    this.recordTrace('terminal-transition', undefined, item as unknown as Record<string, unknown>)
  }

  private trackTerminalProtocol(data: string): void {
    const combined = this.protocolTail + data
    const priorLength = this.protocolTail.length
    const modes = /\x1b\[\?(47|1000|1002|1003|1004|1006|1016|1047|1049|2004|2026)([hl])/g
    for (const match of combined.matchAll(modes)) {
      if ((match.index ?? 0) + match[0].length <= priorLength) continue
      const mode = match[1]
      const enabled = match[2] === 'h'
      switch (mode) {
        case '47': case '1047': case '1049':
          this.protocol.activeScreen = enabled ? 'alternate' : 'primary'
          this.transition(enabled ? 'alternate-screen-enter' : 'alternate-screen-exit', enabled)
          break
        case '1000':
          this.protocol.mouseTracking = enabled ? 'click' : 'off'
          this.transition('mouse-click-tracking', enabled)
          break
        case '1002':
          this.protocol.mouseTracking = enabled ? 'drag' : 'off'
          this.transition('mouse-drag-tracking', enabled)
          break
        case '1003':
          this.protocol.mouseTracking = enabled ? 'move' : 'off'
          this.transition('mouse-move-tracking', enabled)
          break
        case '1004':
          this.protocol.focusReporting = enabled
          this.transition('focus-reporting', enabled)
          break
        case '1006':
          this.protocol.sgrMouse = enabled
          this.transition('sgr-mouse', enabled)
          break
        case '1016':
          this.protocol.pixelMouse = enabled
          this.transition('pixel-mouse', enabled)
          break
        case '2004':
          this.protocol.bracketedPaste = enabled
          this.transition('bracketed-paste', enabled)
          break
        case '2026':
          this.protocol.synchronizedOutput = enabled
          this.transition('synchronized-output', enabled)
          break
      }
    }

    for (const title of combined.matchAll(/\x1b\](?:0|2);([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) {
      if ((title.index ?? 0) + title[0].length <= priorLength) continue
      if (title[1] !== this.protocol.title) {
        this.protocol.title = title[1]
        this.transition('title', title[1])
      }
    }
    for (const clip of combined.matchAll(/\x1b\]52;[^;]*;([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) {
      if ((clip.index ?? 0) + clip[0].length <= priorLength) continue
      this.protocol.osc52Writes.push(clip[1])
      this.transition('osc52-write', clip[1])
    }
    const links = [...combined.matchAll(/\x1b\]8;;[^\x07\x1b]+(?:\x07|\x1b\\)/g)].filter((match) => (match.index ?? 0) + match[0].length > priorLength).length
    if (links > 0) this.protocol.hyperlinksSeen += links
    const notifications = [...combined.matchAll(/\x1b\](?:9|99|777);[^\x07\x1b]*(?:\x07|\x1b\\)/g)].filter((match) => (match.index ?? 0) + match[0].length > priorLength).length
    if (notifications > 0) this.protocol.notificationsSeen += notifications

    this.respondToCapabilityQueries(data)
    this.protocolTail = combined.slice(-256)
  }

  private respondToCapabilityQueries(data: string): void {
    const profile = TERMINAL_PROFILES[this.terminalProfile]
    const replies: string[] = []
    if (data.includes('\x1b[?2026$p')) replies.push(`\x1b[?2026;${profile.synchronizedOutput ? 1 : 2}$y`)
    if (data.includes('\x1b[?2027$p')) replies.push(`\x1b[?2027;${profile.emojiWidth ? 1 : 2}$y`)
    if (data.includes('\x1b[?1016$p')) replies.push(`\x1b[?1016;${profile.pixelMouse ? 1 : 2}$y`)
    if (data.includes('\x1b[?u') && profile.kittyKeyboard) replies.push('\x1b[?1u')
    if (data.includes('\x1b[>0q')) replies.push(`\x1bP>|${profile.identity}\x1b\\`)
    if (data.includes('\x1bP+q4d73\x1b\\')) replies.push(`\x1bP${profile.clipboard ? '1' : '0'}+r4d73\x1b\\`)
    if (data.includes('\x1b]10;?\x07') && profile.foreground) replies.push(`\x1b]10;${profile.foreground}\x07`)
    if (data.includes('\x1b]11;?\x07') && profile.background) replies.push(`\x1b]11;${profile.background}\x07`)
    if (replies.length > 0 && !this.dead && !this.closed) {
      const response = replies.join('')
      this.pty.write(response)
      this.recordTrace('write-raw', response, { source: 'terminal-profile-response', profile: this.terminalProfile })
    }
  }

  /**
   * Subscribe to raw PTY data chunks. Returns an unsubscribe function.
   * Multiple subscribers are supported (for attach clients, future grid view).
   */
  subscribe(callback: (data: string) => void): () => void {
    this.dataSubscribers.add(callback)
    return () => { this.dataSubscribers.delete(callback) }
  }

  /**
   * Kill the PTY process (SIGTERM) without closing/destroying the session.
   * Used by attach "kill" action to stop the process while keeping session metadata.
   */
  killProcess(): void {
    if (!this.dead) {
      this.pty.kill()
    }
  }

  /** Register a callback for when the PTY process exits. Fires immediately if already dead. */
  onExit(callback: (info: { exitCode: number; signal: number }) => void): void {
    if (this.exitInfo) {
      callback(this.exitInfo)
      return
    }
    this.exitListeners.push(callback)
  }

  /** Wait for the PTY process to exit. Returns true if it exited, false on timeout. */
  waitForExit(timeout: number = 5000): Promise<boolean> {
    if (this.dead) return Promise.resolve(true)
    return new Promise<boolean>((resolve) => {
      let settled = false

      const listener = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(true)
      }

      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        // Remove the listener to prevent leaks when timeout fires first
        const index = this.exitListeners.indexOf(listener)
        if (index !== -1) this.exitListeners.splice(index, 1)
        resolve(false)
      }, timeout)

      this.exitListeners.push(listener)
    })
  }

  /**
   * Drain all pending idle and data resolvers immediately.
   * Called when the PTY exits or session is closed so waiters don't hang.
   */
  private drainResolvers(): void {
    // Resolve idle waiters — they'll get whatever terminal state exists
    const idleResolvers = this.idleResolvers.splice(0)
    idleResolvers.forEach((fn) => fn())

    // Resolve data waiters if we already received data, otherwise they'll
    // see the timeout naturally since no more data will arrive
    if (this.hasReceivedData) {
      const dataResolvers = this.dataResolvers.splice(0)
      dataResolvers.forEach((fn) => fn())
    }
  }

  /** Throw if the PTY is dead or session is closed, preventing writes to a dead process. */
  private assertWritable(operation: string): void {
    if (this.closed) {
      throw new Error(`Cannot ${operation}: session is closed`)
    }
    if (this.dead) {
      const code = this.exitInfo?.exitCode ?? 'unknown'
      throw new Error(`Cannot ${operation}: PTY process has exited (exit code: ${code})`)
    }
  }

  async waitForData(options?: { timeout?: number }): Promise<void> {
    if (this.hasReceivedData) {
      return
    }
    if (this.dead || this.closed) {
      throw new Error('waitForData failed: PTY process has already exited without producing data')
    }
    const timeout = options?.timeout ?? 5000
    return new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => {
        // Remove this resolver from the array to prevent leaks
        const idx = this.dataResolvers.indexOf(resolver)
        if (idx !== -1) this.dataResolvers.splice(idx, 1)
        reject(new Error(`waitForData timed out after ${timeout}ms - no data received from PTY`))
      }, timeout)
      const resolver = () => {
        clearTimeout(t)
        resolve()
      }
      this.dataResolvers.push(resolver)
    })
  }

  async waitIdle(options?: { timeout?: number }): Promise<void> {
    const timeout = options?.timeout ?? 500
    return new Promise<void>((resolve) => {
      if (!this.idleTimer) {
        setTimeout(resolve, Math.min(timeout, 20))
        return
      }
      const t = setTimeout(resolve, timeout)
      this.idleResolvers.push(() => {
        clearTimeout(t)
        resolve()
      })
    })
  }

  private async write(data: string): Promise<void> {
    this.assertWritable('write')
    this.pty.write(data)
    this.recordTrace('write-raw', data)
    return this.waitIdle()
  }

  /**
   * Write raw data to the PTY without waiting for idle.
   * Useful for capturing intermediate frames during layout transitions.
   */
  writeRaw(data: string): void {
    this.assertWritable('writeRaw')
    this.pty.write(data)
    this.recordTrace('write-raw', data)
  }

  async type(text: string): Promise<void> {
    this.assertWritable('type')
    this.recordTrace('type', text)
    for (const char of text) {
      this.assertWritable('type')
      this.pty.write(char)
      await new Promise((resolve) => setTimeout(resolve, 1))
    }
    await this.waitIdle()
  }

  /**
   * Convert key(s) to their escape code representation.
   */
  private getKeyCode(keys: Key | Key[]): string {
    const keyArray = Array.isArray(keys) ? keys : [keys]

    const hasCtrl = keyArray.includes('ctrl')
    const hasAlt = keyArray.includes('alt')
    const hasShift = keyArray.includes('shift')

    const mainKeys = keyArray.filter(
      (k) => k !== 'ctrl' && k !== 'alt' && k !== 'shift' && k !== 'meta',
    )

    if (mainKeys.length === 0) {
      return ''
    }

    const codes: string[] = []
    for (const key of mainKeys) {
      let code: string

      if (hasCtrl && key.length === 1) {
        const ctrlCode = CTRL_CODES[key.toLowerCase()]
        if (ctrlCode) {
          code = ctrlCode
        } else {
          code = key
        }
      } else if ((hasCtrl || hasAlt || hasShift) && CSI_U_KEYCODES[key]) {
        // Use CSI u encoding for special keys with modifiers: \x1b[keycode;modifiersu
        // Modifier = 1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0)
        const keycode = CSI_U_KEYCODES[key]
        const modifier = 1 + (hasShift ? 1 : 0) + (hasAlt ? 2 : 0) + (hasCtrl ? 4 : 0)
        code = `\x1b[${keycode};${modifier}u`
      } else if (KEY_CODES[key]) {
        code = KEY_CODES[key]
        if (hasAlt) {
          code = '\x1b' + code
        }
      } else if (key.length === 1) {
        code = hasShift ? key.toUpperCase() : key
        if (hasAlt) {
          code = '\x1b' + code
        }
      } else {
        code = key
      }

      codes.push(code)
    }
    return codes.join('')
  }

  async press(keys: Key | Key[]): Promise<void> {
    const code = this.getKeyCode(keys)
    if (code) {
      this.recordTrace('key', code, { keys: Array.isArray(keys) ? keys : [keys] })
      await this.write(code)
    }
  }

  /**
   * Send key(s) without waiting for idle. 
   * Useful for capturing intermediate frames during layout transitions.
   */
  sendKey(keys: Key | Key[]): void {
    this.assertWritable('sendKey')
    const code = this.getKeyCode(keys)
    if (code) {
      this.pty.write(code)
      this.recordTrace('key', code, { keys: Array.isArray(keys) ? keys : [keys] })
    }
  }

  async paste(text: string, options: { bracketed?: boolean } = {}): Promise<void> {
    this.assertWritable('paste')
    const bracketed = options.bracketed ?? true
    const data = bracketed ? `\x1b[200~${text}\x1b[201~` : text
    this.recordTrace('paste', data, { bracketed })
    this.pty.write(data)
    await this.waitIdle()
  }

  setClipboardText(text: string): void {
    this.virtualClipboardText = text
  }

  getClipboardText(): string {
    return this.virtualClipboardText
  }

  async pasteFromClipboard(options?: { bracketed?: boolean }): Promise<void> {
    await this.paste(this.virtualClipboardText, options)
  }

  async focusIn(): Promise<void> {
    this.recordTrace('focus', 'in')
    await this.write('\x1b[I')
  }

  async focusOut(): Promise<void> {
    this.recordTrace('focus', 'out')
    await this.write('\x1b[O')
  }

  sendSignal(signal: 'SIGINT' | 'SIGTERM' | 'SIGTSTP' | 'SIGCONT' | 'SIGKILL'): void {
    this.assertWritable('sendSignal')
    this.recordTrace('signal', signal)
    this.pty.kill(signal)
  }

  startTrace(): void {
    this.traceEvents = []
    this.nextTraceSequence = 1
    this.traceRecording = true
    this.recordTrace('start', undefined, { command: this.sessionCommand, cwd: this.sessionCwd })
  }

  stopTrace(): void {
    this.traceRecording = false
  }

  exportTrace(options: { redactInput?: boolean; redactOutput?: boolean } = {}): SessionTrace {
    const events = this.traceEvents.map((event) => {
      if (!event.data) return event
      const redactInput = options.redactInput && ['write-raw', 'type', 'key', 'mouse', 'paste', 'focus'].includes(event.type)
      const redactOutput = options.redactOutput && event.type === 'pty-output'
      return redactInput || redactOutput ? { ...event, data: '[REDACTED]' } : event
    })
    return {
      version: 1,
      startedAt: this.startedAt,
      command: this.sessionCommand,
      cwd: this.sessionCwd,
      cols: this.cols,
      rows: this.rows,
      profile: this.terminalProfile,
      events,
      finalState: this.terminalState(),
    }
  }

  private buildTextFromJson(
    data: TerminalData, 
    only?: TextOptions['only'], 
    trimEnd?: boolean,
    includeCursor: boolean = true,
    scope: SnapshotScope = 'all',
  ): string {
    const lines: string[] = []
    const [cursorX, cursorYScreen] = data.cursor
    const scrollbackOffset = Math.max(0, data.lines.length - data.rows)
    const cursorY = scope === 'viewport' ? cursorYScreen : cursorYScreen + scrollbackOffset

    for (let rowIndex = 0; rowIndex < data.lines.length; rowIndex++) {
      const line = data.lines[rowIndex]
      let lineText = ''

      for (const span of line.spans) {
        if (only) {
          let matches = true

          if (only.bold !== undefined) {
            const isBold = (span.flags & StyleFlags.BOLD) !== 0
            matches = matches && isBold === only.bold
          }
          if (only.italic !== undefined) {
            const isItalic = (span.flags & StyleFlags.ITALIC) !== 0
            matches = matches && isItalic === only.italic
          }
          if (only.underline !== undefined) {
            const isUnderline = (span.flags & StyleFlags.UNDERLINE) !== 0
            matches = matches && isUnderline === only.underline
          }
          if (only.foreground !== undefined) {
            matches = matches && span.fg === only.foreground
          }
          if (only.background !== undefined) {
            matches = matches && span.bg === only.background
          }

          if (matches) {
            lineText += span.text
          } else {
            lineText += ' '.repeat(span.width)
          }
        } else {
          lineText += span.text
        }
      }

      // Replace character at cursor position with cursor indicator (only if cursor is visible)
      if (scope !== 'scrollback' && includeCursor && data.cursorVisible && rowIndex === cursorY) {
        const before = lineText.slice(0, cursorX)
        const after = lineText.slice(cursorX + 1)
        lineText = before + CURSOR_CHAR + after
      }

      lines.push(lineText)
    }

    return this.cleanupText(lines, trimEnd)
  }

  private cleanupText(lines: string[], trimEnd: boolean = true): string {
    // Always trimEnd each line.
    const linesTrimmed = lines.map((l) => l.replace(/\s+$/, ''));

    if (!trimEnd) {
      // No trimming of trailing empty lines or deindentation
      return '\n' + linesTrimmed.join('\n');
    }

    let lastNonEmpty = linesTrimmed.length - 1;
    while (lastNonEmpty >= 0 && linesTrimmed[lastNonEmpty].trim() === '') {
      lastNonEmpty--;
    }
    const trimmed = linesTrimmed.slice(0, lastNonEmpty + 1);

    return '\n' + trimmed.join('\n');
  }


  async text(options?: TextOptions): Promise<string> {
    const trimEnd = options?.trimEnd ?? false
    const showCursor = options?.showCursor ?? this.showCursor
    const scope = options?.scope ?? 'all'

    const stripHiddenCursorStyling = (text: string): string => {
      // Some renderers encode the cursor as reverse-video SGR sequences in the
      // captured text stream. When snapshots are taken with showCursor=false
      // (default), strip these to avoid flakey diffs.
      if (showCursor) return text
      return text.replaceAll('\x1b[7m', '').replaceAll('\x1b[27m', '')
    }

    const getCurrentText = (): string => {
      const data = this.getTerminalData(scope)
      return stripHiddenCursorStyling(
        this.buildTextFromJson(data, options?.only, trimEnd, showCursor, scope),
      )
    }

    const getCurrentWaitText = (): string => {
      const data = this.getTerminalData(scope)
      return stripHiddenCursorStyling(
        this.buildTextFromJson(data, options?.only, trimEnd, false, scope),
      )
    }

    // If immediate, return text without waiting
    if (options?.immediate) {
      return getCurrentText()
    }

    const timeout = options?.timeout ?? 1000
    const waitFor = options?.waitFor ?? ((text: string) => text.trim().length > 0)
    const normalizeForWait = (text: string): string => {
      return text.replaceAll(CURSOR_CHAR, '')
    }
    const startTime = Date.now()

    while (Date.now() - startTime < timeout) {
      await this.waitIdle({ timeout: 15 })
      const text = getCurrentText()
      const waitText = getCurrentWaitText()
      if (waitFor(normalizeForWait(waitText))) {
        // Give the renderer one more idle cycle to settle.
        // Many UIs paint the main content first and footer/overlays right after.
        await this.waitIdle({ timeout: 15 })
        const completed = getCurrentText()
        this.recordTrace('snapshot', undefined, { scope })
        return completed
      }
    }

    const finalText = getCurrentText()
    const finalWaitText = getCurrentWaitText()
    if (!waitFor(normalizeForWait(finalWaitText))) {
      throw new Error(`text() timed out after ${timeout}ms waiting for condition. Current terminal content:\n${finalText}`)
    }
    this.recordTrace('snapshot', undefined, { scope })
    return finalText
  }

  async waitForText(
    pattern: string | RegExp,
    options?: { timeout?: number; scope?: SnapshotScope; disappear?: boolean },
  ): Promise<string> {
    const timeout = options?.timeout ?? 5000
    const regex =
      typeof pattern === 'string'
        ? new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        : pattern

    return this.text({
      timeout,
      scope: options?.scope,
      waitFor: (text) => options?.disappear ? !regex.test(text) : regex.test(text),
    })
  }

  async waitForStableFrame(options: { timeout?: number; stableMs?: number; intervalMs?: number; scope?: SnapshotScope; ignore?: RegExp } = {}): Promise<string> {
    const timeout = options.timeout ?? 5000
    const stableMs = options.stableMs ?? 150
    const interval = options.intervalMs ?? 20
    const scope = options.scope ?? 'viewport'
    const start = Date.now()
    let last = ''
    let stableSince = Date.now()
    while (Date.now() - start < timeout) {
      let next = await this.text({ scope, immediate: true, trimEnd: true })
      if (options.ignore) next = next.replace(options.ignore, '')
      if (next !== last) {
        last = next
        stableSince = Date.now()
      } else if (Date.now() - stableSince >= stableMs) {
        return next
      }
      await new Promise((resolve) => setTimeout(resolve, interval))
    }
    throw new Error(`waitForStableFrame timed out after ${timeout}ms`)
  }

  /**
   * Capture multiple frames rapidly after sending a key.
   * Useful for detecting layout shifts or transitions.
   * 
   * @param keys - Key(s) to press
   * @param options.frameCount - Number of frames to capture (default: 5)
   * @param options.intervalMs - Milliseconds between frame captures (default: 10)
   * @returns Array of captured frames (text snapshots)
   */
  async captureFrames(
    keys: Key | Key[],
    options?: { frameCount?: number; intervalMs?: number },
  ): Promise<string[]> {
    const frameCount = options?.frameCount ?? 5
    const intervalMs = options?.intervalMs ?? 10
    const frames: string[] = []

    // Send the key without waiting
    this.sendKey(keys)

    // Capture frames at intervals
    for (let i = 0; i < frameCount; i++) {
      frames.push(await this.text({ immediate: true }))
      if (i < frameCount - 1) {
        await new Promise((resolve) => setTimeout(resolve, intervalMs))
      }
    }

    // Wait for idle after capturing
    await this.waitIdle()

    return frames
  }

  findText(pattern: string | RegExp, options: FindTextOptions = {}): TextMatch[] {
    const scope = options.scope ?? 'viewport'
    const data = this.getTerminalData(scope)
    const regex = typeof pattern === 'string'
      ? new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
      : new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g')
    const matches: TextMatch[] = []
    const raw = this.term.getJson()
    const scrollbackLines = Math.max(0, raw.lines.length - raw.rows)
    for (let y = 0; y < data.lines.length; y++) {
      const lineText = data.lines[y].spans.map((span) => span.text).join('')
      if (options.rect && (y < options.rect.y || y >= options.rect.y + options.rect.height)) continue
      regex.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = regex.exec(lineText)) !== null) {
        if (options.rect && (match.index < options.rect.x || match.index >= options.rect.x + options.rect.width)) continue
        const inViewport = scope === 'viewport' || (scope === 'all' && y >= scrollbackLines)
        matches.push({ text: match[0], x: match.index, endX: match.index + match[0].length, y, scope, inViewport, screenY: inViewport ? (scope === 'all' ? y - scrollbackLines : y) : null, styles: data.lines[y].spans })
        if (match[0].length === 0) regex.lastIndex++
      }
    }
    return matches
  }

  textInRect(rect: Rect, options: Omit<TextOptions, 'scope'> & { scope?: SnapshotScope } = {}): string {
    const data = this.getTerminalData(options.scope ?? 'viewport')
    const lines = data.lines.slice(rect.y, rect.y + rect.height).map((line) => {
      const text = line.spans.map((span) => span.text).join('')
      return text.slice(rect.x, rect.x + rect.width)
    })
    return this.cleanupText(lines, options.trimEnd ?? true)
  }

  async click(pattern: string | RegExp, options?: { timeout?: number; first?: boolean; last?: boolean; index?: number; scope?: SnapshotScope; rect?: Rect } & MouseOptions): Promise<void> {
    const timeout = options?.timeout ?? 5000
    const first = options?.first ?? false
    const startTime = Date.now()

    while (Date.now() - startTime < timeout) {
      await this.waitIdle({ timeout: 15 })

      const matches = this.findText(pattern, { scope: options?.scope ?? 'viewport', rect: options?.rect })

      if (matches.length === 0) {
        continue
      }

      if (matches.length > 1 && !first && !options?.last && options?.index === undefined) {
        throw new Error(
          `click("${pattern}") found ${matches.length} matches. Use { first: true } to click the first match, or use a more specific pattern.`,
        )
      }

      const target = options?.index === undefined ? (options?.last ? matches[matches.length - 1] : matches[0]) : matches[options.index]
      if (!target || target.screenY === null) throw new Error('Cannot click text outside the visible viewport')
      await this.clickAt(target.x, target.screenY, options)
      return
    }

    throw new Error(`click("${pattern}") timed out after ${timeout}ms - pattern not found`)
  }

  private mouseModifierCode(options: MouseModifiers): number {
    return (options.shift ? 4 : 0) + (options.alt ? 8 : 0) + (options.ctrl ? 16 : 0)
  }

  private buttonCode(button: MouseButton = 'left'): number {
    return button === 'middle' ? 1 : button === 'right' ? 2 : 0
  }

  private sendMouse(code: number, position: MousePosition, ending: 'M' | 'm', type: string): void {
    const data = `\x1b[<${code};${position.x + 1};${position.y + 1}${ending}`
    this.pty.write(data)
    this.recordTrace('mouse', data, { type, ...position, code })
  }

  async mouseMove(position: MousePosition, modifiers: MouseModifiers = {}): Promise<void> {
    this.assertWritable('mouseMove')
    this.sendMouse(35 + this.mouseModifierCode(modifiers), position, 'M', 'move')
    await this.waitIdle()
  }

  async hoverAt(x: number, y: number): Promise<void> {
    await this.mouseMove({ x, y })
  }

  async hover(pattern: string | RegExp, options?: { timeout?: number; first?: boolean }): Promise<void> {
    const timeout = options?.timeout ?? 5000
    const start = Date.now()
    while (Date.now() - start < timeout) {
      const matches = this.findText(pattern)
      if (matches.length > 0) {
        if (matches.length > 1 && !options?.first) throw new Error(`hover("${pattern}") found ${matches.length} matches; choose a more specific pattern or use { first: true }`)
        const target = matches[0]!
        await this.hoverAt(target.x, target.screenY!)
        return
      }
      await this.waitIdle({ timeout: 15 })
    }
    throw new Error(`hover("${pattern}") timed out after ${timeout}ms - pattern not found`)
  }

  async mouseDown(position: MousePosition, options: MouseOptions = {}): Promise<void> {
    this.assertWritable('mouseDown')
    this.sendMouse(this.buttonCode(options.button) + this.mouseModifierCode(options), position, 'M', 'down')
    await this.waitIdle()
  }

  async mouseUp(position: MousePosition, options: MouseOptions = {}): Promise<void> {
    this.assertWritable('mouseUp')
    this.sendMouse(this.buttonCode(options.button) + this.mouseModifierCode(options), position, 'm', 'up')
    await this.waitIdle()
  }

  async clickAt(x: number, y: number, options: MouseOptions = {}): Promise<void> {
    for (let index = 0; index < Math.max(1, options.clickCount ?? 1); index++) {
      await this.mouseDown({ x, y }, options)
      await this.mouseUp({ x, y }, options)
    }
  }

  async drag(options: { from: MousePosition; to: MousePosition; steps?: number; durationMs?: number; button?: MouseButton; modifiers?: MouseModifiers }): Promise<void> {
    const steps = Math.max(1, options.steps ?? 8)
    const delay = (options.durationMs ?? 0) / steps
    const mouseOptions = { button: options.button, ...(options.modifiers ?? {}) }
    await this.mouseDown(options.from, mouseOptions)
    for (let i = 1; i <= steps; i++) {
      const position = { x: Math.round(options.from.x + (options.to.x - options.from.x) * i / steps), y: Math.round(options.from.y + (options.to.y - options.from.y) * i / steps) }
      this.sendMouse(this.buttonCode(options.button) + 32 + this.mouseModifierCode(options.modifiers ?? {}), position, 'M', 'drag')
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
    }
    await this.mouseUp(options.to, mouseOptions)
  }

  async dragFromText(pattern: string | RegExp, to: MousePosition, options: { first?: boolean; steps?: number; durationMs?: number } = {}): Promise<void> {
    const matches = this.findText(pattern)
    if (matches.length === 0) throw new Error(`dragFromText("${pattern}") pattern not found`)
    if (matches.length > 1 && !options.first) throw new Error(`dragFromText("${pattern}") found ${matches.length} matches`)
    const match = matches[0]!
    await this.drag({ from: { x: match.x, y: match.screenY! }, to, steps: options.steps, durationMs: options.durationMs })
  }

  /**
   * Scroll up at a specific position using mouse wheel events.
   * @param lines Number of scroll events to send (default: 1)
   * @param x X coordinate for the scroll event (default: center of terminal)
   * @param y Y coordinate for the scroll event (default: center of terminal)
   */
  async scrollUp(lines: number = 1, x?: number, y?: number): Promise<void> {
    this.assertWritable('scrollUp')
    const xPos = (x ?? Math.floor(this.cols / 2)) + 1
    const yPos = (y ?? Math.floor(this.rows / 2)) + 1
    // SGR mouse scroll up: button 64 (scroll up = 4 | 64 = 64)
    const scrollEvent = `\x1b[<64;${xPos};${yPos}M`
    this.pty.write(scrollEvent.repeat(lines))
    this.recordTrace('mouse', scrollEvent.repeat(lines), { type: 'wheel-up', lines, x: xPos - 1, y: yPos - 1 })
    return this.waitIdle()
  }

  /**
   * Scroll down at a specific position using mouse wheel events.
   * @param lines Number of scroll events to send (default: 1)
   * @param x X coordinate for the scroll event (default: center of terminal)
   * @param y Y coordinate for the scroll event (default: center of terminal)
   */
  async scrollDown(lines: number = 1, x?: number, y?: number): Promise<void> {
    this.assertWritable('scrollDown')
    const xPos = (x ?? Math.floor(this.cols / 2)) + 1
    const yPos = (y ?? Math.floor(this.rows / 2)) + 1
    // SGR mouse scroll down: button 65 (scroll down = 5 | 64 = 65)
    const scrollEvent = `\x1b[<65;${xPos};${yPos}M`
    this.pty.write(scrollEvent.repeat(lines))
    this.recordTrace('mouse', scrollEvent.repeat(lines), { type: 'wheel-down', lines, x: xPos - 1, y: yPos - 1 })
    return this.waitIdle()
  }

  /**
   * Read new process output since the last `read()` call.
   * Returns clean text with ANSI escape codes stripped.
   * Advances the read cursor so the next call only returns newer output.
   *
   * Waits for the terminal parser to be in ground state before reading,
   * so partial ANSI escape sequences are never split across reads.
   */
  read(): string {
    if (this.outputReadIndex >= this.outputChunks.length) {
      return ''
    }
    // Don't read while parser is mid-escape-sequence — the raw chunks would
    // contain a partial sequence that ptyToText can't strip cleanly.
    if (!this.term.isReady()) {
      return ''
    }
    let raw = ''
    // Remaining full chunks
    while (this.outputReadIndex < this.outputChunks.length) {
      raw += this.outputChunks[this.outputReadIndex]
      this.outputReadIndex++
    }
    if (!raw) return ''
    return ptyToText(raw)
  }

  /**
   * Read the entire buffered output (up to 1MB).
   * Returns clean text with ANSI escape codes stripped.
   * Does NOT advance the read cursor.
   */
  readAll(): string {
    if (this.outputChunks.length === 0) return ''
    const raw = this.outputChunks.join('')
    return ptyToText(raw)
  }

  /**
   * Check if there is unread output available.
   */
  hasUnreadOutput(): boolean {
    return this.outputReadIndex < this.outputChunks.length
  }

  /**
   * Get all raw buffered PTY output (with ANSI escape codes preserved).
   * Used by attach to replay the full terminal history on connect so the
   * ghostty-terminal renders everything, not just new data.
   */
  getRawOutput(): string {
    return this.outputChunks.join('')
  }

  /** Get terminal cells restricted to a human-visible viewport, terminal scrollback, or both. */
  getTerminalData(scope: SnapshotScope = 'all'): TerminalData {
    const all = this.term.getJson()
    if (scope === 'all') return all
    const viewportStart = Math.max(0, all.lines.length - all.rows)
    if (scope === 'viewport') {
      return { ...all, offset: viewportStart, lines: all.lines.slice(viewportStart) }
    }
    const history = all.lines.slice(0, viewportStart)
    return { ...all, rows: history.length, cursorVisible: false, offset: 0, lines: history }
  }

  terminalState(): TerminalState {
    const data = this.term.getJson()
    const viewportLines = Math.min(data.rows, data.lines.length)
    return {
      cols: this.cols,
      rows: this.rows,
      cursor: { x: data.cursor[0], y: data.cursor[1], visible: data.cursorVisible, style: data.cursorStyle },
      totalLines: data.lines.length,
      viewportLines,
      scrollbackLines: Math.max(0, data.lines.length - data.rows),
      activeScreen: this.protocol.activeScreen,
      mouseTracking: this.protocol.mouseTracking,
      sgrMouse: this.protocol.sgrMouse,
      pixelMouse: this.protocol.pixelMouse,
      bracketedPaste: this.protocol.bracketedPaste,
      focusReporting: this.protocol.focusReporting,
      synchronizedOutput: this.protocol.synchronizedOutput,
      title: this.protocol.title,
      osc52Writes: [...this.protocol.osc52Writes],
      hyperlinksSeen: this.protocol.hyperlinksSeen,
      notificationsSeen: this.protocol.notificationsSeen,
      transitions: [...this.protocol.transitions],
      dead: this.dead,
      exitInfo: this.exitInfo,
      terminalProfile: this.terminalProfile,
    }
  }

  async waitForTerminalState(predicate: (state: TerminalState) => boolean, options: { timeout?: number; intervalMs?: number } = {}): Promise<TerminalState> {
    const timeout = options.timeout ?? 5000
    const interval = options.intervalMs ?? 20
    const started = Date.now()
    while (Date.now() - started < timeout) {
      const state = this.terminalState()
      if (predicate(state)) return state
      await new Promise((resolve) => setTimeout(resolve, interval))
    }
    throw new Error(`waitForTerminalState timed out after ${timeout}ms`)
  }

  resize(options: { cols: number; rows: number }): void {
    this.assertWritable('resize')
    this.cols = options.cols
    this.rows = options.rows
    this.term.resize(options.cols, options.rows)
    this.pty.resize(options.cols, options.rows)
    this.recordTrace('resize', undefined, options)
  }

  close(): void {
    this.closed = true
    clearTimeout(this.idleTimer)
    // Clear all attach subscribers
    this.dataSubscribers.clear()
    // Drain all pending resolvers so no promises hang after close
    this.drainResolvers()
    // Only kill the PTY if the process is still alive
    if (!this.dead) {
      this.pty.kill()
    }
    this.term.destroy()

    if (!this.generatedTermcastDbSuffix) {
      return
    }

    const artifactPaths = getTermcastDbArtifactPaths({
      cwd: this.sessionCwd,
      suffix: this.generatedTermcastDbSuffix,
    })
    artifactPaths.forEach((artifactPath) => {
      try {
        fs.rmSync(artifactPath, { force: true })
      } catch {
        // Best effort cleanup. Session close should never fail due to filesystem state.
      }
    })
  }
}

export function diffText(before: string, after: string): Array<{ row: number; before: string; after: string }> {
  const left = before.split('\n')
  const right = after.split('\n')
  const changes: Array<{ row: number; before: string; after: string }> = []
  for (let row = 0; row < Math.max(left.length, right.length); row++) {
    if ((left[row] ?? '') !== (right[row] ?? '')) changes.push({ row, before: left[row] ?? '', after: right[row] ?? '' })
  }
  return changes
}

export function replayTrace(trace: SessionTrace): TerminalData {
  const terminal = new PersistentTerminal({ cols: trace.cols, rows: trace.rows })
  try {
    for (const event of trace.events) {
      if (event.type === 'pty-output' && event.data && event.data !== '[REDACTED]') terminal.feed(event.data)
      if (event.type === 'resize' && event.metadata) {
        const cols = Number(event.metadata.cols)
        const rows = Number(event.metadata.rows)
        if (Number.isFinite(cols) && Number.isFinite(rows)) terminal.resize(cols, rows)
      }
    }
    return terminal.getJson()
  } finally {
    terminal.destroy()
  }
}
