/// <reference path="../node_modules/bun-types/test-globals.d.ts" />
import { launchTerminal, replayTrace } from './index.js'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const fixturePath = path.resolve(import.meta.dirname, '../fixtures/terminal-fixture.ts')
const queryFixturePath = path.resolve(import.meta.dirname, '../fixtures/query-fixture.ts')

async function launchFixture(cols = 70, rows = 14) {
  return launchTerminal({ command: 'bun', args: [fixturePath], cols, rows })
}

test('echo command', async () => {
  const session = await launchTerminal({
    command: 'echo',
    args: ['hello world'],
    cols: 40,
    rows: 10,
  })

  const text = await session.text()
  expect(text).toMatchInlineSnapshot(`
    "
    hello world








    "
  `)

  session.close()
}, 10000)

test('cat interactive', async () => {
  const session = await launchTerminal({
    command: 'cat',
    args: [],
    cols: 40,
    rows: 10,
    waitForData: false,
  })

  await session.type('hello')
  await session.press('enter')

  const text = await session.waitForText('hello', { timeout: 5000 })
  expect(text).toMatchInlineSnapshot(`
    "
    hello
    hello







    "
  `)

  await session.press(['ctrl', 'c'])
  session.close()
}, 10000)

test('bash with commands', async () => {
  const session = await launchTerminal({
    command: 'bash',
    args: ['--norc', '--noprofile'],
    cols: 60,
    rows: 10,
    env: { PS1: '$ ', HOME: '/tmp', PATH: process.env.PATH },
  })

  await session.type('echo "testing tuistory"')
  await session.press('enter')

  const text = await session.text()
  expect(text).toMatchInlineSnapshot(`
    "
    $ echo "testing tuistory"
    testing tuistory
    $






    "
  `)

  await session.type('exit')
  await session.press('enter')
  session.close()
}, 10000)

test('waitForText with string', async () => {
  const session = await launchTerminal({
    command: 'bash',
    args: ['--norc', '--noprofile'],
    cols: 60,
    rows: 10,
    env: { PS1: '$ ', HOME: '/tmp', PATH: process.env.PATH },
  })

  await session.type('echo "hello world"')
  await session.press('enter')

  const text = await session.waitForText('hello world')
  expect(text).toMatchInlineSnapshot(`
    "
    $ echo "hello world"
    hello world
    $






    "
  `)

  await session.type('exit')
  await session.press('enter')
  session.close()
}, 10000)

test('waitForText with regex', async () => {
  const session = await launchTerminal({
    command: 'bash',
    args: ['--norc', '--noprofile'],
    cols: 60,
    rows: 10,
    env: { PS1: '$ ', HOME: '/tmp', PATH: process.env.PATH },
  })

  await session.type('echo "number 42"')
  await session.press('enter')

  const text = await session.waitForText(/number \d+/)
  expect(text).toMatchInlineSnapshot(`
    "
    $ echo "number 42"
    number 42
    $






    "
  `)

  await session.type('exit')
  await session.press('enter')
  session.close()
}, 10000)

test('cleans up auto-generated TERMCAST sqlite artifacts on close', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'tuistory-termcast-db-cleanup-'))

  const session = await launchTerminal({
    command: 'sh',
    args: [
      '-c',
      'mkdir -p .termcast-bundle && touch ".termcast-bundle/data-${TERMCAST_DB_SUFFIX}.db" ".termcast-bundle/data-${TERMCAST_DB_SUFFIX}.db-shm" ".termcast-bundle/data-${TERMCAST_DB_SUFFIX}.db-wal" && echo ready',
    ],
    cwd,
    cols: 80,
    rows: 24,
  })
  let isClosed = false

  try {
    await session.waitForText('ready', { timeout: 5000 })

    const bundleDir = path.join(cwd, '.termcast-bundle')
    const dbFiles = fs
      .readdirSync(bundleDir)
      .filter((entry) => /^data-tuistory-.*\.db$/.test(entry))
    expect(dbFiles.length).toBe(1)

    const baseFileName = dbFiles[0]
    const baseFilePath = path.join(bundleDir, baseFileName)
    const shmFilePath = `${baseFilePath}-shm`
    const walFilePath = `${baseFilePath}-wal`
    expect(fs.existsSync(baseFilePath)).toBe(true)
    expect(fs.existsSync(shmFilePath)).toBe(true)
    expect(fs.existsSync(walFilePath)).toBe(true)

    session.close()
    isClosed = true

    expect(fs.existsSync(baseFilePath)).toBe(false)
    expect(fs.existsSync(shmFilePath)).toBe(false)
    expect(fs.existsSync(walFilePath)).toBe(false)
  } finally {
    if (!isClosed) {
      session.close()
    }
    fs.rmSync(cwd, { recursive: true, force: true })
  }
}, 10000)

test('does not clean up TERMCAST sqlite artifacts for explicit TERMCAST_DB_SUFFIX', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'tuistory-termcast-db-explicit-'))
  const explicitSuffix = 'keep-explicit-suffix'

  const session = await launchTerminal({
    command: 'sh',
    args: [
      '-c',
      'mkdir -p .termcast-bundle && touch ".termcast-bundle/data-${TERMCAST_DB_SUFFIX}.db" ".termcast-bundle/data-${TERMCAST_DB_SUFFIX}.db-shm" ".termcast-bundle/data-${TERMCAST_DB_SUFFIX}.db-wal" && echo ready',
    ],
    cwd,
    cols: 80,
    rows: 24,
    env: {
      TERMCAST_DB_SUFFIX: explicitSuffix,
    },
  })
  let isClosed = false

  const bundleDir = path.join(cwd, '.termcast-bundle')
  const baseFilePath = path.join(bundleDir, `data-${explicitSuffix}.db`)
  const shmFilePath = `${baseFilePath}-shm`
  const walFilePath = `${baseFilePath}-wal`

  try {
    await session.waitForText('ready', { timeout: 5000 })
    expect(fs.existsSync(baseFilePath)).toBe(true)
    expect(fs.existsSync(shmFilePath)).toBe(true)
    expect(fs.existsSync(walFilePath)).toBe(true)

    session.close()
    isClosed = true

    expect(fs.existsSync(baseFilePath)).toBe(true)
    expect(fs.existsSync(shmFilePath)).toBe(true)
    expect(fs.existsSync(walFilePath)).toBe(true)
  } finally {
    if (!isClosed) {
      session.close()
    }
    fs.rmSync(cwd, { recursive: true, force: true })
  }
}, 10000)

test('click fails with multiple matches', async () => {
  const session = await launchTerminal({
    command: 'bash',
    args: ['--norc', '--noprofile'],
    cols: 60,
    rows: 10,
    env: { PS1: '$ ', HOME: '/tmp', PATH: process.env.PATH },
  })

  await session.type('echo "aaa bbb aaa"')
  await session.press('enter')
  await session.waitForText('aaa bbb aaa')

  await expect(session.click('aaa')).rejects.toThrow(/found \d+ matches/)

  await session.type('exit')
  await session.press('enter')
  session.close()
}, 10000)

test('click with first option', async () => {
  const session = await launchTerminal({
    command: 'bash',
    args: ['--norc', '--noprofile'],
    cols: 60,
    rows: 10,
    env: { PS1: '$ ', HOME: '/tmp', PATH: process.env.PATH },
  })

  await session.type('echo "aaa bbb aaa"')
  await session.press('enter')
  await session.waitForText('aaa bbb aaa')

  await session.click('aaa', { first: true })

  await session.type('exit')
  await session.press('enter')
  session.close()
}, 10000)

test('click with unique text', async () => {
  const session = await launchTerminal({
    command: 'bash',
    args: ['--norc', '--noprofile'],
    cols: 60,
    rows: 10,
    env: { PS1: '$ ', HOME: '/tmp', PATH: process.env.PATH },
  })

  await session.type('echo "uniquetext123"')
  await session.press('enter')
  await session.waitForText('uniquetext123')

  await session.click('uniquetext123', { first: true })

  await session.type('exit')
  await session.press('enter')
  session.close()
}, 10000)

test.skip('opencode interactions', async () => {
  const session = await launchTerminal({
    command: 'opencode',
    args: [],
    cols: 100,
    rows: 30,
  })

  await session.waitForText('switch agent', { timeout: 15000 })
  await session.type('hello from tuistory')
  const initialText = await session.text({ timeout: 1000 })
  expect(initialText).toMatchInlineSnapshot(`
    "








                                                                  ▄
                                 █▀▀█ █▀▀█ █▀▀█ █▀▀▄ █▀▀▀ █▀▀█ █▀▀█ █▀▀█
                                 █░░█ █░░█ █▀▀▀ █░░█ █░░░ █░░█ █░░█ █▀▀▀
                                 ▀▀▀▀ █▀▀▀ ▀▀▀▀ ▀  ▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀


               ┃
               ┃  hello from tuistory
               ┃
               ┃  Build  Claude Opus 4.5 (latest) Anthropic
               ╹▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀
                                                         tab switch agent  ctrl+p commands








    ~/Documents/GitHub/termcast/tuistory:HEAD                                                1.0.147"
  `)

  await session.press(['ctrl', 'x'])
  await session.press('m')

  const modelsText = await session.waitForText(/anthropic|claude|gpt|gemini/i, { timeout: 5000 })
  expect(modelsText).toMatchInlineSnapshot(`
    "









                          Select model                                     esc

                          Search

                          Recent
               ┃        ● Claude Opus 4.5 (latest) Anthropic
               ┃  hell    Claude Sonnet 4.5 (latest) Anthropic
               ┃          Gemini 3 Pro Preview Google
               ┃  Buil    Claude Opus 4 (latest) Anthropic
               ╹▀▀▀▀▀▀                                                            ▀▀▀▀▀▀▀▀
                          OpenCode Zen                                            commands
                          Big Pickle                                      Free
                          Grok Code Fast 1                                Free


                          Connect provider ctrl+a  Favorite ctrl+f



    ~/Documents/GitHub/termcast/tuistory:HEAD                                                1.0.147"
  `)

  await session.press('esc')

  await session.press(['ctrl', 'p'])
  const commandsText = await session.waitForText('Commands', { timeout: 5000 })
  expect(commandsText).toMatchInlineSnapshot(`
    "









                          Commands                                         esc

                          Search

                          Suggested
               ┃          Switch session                              ctrl+x l
               ┃  hell    Switch model                                ctrl+x m
               ┃
               ┃  Buil    Session
               ╹▀▀▀▀▀▀    Open editor                                 ctrl+x e    ▀▀▀▀▀▀▀▀
                          Switch session                              ctrl+x l    commands
                          New session                                 ctrl+x n







    ~/Documents/GitHub/termcast/tuistory:HEAD  ⊙ 1 MCP /status                               1.0.147"
  `)

  await session.press('down')
  await session.press('down')
  const navigatedText = await session.text({ timeout: 1000 })
  expect(navigatedText).toMatchInlineSnapshot(`
    "









                          Commands                                         esc

                          Search

                          Suggested
               ┃          Switch session                              ctrl+x l
               ┃  hell    Switch model                                ctrl+x m
               ┃
               ┃  Buil    Session
               ╹▀▀▀▀▀▀    Open editor                                 ctrl+x e    ▀▀▀▀▀▀▀▀
                          Switch session                              ctrl+x l    commands
                          New session                                 ctrl+x n







    ~/Documents/GitHub/termcast/tuistory:HEAD  ⊙ 1 MCP /status                               1.0.147"
  `)

  await session.press('esc')

  const backText = await session.waitForText('commands', { timeout: 5000 })
  expect(backText).toMatchInlineSnapshot(`
    "








                                                                  ▄
                                 █▀▀█ █▀▀█ █▀▀█ █▀▀▄ █▀▀▀ █▀▀█ █▀▀█ █▀▀█
                                 █░░█ █░░█ █▀▀▀ █░░█ █░░░ █░░█ █░░█ █▀▀▀
                                 ▀▀▀▀ █▀▀▀ ▀▀▀▀ ▀  ▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀ ▀▀▀▀


               ┃
               ┃  hello from tuistory
               ┃
               ┃  Build  Claude Opus 4.5 (latest) Anthropic
               ╹▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀
                                                         tab switch agent  ctrl+p commands








    ~/Documents/GitHub/termcast/tuistory:HEAD  ⊙ 1 MCP /status                               1.0.147"
  `)

  session.close()
}, 30000)

test('screenshot renders to image', async () => {
  const session = await launchTerminal({
    command: 'bash',
    args: ['-c', 'printf "\\x1b[32mgreen\\x1b[0m \\x1b[1mbold\\x1b[0m normal\\n"'],
    cols: 40,
    rows: 5,
  })

  await session.text({ timeout: 2000 })

  const data = session.getTerminalData()
  expect(data.cols).toBe(40)
  expect(data.lines.length).toBeGreaterThan(0)

  const { renderTerminalToImage } = await import('ghostty-opentui/image')
  const image = await renderTerminalToImage(data)

  // PNG magic bytes
  expect(image[0]).toBe(0x89)
  expect(image[1]).toBe(0x50) // P
  expect(image[2]).toBe(0x4e) // N
  expect(image[3]).toBe(0x47) // G
  expect(image.length).toBeGreaterThan(500)

  // Save for visual inspection
  const fs = await import('fs')
  fs.mkdirSync('tmp', { recursive: true })
  fs.writeFileSync('tmp/test-screenshot.png', image)

  session.close()
}, 15000)

test('screenshot with PNG format', async () => {
  const session = await launchTerminal({
    command: 'echo',
    args: ['hello screenshot'],
    cols: 60,
    rows: 10,
  })

  await session.text({ timeout: 2000 })

  const data = session.getTerminalData()
  const { renderTerminalToImage } = await import('ghostty-opentui/image')
  const image = await renderTerminalToImage(data, { format: 'png' })

  // PNG magic bytes
  expect(image[0]).toBe(0x89)
  expect(image[1]).toBe(0x50) // P
  expect(image[2]).toBe(0x4e) // N
  expect(image[3]).toBe(0x47) // G
  expect(image.length).toBeGreaterThan(500)

  // Save for visual inspection
  const fs = await import('fs')
  fs.mkdirSync('tmp', { recursive: true })
  fs.writeFileSync('tmp/test-screenshot.png', image)

  session.close()
}, 15000)

test('screenshot with pixel-ratio 2', async () => {
  const session = await launchTerminal({
    command: 'bash',
    args: ['-c', 'printf "\\x1b[32mgreen\\x1b[0m \\x1b[1mbold\\x1b[0m normal\\n"'],
    cols: 40,
    rows: 5,
  })

  await session.text({ timeout: 2000 })

  const data = session.getTerminalData()
  const { renderTerminalToImage } = await import('ghostty-opentui/image')

  // Render at 1x
  const image1x = await renderTerminalToImage(data, { format: 'png', devicePixelRatio: 1 })
  // Render at 2x
  const image2x = await renderTerminalToImage(data, { format: 'png', devicePixelRatio: 2 })

  const fs = await import('fs')
  fs.mkdirSync('tmp', { recursive: true })
  fs.writeFileSync('tmp/test-screenshot-1x.png', image1x)
  fs.writeFileSync('tmp/test-screenshot-2x.png', image2x)

  // 2x image should be larger in file size (more pixels)
  console.log(`1x size: ${image1x.length} bytes`)
  console.log(`2x size: ${image2x.length} bytes`)
  expect(image2x.length).toBeGreaterThan(image1x.length)

  // Read PNG dimensions from IHDR chunk (bytes 16-23)
  const width1x = image1x.readUInt32BE(16)
  const height1x = image1x.readUInt32BE(20)
  const width2x = image2x.readUInt32BE(16)
  const height2x = image2x.readUInt32BE(20)

  console.log(`1x dimensions: ${width1x}x${height1x}`)
  console.log(`2x dimensions: ${width2x}x${height2x}`)

  // 2x should have double the pixel dimensions
  expect(width2x).toBe(width1x * 2)
  expect(height2x).toBe(height1x * 2)

  session.close()
}, 15000)

test('fixture target launches independently and reports terminal mode state', async () => {
  const session = await launchFixture()
  try {
    const viewport = await session.text({ scope: 'viewport', trimEnd: true })
    expect(viewport).toContain('TUISTORY TERMINAL FIXTURE')
    const state = session.terminalState()
    expect(state.activeScreen).toBe('alternate')
    expect(state.mouseTracking).toBe('drag')
    expect(state.sgrMouse).toBe(true)
    expect(state.bracketedPaste).toBe(true)
    expect(state.focusReporting).toBe(true)
  } finally {
    session.close()
  }
}, 10000)

test('target process resolves its own local dependency without harness contamination', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'tuistory-isolation-'))
  const pkgDir = path.join(cwd, 'node_modules', 'target-only-probe')
  fs.mkdirSync(pkgDir, { recursive: true })
  fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'target-only-probe', type: 'module', exports: './index.js' }))
  fs.writeFileSync(path.join(pkgDir, 'index.js'), 'export default "target-local-native-resolution"')
  fs.writeFileSync(path.join(cwd, 'app.mjs'), 'import value from "target-only-probe"; console.log(value); setTimeout(() => {}, 1000)')
  const session = await launchTerminal({ command: 'node', args: ['app.mjs'], cwd })
  try {
    expect(await session.waitForText('target-local-native-resolution')).toContain('target-local-native-resolution')
  } finally {
    session.close()
    fs.rmSync(cwd, { recursive: true, force: true })
  }
}, 10000)

test('mouse move, click, drag and wheel are synthesized through the PTY', async () => {
  const session = await launchFixture()
  try {
    await session.hoverAt(4, 4)
    expect(await session.waitForText('mouse:move@4,4', { scope: 'viewport' })).toContain('mouse:move@4,4')
    await session.clickAt(8, 5)
    expect(await session.waitForText('mouse:up@8,5', { scope: 'viewport' })).toContain('mouse:up@8,5')
    await session.drag({ from: { x: 2, y: 2 }, to: { x: 30, y: 8 }, steps: 3 })
    expect(await session.waitForText('mouse:up@30,8', { scope: 'viewport' })).toContain('mouse:up@30,8')
    await session.scrollDown(1, 10, 8)
    expect(await session.waitForText('mouse:wheel-down@10,8', { scope: 'viewport' })).toContain('mouse:wheel-down@10,8')
  } finally {
    session.close()
  }
}, 10000)

test('bracketed paste and focus input are distinct from typing', async () => {
  const session = await launchFixture()
  try {
    await session.focusOut()
    expect(await session.waitForText('focus=out', { scope: 'viewport' })).toContain('focus=out')
    await session.focusIn()
    expect(await session.waitForText('focus=in', { scope: 'viewport' })).toContain('focus=in')
    await session.paste('one\ntwo')
    expect(await session.waitForText('paste:one\\ntwo', { scope: 'viewport' })).toContain('input=one\\ntwo')
    session.setClipboardText('clipboard text')
    await session.pasteFromClipboard()
    expect(await session.waitForText('clipboard text', { scope: 'viewport' })).toContain('clipboard text')
  } finally {
    session.close()
  }
}, 10000)

test('snapshot scopes separate visible viewport from primary-screen scrollback', async () => {
  const session = await launchFixture(70, 10)
  try {
    await session.press('p')
    await session.press('l')
    const all = await session.text({ scope: 'all', trimEnd: true })
    const viewport = await session.text({ scope: 'viewport', trimEnd: true })
    const scrollback = await session.text({ scope: 'scrollback', trimEnd: true })
    expect(all).toContain('history-00')
    expect(scrollback).toContain('history-00')
    expect(viewport).toContain('TUISTORY TERMINAL FIXTURE')
    expect(viewport).not.toContain('history-00')
    expect(session.terminalState().scrollbackLines).toBeGreaterThan(0)
  } finally {
    session.close()
  }
}, 10000)

test('alternate-screen redraws remain a bounded application viewport without native history growth', async () => {
  const session = await launchFixture(70, 10)
  try {
    for (const char of ['t', 'e', 'x', 't', 'x', 'y', 'z'] as const) await session.press(char)
    const state = session.terminalState()
    expect(state.activeScreen).toBe('alternate')
    expect(state.scrollbackLines).toBe(0)
    expect(await session.text({ scope: 'viewport', trimEnd: true })).toContain('input=textxyz')
    expect(await session.text({ scope: 'scrollback', trimEnd: true, immediate: true })).not.toContain('textxyz')
  } finally {
    session.close()
  }
}, 10000)

test('split-style primary rendering exposes committed history separately from live footer', async () => {
  const session = await launchFixture(70, 10)
  try {
    await session.press('s')
    await session.press('l')
    const visible = await session.text({ scope: 'viewport', trimEnd: true })
    const history = await session.text({ scope: 'scrollback', trimEnd: true })
    expect(visible).toContain('mode=split')
    expect(history).toContain('history-00')
    expect(visible.split('\n').length - 1).toBeLessThanOrEqual(10)
  } finally {
    session.close()
  }
}, 10000)

test('findText defaults to viewport and rectangle extraction is deterministic', async () => {
  const session = await launchFixture()
  try {
    const match = session.findText('CLICK ME')
    expect(match).toHaveLength(1)
    expect(match[0].inViewport).toBe(true)
    expect(session.textInRect({ x: 0, y: 0, width: 30, height: 2 }, { scope: 'viewport' })).toContain('TUISTORY TERMINAL FIXTURE')
  } finally {
    session.close()
  }
}, 10000)

test('trace captures inputs/output/state and can be replayed', async () => {
  const session = await launchFixture()
  try {
    session.startTrace()
    await session.type('xyz')
    await session.resize({ cols: 72, rows: 16 })
    await session.paste('trace')
    await session.text({ scope: 'viewport' })
    session.stopTrace()
    const trace = session.exportTrace()
    expect(trace.events.some((event) => event.type === 'type')).toBe(true)
    expect(trace.events.some((event) => event.type === 'resize')).toBe(true)
    expect(trace.events.some((event) => event.type === 'pty-output')).toBe(true)
    const replayed = replayTrace(trace)
    expect(replayed.cols).toBe(72)
    expect(replayed.lines.map((line) => line.spans.map((span) => span.text).join('')).join('\n')).toContain('input=xyztrace')
    expect(session.exportTrace({ redactInput: true }).events.some((event) => event.data === '[REDACTED]')).toBe(true)
  } finally {
    session.close()
  }
}, 10000)

test('terminal state observes OSC events and clean terminal mode restoration on exit', async () => {
  const session = await launchFixture()
  try {
    await session.press('o')
    const osc = session.terminalState()
    expect(osc.title).toBe('fixture-title')
    expect(osc.osc52Writes).toContain('Y29waWVk')
    expect(osc.hyperlinksSeen).toBeGreaterThan(0)
    expect(osc.notificationsSeen).toBeGreaterThan(0)
    await session.press('q')
    expect(await session.waitForExit(2000)).toBe(true)
    const closed = session.terminalState()
    expect(closed.activeScreen).toBe('primary')
    expect(closed.bracketedPaste).toBe(false)
    expect(closed.mouseTracking).toBe('off')
  } finally {
    session.close()
  }
}, 10000)

test('terminal profiles answer capability queries deterministically', async () => {
  const supported = await launchTerminal({ command: 'bun', args: [queryFixturePath], terminalProfile: 'ghostty' })
  const legacy = await launchTerminal({ command: 'bun', args: [queryFixturePath], terminalProfile: 'legacy-ansi' })
  try {
    expect(await supported.waitForText('PROFILE_RESPONSE', { timeout: 2000 })).toContain('?2026;1$y')
    expect(await legacy.waitForText('PROFILE_RESPONSE', { timeout: 2000 })).toContain('?2026;2$y')
  } finally {
    supported.close()
    legacy.close()
  }
}, 10000)

test('process signal controls suspend and resume an interactive PTY target', async () => {
  const session = await launchFixture()
  try {
    session.sendSignal('SIGTSTP')
    await new Promise((resolve) => setTimeout(resolve, 80))
    session.sendSignal('SIGCONT')
    await session.type('uv')
    expect(await session.waitForText('input=uv', { scope: 'viewport', timeout: 2000 })).toContain('input=uv')
  } finally {
    session.close()
  }
}, 10000)

test('stable-frame waits can ignore an animated region while the terminal continues updating', async () => {
  const session = await launchTerminal({
    command: 'bash',
    args: ['-c', 'for i in 1 2 3 4 5 6; do printf "\\rspinner=%s" "$i"; sleep 0.05; done; sleep 1'],
    cols: 30,
    rows: 4,
  })
  try {
    const stable = await session.waitForStableFrame({ scope: 'viewport', timeout: 600, stableMs: 80, ignore: /spinner=\d+/g })
    expect(stable.replace(/spinner=\d+/g, '')).not.toContain('spinner=')
  } finally {
    session.close()
  }
}, 10000)

test('scoped terminal images render Unicode and selected-style cell content', async () => {
  const session = await launchTerminal({
    command: 'bash',
    args: ['-c', 'printf "ASCII \\033[7mselected 漢字 🚀\\033[27m\\n"; sleep 1'],
    cols: 40,
    rows: 5,
  })
  try {
    const text = await session.text({ scope: 'viewport', trimEnd: true })
    expect(text).toContain('selected 漢字 🚀')
    const { renderTerminalToImage } = await import('ghostty-opentui/image')
    const image = await renderTerminalToImage(session.getTerminalData('viewport'))
    expect(image[0]).toBe(0x89)
    expect(image.length).toBeGreaterThan(500)
  } finally {
    session.close()
  }
}, 10000)

test.skip('claude launch', async () => {
  const session = await launchTerminal({
    command: 'claude',
    args: [],
    cols: 60,
    rows: 30,
  })

  const text = await session.waitForText(/Claude|claude/i, { timeout: 15000 })
  expect(text).toMatchInlineSnapshot(`
    "
    ╭─ Claude Code ────────────────────────────────────────────╮
    │                                                          │
    │                   Welcome back Tommy!                    │
    │                                                          │
    │                                                          │
    │                          ▐▛███▜▌                         │
    │                         ▝▜█████▛▘                        │
    │                           ▘▘ ▝▝                          │
    │                                                          │
    │                                                          │
    │                         Opus 4.5                         │
    │                        Claude Max                        │
    │           ~/Documents/GitHub/termcast/tuistory           │
    │                                                          │
    ╰──────────────────────────────────────────────────────────╯

     Large /Users/morse/Documents/GitHub/termcast/CLAUDE.md will
      impact performance (55.2k chars > 40.0k) • /memory to edit



    ────────────────────────────────────────────────────────────
    ❯ Try "fix typecheck errors"
    ────────────────────────────────────────────────────────────
      ? for shortcuts




    "
  `)
  expect(text.toLowerCase()).toContain('claude')

  await session.press(['ctrl', 'c'])
  session.close()
}, 20000)
