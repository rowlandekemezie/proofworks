import Proofworks

/-!
`flowcheck`: the oracle of SEMANTICS.md ("Oracle protocol").

Reads micro-steps from stdin, one per line, starting from the empty flow, and
prints one line per non-blank input line: `ok <canonical>` or `err <guard>`.
Each response is flushed before the next line is read, so the oracle can also
be driven interactively, one line at a time.
-/

open Proofworks

partial def loop (stdin stdout : IO.FS.Stream) (f : Flow) : IO Unit := do
  let line ← stdin.getLine
  if line.isEmpty then return  -- EOF (an empty input line still reads as "\n")
  match respond f line with
  | none => loop stdin stdout f
  | some (out, f') =>
    stdout.putStrLn out
    stdout.flush
    loop stdin stdout f'

def main : IO Unit := do
  loop (← IO.getStdin) (← IO.getStdout) Flow.empty
