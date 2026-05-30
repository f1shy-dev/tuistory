# Completion Audit Against `../tui-stuyd/tuistoryfork-todo.md`

Audit date: 2026-05-30

Objective: turn the local Tuistory fork into a generic, agent-reliable TUI driver: physical terminal interaction, viewport/scrollback-aware observation, evidence capture, lifecycle/capability controls, and real OpenTUI E2E verification, while keeping future application semantics and backend scenarios outside the generic harness.

## Prompt-to-artifact checklist

| Todo area | Required outcome | Implemented artifacts | Concrete verification evidence |
| --- | --- | --- | --- |
| P0 baseline | Local fork pinned/documented, independently installable and test-isolated | `LOCAL_PATCHES.md`, `package.json`, `bun.lock`, `fixtures/terminal-fixture.ts`, `fixtures/query-fixture.ts` | Fork baseline documented at upstream `c64d6bb...` / Ghostty adapter `352e83...`; `ghostty-opentui@^1.5.0` replaces unusable standalone `workspace:^`; `src/index.test.ts` local dependency isolation test passes; OpenTUI v0.3 E2E succeeds despite harness OpenTUI 0.1.88 dependency |
| P1 mouse API | Mouse move/hover/down/up/click/drag/wheel/modifiers and deterministic gesture testing | `src/session.ts`, `src/cli.ts` commands `mouse-move`, `hover`, `hover-at`, `mouse-down`, `mouse-up`, `drag`, extended `click-at` | `src/index.test.ts` fixture mouse test; `scripts/e2e-opentui.ts` drives hover, wheel, scrollbar drag, draggable component drag, and cross-line OpenTUI text selection |
| P2 snapshot scopes | Distinguish visible viewport, native scrollback and combined retained lines | `SnapshotScope`, `Session.text({ scope })`, `Session.getTerminalData(scope)`, `snapshot --viewport/--scrollback/--all-lines --json` | library scope tests cover primary/alternate/split-style modes; CLI scope/JSON test passes; real OpenTUI split-footer E2E asserts history in `scrollback` and footer in bounded `viewport` |
| P3 screenshots | Viewport-accurate and scrollback/all PNG evidence | `screenshot --viewport/--scrollback/--all-lines`, scoped `getTerminalData()` usable with `renderTerminalToImage()` | CLI test verifies viewport/history/all PNG generation and all-lines height growth; Unicode/styled-image library test; E2E creates scoped split-footer PNGs and asserts `all` image is taller than `viewport` |
| P4 terminal state | Structured generic terminal/protocol inspection and lifecycle transitions | `TerminalState`, protocol tracker, `terminal-state`, `wait-state` | fixture tests assert alternate/mouse/paste/focus and cleanup; OSC state test asserts title/OSC52/link/notification; CLI lifecycle test verifies state after SIGINT; E2E verifies primary split-footer surface behavior |
| P5 evidence traces | Record, redact, export and replay failure evidence | `TraceEvent`, `SessionTrace`, `startTrace/stopTrace/exportTrace`, `replayTrace`, commands `trace-*`, `diff` | library trace replay/redaction test; CLI trace export/replay/state-transition/diff test passes |
| P6 raw input | Encoded supported raw PTY escape hatch | existing/public `Session.writeRaw`; new `write-raw --hex/--base64` | CLI fixture test sends raw base64 focus input and observes it in rendered state |
| P7 paste/clipboard | Bracketed paste plus basic virtual clipboard and OSC copy observation | `paste()`, `clipboard set-text/get-text --paste`, OSC52 tracking | library bracketed paste/clipboard test; CLI paste/raw test; OSC52 output observation test |
| P8 lifecycle | Focus and signals/suspend/resume/terminate/wait-exit | `focus`, `signal`, `terminate`, `wait-exit`, `sendSignal()`; signal-clean fixture | library SIGTSTP/SIGCONT resume test; CLI SIGINT exit/cleanup state test |
| P9 waits/assertions | Scoped, negative, stable and state waits; screen change evidence | scoped `wait`, `--disappear`, `assert-absent`, `wait-stable`, `wait-state`, `diffText` / `diff` | CLI evidence/lifecycle tests use all of these paths; animated-region ignore supported in library `waitForStableFrame({ ignore })` |
| P10 targeting | Find matching screen coordinates/styles and rectangle-scoped text; avoid scrollback clicks | `findText`, `TextMatch.styles`, `textInRect`, `find`, `text-rect`, viewport-default `click` with match/index/rectangle controls | library targeting test and CLI fixture test pass; click implementation rejects non-visible historic targets |
| P11 profiles | Designed terminal profiles plus deterministic query responder | `TerminalProfileName`, `TERMINAL_PROFILES`, `--terminal-profile`; replies for synchronized output, emoji/pixel modes, Kitty keyboard, identity, clipboard capability and configured colors | `fixtures/query-fixture.ts`; library query test verifies supported/legacy DEC synchronized-output responses deterministically |
| P12 human attach | Retain attach and forward mouse interaction without silently resizing target by default | `src/attach-tui.tsx`, `attach --resize-target` | `bun run build` typechecks/builds attach implementation; source forwards down/up/move/drag/scroll to child and only requests PTY resize when opted in |

## Named gates and command evidence

| Gate/deliverable | Evidence |
| --- | --- |
| Non-global local fork at requested sibling path | `../tuistory-fork/` on local branch `local/tui-driver`; no global install used |
| Existing behavior retained | `bun run test` passes upstream tests alongside additions; the two skipped tests (`opencode interactions`, `claude launch`) were already skipped upstream and are replaced for this objective by controlled fixtures and new explicit OpenTUI E2E |
| Build succeeds | `bun run build` succeeded (`tsc && chmod +x dist/cli.js`) |
| Node and Bun test coverage | Final `bun run test` succeeded: Vitest Node suite `27 passed, 2 skipped`; Bun total `84 passed, 2 skipped`, `0 fail`, `352` assertions across `86` tests |
| External real-TUI E2E | `OPENTUI_EXAMPLES_DIR=../tui-stuyd/opentui/packages/examples bun run test:e2e:opentui` succeeded; drove input, scrollbox hover/wheel/scrollbar drag, draggable mouse component, selection drag, split-footer scrollback/viewport and resize/PNG behavior |
| Visual artifacts | Latest successful E2E produced PNGs under `/var/folders/_t/4jzgtl6j4l7gz477j3b_xv480000gn/T/tuistory-opentui-e2e-NaYepF/` for compact input, scrollbox, mouse actions, selection drag, and scoped split-footer surfaces |

## Intentional non-deliverables preserved from the todo

The todo expressly identifies these as belonging elsewhere; the generic fork does not implement them:

| Outside-the-fork concern | Preserved boundary |
| --- | --- |
| Product thread/message/tool/approval/model state | No such product-specific concepts were added to Tuistory |
| Rust TUI semantic tree and virtual-list anchor diagnostics | Remain requirements for the future Rust application; described in `LOCAL_PATCHES.md`/`README.md` only |
| Product HTTP/WebSocket fixture backend | Remains a separate future application test service, not embedded into generic PTY tooling |
| Production renderer dependency | This fork is test equipment; it does not require the future production app to use OpenTUI, Tuistory, or `ghostty-opentui` |

## Scope qualifications

- Terminal state beyond Ghostty-exposed cell/cursor data is observed from protocol bytes emitted by the child. Fields represent observed/configured behavior; they do not pretend to know unsupported hidden host-terminal state.
- Capability profiles implement deterministic responses for probes needed to start terminal-compatibility testing; exhaustive modelling of every real emulator is intentionally deferred until a production TUI demands more probes.
- PNG output is evidence for layout/style; text snapshots remain the correctness source for emoji/font coverage limitations of SVG/PNG font rendering.

## Audit conclusion

All generic-harness deliverables in `tuistoryfork-todo.md`, including the MVP and “done enough to build our TUI” criteria, have implementation and executable evidence. Items the todo explicitly assigns to the future Rust TUI or fixture backend remain outside this fork by design and were not inadvertently mixed into it.
