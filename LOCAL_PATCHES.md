# Local Tuistory Driver Fork

This checkout is an internal, minimally maintained terminal-driver harness for developing and agent-testing a future TUI application. It is not intended to become a supported public fork or an application renderer dependency.

## Pinned upstream baseline

| Component | Upstream | Baseline revision/version |
| --- | --- | --- |
| Tuistory | <https://github.com/remorses/tuistory> | `c64d6bb6ce5e53ab9466bc24eafd1a7fc58eaf94` / `0.8.0` |
| `ghostty-opentui` | <https://github.com/remorses/ghostty-opentui> | `352e83ea02625236bdb690ac1320a08c0e613e7e` / `1.5.0` |

The upstream standalone Tuistory checkout currently declares `ghostty-opentui: "workspace:^"`, although that workspace is not included in the repository checkout. This local fork pins the published `ghostty-opentui@^1.5.0` package so it can be installed and tested independently.

## Scope of local additions

This fork owns only generic terminal-driving and terminal-observation features:

- high-fidelity mouse gestures, paste, focus, raw input, and process lifecycle input;
- viewport-versus-scrollback snapshots and screenshots;
- structured terminal protocol state and trace evidence;
- robust waits, targeting and terminal profiles;
- fixture TUIs and end-to-end regression tests.

It must **not** acquire product-specific thread/message/tool/protocol/virtual-list knowledge. A future Rust TUI will own semantic diagnostics and a separate fixture backend will own application HTTP/WebSocket scenario control.

## Local workflow

Use Bun, matching upstream project instructions:

```bash
bun install
bun run build
bun test
```

For manual CLI checks, always stop stale relays before launching updated code:

```bash
bun src/cli.ts daemon-stop
TUISTORY_PORT=19951 bun src/cli.ts daemon-stop
TUISTORY_PORT=19961 bun src/cli.ts daemon-stop
```

Then use the non-global local entry point:

```bash
TUISTORY_PORT=19961 bun src/cli.ts launch 'bun fixtures/terminal-fixture.ts' -s fixture --background
TUISTORY_PORT=19961 bun src/cli.ts snapshot -s fixture --viewport --trim
```

Tests use dedicated daemon ports and must tear down every spawned session/relay.

## Implemented capabilities

| Area | Local implementation | Verification |
| --- | --- | --- |
| Process isolation | Dependency-free terminal fixture plus local-module resolution test; no harness `node_modules` is supplied to target dependency resolution | `src/index.test.ts`: target local dependency isolation; OpenTUI `v0.3.0` E2E runs while harness itself carries OpenTUI `0.1.88` |
| Physical interaction | Mouse move/hover/down/up/click/drag/wheel, modifiers, text/rectangle targeting, raw encoded PTY input, paste, clipboard, focus, signals | `src/index.test.ts`, `src/cli.test.ts`, `scripts/e2e-opentui.ts` |
| Terminal observation | `all`/`viewport`/`scrollback` text and terminal cell scopes; scoped PNG CLI; JSON state/protocol transitions | unit/CLI scope tests; OpenTUI split-footer viewport/all PNG test |
| Evidence/debugging | Trace capture/redaction/export/replay, stable/scoped/negative/state waits, text diff | CLI fixture evidence tests |
| Compatibility | Named terminal profiles and deterministic query replies for DEC synchronized output, pixel/emoji mode, Kitty keyboard, terminal identity, clipboard and foreground/background where configured | query fixture tests |
| Human inspection | Attach viewer forwards terminal-area mouse actions and preserves target dimensions unless `--resize-target` is explicitly supplied | Typechecked attachment implementation; agent APIs remain preferred test surface |

## External E2E setup and command

The external OpenTUI suite is optional at ordinary unit-test time because OpenTUI is not a runtime dependency of this fork. To reproduce the cross-framework E2E validation in the adjacent renderer-study checkout:

```bash
cd ../tui-stuyd/opentui
bun install --minimum-release-age=0
cd packages/core && bun scripts/build.ts --native

cd ../../../../tuistory-fork
OPENTUI_EXAMPLES_DIR="$PWD/../tui-stuyd/opentui/packages/examples" bun run test:e2e:opentui
```

The E2E script drives real OpenTUI applications for input/click/resize, scrollbox hover/wheel/scrollbar drag, draggable mouse components, text selection drag, and split-footer viewport-versus-scrollback screenshot behavior.

## Intentional boundaries

The future production TUI—not this fork—must provide semantic node IDs, logical message/thread state, virtualized range/anchor diagnostics and deterministic renderer state. A separate product fixture backend—not this fork—must provide deterministic HTTP/WebSocket thread/message scenarios. These are recorded as architectural boundaries rather than missing generic harness features.
