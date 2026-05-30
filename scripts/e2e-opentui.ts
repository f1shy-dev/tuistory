#!/usr/bin/env bun

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchTerminal } from '../src/index.js'
import { renderTerminalToImage } from 'ghostty-opentui/image'

const examplesDir = process.env.OPENTUI_EXAMPLES_DIR
if (!examplesDir) {
  throw new Error('Set OPENTUI_EXAMPLES_DIR to an installed/built OpenTUI packages/examples directory')
}
const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tuistory-opentui-e2e-'))

async function launchExample(file: string, cols: number, rows: number) {
  return launchTerminal({ command: 'bun', args: [`src/${file}`], cwd: examplesDir, cols, rows, waitForDataTimeout: 10000 })
}

async function screenshot(name: string, session: Awaited<ReturnType<typeof launchExample>>, scope: 'viewport' | 'all' = 'viewport') {
  const image = await renderTerminalToImage(session.getTerminalData(scope), { devicePixelRatio: 2 })
  const target = path.join(outputDir, `${name}.png`)
  fs.writeFileSync(target, image)
  return target
}

async function inputTest() {
  const session = await launchExample('input-demo.ts', 100, 32)
  try {
    await session.waitForText('Active Input: Name', { scope: 'viewport', timeout: 10000 })
    await session.type('Ada')
    assert.match(await session.text({ scope: 'viewport', trimEnd: true }), /Name: "Ada" \(FOCUSED\)/)
    await session.click('Enter a comment')
    await session.type('mouse works')
    assert.match(await session.text({ scope: 'viewport', trimEnd: true }), /Comment: "mouse works" \(FOCUSED\)/)
    await session.resize({ cols: 72, rows: 26 })
    await screenshot('input-compact', session)
  } finally { session.close() }
}

async function scrollTest() {
  const session = await launchExample('scrollbox-mouse-test.ts', 88, 24)
  try {
    await session.waitForText('ScrollBox Mouse Hit Test', { scope: 'viewport', timeout: 10000 })
    await session.hover('Item 3 - Hover')
    assert.match(await session.text({ scope: 'viewport', trimEnd: true }), /Hovered: item-3/)
    await session.scrollDown(8, 40, 16)
    const viewport = await session.text({ scope: 'viewport', trimEnd: true })
    assert.match(viewport, /Hovered: item-10/)
    assert.match(viewport, /Item 13/)
    // Drag the vertical scrollbar thumb down and then prove wheel still works.
    await session.drag({ from: { x: 86, y: 5 }, to: { x: 86, y: 20 }, steps: 5 })
    const afterThumb = await session.text({ scope: 'viewport', trimEnd: true })
    assert.doesNotMatch(afterThumb, /Item 4 -/)
    await session.scrollUp(1, 40, 16)
    await screenshot('scrollbox-scrolled', session)
  } finally { session.close() }
}

async function mouseComponentTest() {
  const session = await launchExample('mouse-interaction-demo.ts', 88, 34)
  try {
    await session.waitForText('Mouse Interaction Demo', { scope: 'viewport', timeout: 10000 })
    await session.clickAt(5, 6)
    assert.match(await session.text({ scope: 'viewport', trimEnd: true }), /█/)
    const before = session.findText('Box 1')[0]!
    await session.drag({ from: { x: 15, y: 10 }, to: { x: 35, y: 8 }, steps: 5 })
    const after = session.findText('Box 1')[0]!
    assert.notEqual(after.x, before.x, 'draggable box should move after terminal mouse gesture')
    await session.scrollDown(1, after.x, after.y + 2)
    assert.match(await session.text({ scope: 'viewport', trimEnd: true }), /scroll down/)
    await screenshot('mouse-component-actions', session)
  } finally { session.close() }
}

async function dragSelectionTest() {
  const session = await launchExample('text-selection-demo.ts', 125, 36)
  try {
    await session.waitForText('No selection', { scope: 'viewport', timeout: 10000 })
    await session.drag({ from: { x: 6, y: 7 }, to: { x: 29, y: 8 }, steps: 4 })
    const viewport = await session.waitForText('Selected 2 lines', { scope: 'viewport', timeout: 5000 })
    assert.match(viewport, /Selected renderables: 2\/11/)
    await screenshot('selection-drag', session)
  } finally { session.close() }
}

async function splitFooterTest() {
  const session = await launchExample('split-footer-streaming-demo.ts', 112, 30)
  try {
    await session.waitForText('Split Footer Surface Streaming Demo', { scope: 'viewport', timeout: 10000 })
    await session.press('1')
    await session.waitForText('Text chunks can land', { scope: 'viewport', timeout: 8000 })
    assert.match(await session.text({ scope: 'viewport', trimEnd: true }), /Split Footer Surface Streaming Demo/)
    await session.resize({ cols: 82, rows: 24 })
    await session.waitForText('Renderer resized', { scope: 'viewport', timeout: 3000 })
    const visible = await session.text({ scope: 'viewport', trimEnd: true })
    const history = await session.text({ scope: 'scrollback', trimEnd: true })
    assert.match(visible, /Split Footer Surface Streaming Demo/)
    assert.match(history, /Text chunks can land/)
    assert.ok(visible.split('\n').length - 1 <= 24, 'viewport must stay bounded to resized PTY rows')
    const viewportImage = await screenshot('split-footer-viewport', session, 'viewport')
    const allImage = await screenshot('split-footer-all', session, 'all')
    assert.ok(fs.readFileSync(allImage).readUInt32BE(20) > fs.readFileSync(viewportImage).readUInt32BE(20))
  } finally { session.close() }
}

await inputTest()
await scrollTest()
await mouseComponentTest()
await dragSelectionTest()
await splitFooterTest()
console.log(`OpenTUI E2E PASS; screenshots: ${outputDir}`)
