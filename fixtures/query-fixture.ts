#!/usr/bin/env bun

const ESC = '\u001b'
let received = ''
if (process.stdin.isTTY) process.stdin.setRawMode(true)
process.stdin.resume()
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk: string) => {
  received += chunk
  if (received.includes('$y')) {
    process.stdout.write(`\r\nPROFILE_RESPONSE=${JSON.stringify(received)}\r\n`)
  }
})
process.stdout.write(`QUERYING${ESC}[?2026$p`)
setTimeout(() => {
  if (!received) process.stdout.write('\r\nPROFILE_RESPONSE=none\r\n')
}, 800)
