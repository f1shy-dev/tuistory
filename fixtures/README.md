# Harness fixtures

`terminal-fixture.ts` is a dependency-free child TUI used to verify the harness itself. It accepts normal terminal input through a PTY, draws ANSI full-screen or primary-screen output, reports keyboard/mouse/paste/focus events visibly, supports scrollback generation, and toggles terminal modes. It intentionally does not use Tuistory's OpenTUI dependencies, providing a target-process isolation smoke test.

Run locally through the fork without a global install:

```bash
TUISTORY_PORT=19961 bun src/cli.ts launch 'bun fixtures/terminal-fixture.ts' -s fixture --background
TUISTORY_PORT=19961 bun src/cli.ts snapshot -s fixture --viewport --trim
TUISTORY_PORT=19961 bun src/cli.ts close -s fixture
TUISTORY_PORT=19961 bun src/cli.ts daemon-stop
```
