#!/usr/bin/env bun

// Dependency-free terminal target for black-box harness tests. It deliberately
// does not import @opentui/core so a launch cannot be satisfied by Tuistory's
// own renderer/native packages.

const ESC = "\u001b"
let mode: "alternate" | "primary" | "split" = "alternate"
let lines: string[] = ["Harness fixture ready"]
let input = ""
let lastEvent = "none"
let pointer = "none"
let focus = "unknown"
let bracketedPaste = false

function write(text: string): void {
  process.stdout.write(text)
}

function clearAndHome(): void {
  write(`${ESC}[2J${ESC}[H`)
}

function render(): void {
  if (mode === "split") {
    write(`${ESC}[H${ESC}[2J`)
    for (const line of lines.slice(-6)) write(`${line}\r\n`)
    write(`${"─".repeat(60)}\r\n`)
  } else {
    clearAndHome()
  }
  write("TUISTORY TERMINAL FIXTURE\r\n")
  write(`mode=${mode} focus=${focus} bracketedPaste=${bracketedPaste}\r\n`)
  write(`event=${lastEvent}\r\n`)
  write(`pointer=${pointer}\r\n`)
  write(`input=${input}\r\n`)
  write("buttons=[ CLICK ME ] [ DRAG TARGET ]\r\n")
  write("commands: a alt | p primary | s split | l history | o OSC | q quit\r\n")
}

function setMode(next: typeof mode): void {
  if (mode === "alternate" && next !== "alternate") write(`${ESC}[?1049l`)
  mode = next
  if (next === "alternate") write(`${ESC}[?1049h`)
  render()
}

function cleanupAndExit(): void {
  write(`${ESC}[?2004l${ESC}[?1004l${ESC}[?1002l${ESC}[?1000l${ESC}[?1006l`)
  if (mode === "alternate") write(`${ESC}[?1049l`)
  process.exit(0)
}

process.on('SIGINT', cleanupAndExit)
process.on('SIGTERM', cleanupAndExit)

setMode("alternate")
write(`${ESC}[?1000h${ESC}[?1002h${ESC}[?1006h${ESC}[?1004h${ESC}[?2004h`)
bracketedPaste = true
render()

if (process.stdin.isTTY) process.stdin.setRawMode(true)
process.stdin.resume()
process.stdin.setEncoding("utf8")

let buffer = ""
process.stdin.on("data", (chunk: string) => {
  buffer += chunk
  while (buffer.length > 0) {
    const mouse = buffer.match(/^\u001b\[<([0-9]+);([0-9]+);([0-9]+)([Mm])/)
    if (mouse) {
      const [raw, code, x, y, ending] = mouse
      const n = Number(code)
      const type = n >= 64 ? (n === 64 ? "wheel-up" : "wheel-down") : n === 35 ? "move" : n & 32 ? "drag" : ending === "m" ? "up" : "down"
      pointer = `${type}@${Number(x) - 1},${Number(y) - 1}`
      lastEvent = `mouse:${pointer}`
      buffer = buffer.slice(raw.length)
      render()
      continue
    }
    if (buffer.startsWith(`${ESC}[200~`)) {
      const end = buffer.indexOf(`${ESC}[201~`, 6)
      if (end === -1) return
      const pasted = buffer.slice(6, end)
      input += pasted.replaceAll("\n", "\\n")
      lastEvent = `paste:${pasted.replaceAll("\n", "\\n")}`
      buffer = buffer.slice(end + 6)
      render()
      continue
    }
    if (buffer.startsWith(`${ESC}[I`)) {
      focus = "in"
      lastEvent = "focus:in"
      buffer = buffer.slice(3)
      render()
      continue
    }
    if (buffer.startsWith(`${ESC}[O`)) {
      focus = "out"
      lastEvent = "focus:out"
      buffer = buffer.slice(3)
      render()
      continue
    }
    const char = buffer[0]!
    buffer = buffer.slice(1)
    if (char === "q" || char === "\u0003") {
      cleanupAndExit()
    }
    if (char === "a") return setMode("alternate")
    if (char === "p") return setMode("primary")
    if (char === "s") return setMode("split")
    if (char === "l") {
      if (mode === "alternate") setMode("primary")
      for (let i = 0; i < 25; i++) write(`history-${i.toString().padStart(2, "0")}\r\n`)
      lines.push("history emitted")
      lastEvent = "history:emitted"
      return render()
    }
    if (char === "o") {
      write(`${ESC}]2;fixture-title\u0007${ESC}]8;;https://example.test\u0007link${ESC}]8;;\u0007${ESC}]52;c;Y29waWVk\u0007${ESC}]9;fixture-notification\u0007`)
      lastEvent = "osc:emitted"
      return render()
    }
    if (char >= " ") input += char
    lastEvent = `key:${JSON.stringify(char)}`
    render()
  }
})
