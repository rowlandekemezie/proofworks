#!/usr/bin/env node
// Convert flow traces (scripts/gen-flow-traces.mts format) into a TLA+ module
// for spec/tla/FlowTrace.tla, and turn TLC's output back into a verdict.
//
//   node scripts/trace2tla.mjs convert [--batch-steps N] <outDir> <trace-file-or-dir>...
//       writes <outDir>/batch-NNN/{TraceData.tla,TraceIndex.json}; each batch
//       holds whole traces, at most N steps (default 30000), for one TLC run
//   node scripts/trace2tla.mjs report <outDir>
//       reads each batch's tlc.log / tlc.exit; exit 0 iff TLC accepted every
//       trace, otherwise prints the rejections (first one first) and exits 1
//
// Trace line: `<micro-step>\t<result>`, result `ok <canonical>` or `err <guard>`
// (SEMANTICS.md). Canonical states are parsed structure-preservingly and must
// re-render byte-identically; ordering is checked on the TLA+ side.
//
// Plain Node ESM, no dependencies.

import { existsSync, readFileSync, writeFileSync, readdirSync, statSync, mkdirSync } from "node:fs"
import { join, resolve } from "node:path"

const TLC_MAX_INT = 2147483647 // TLC integers are 32-bit

const ARITY = {
  build: 5, demolish: 1, link: 3, unlink: 2, setcap: 2, setslots: 2, setparam: 2,
  create: 1, move: 1, start: 1, finish: 3, ship: 2, reject: 2, scrap: 2,
}
const GUARDS = new Set([
  "parse", "exists", "kind", "cap", "slots", "param", "nostation", "self", "port", "noout",
  "portkind", "sink", "taken", "nolink", "shrink", "busy", "empty", "full", "noitem", "gate",
])

class TraceError extends Error {}

// ------------------------------------------------------------------ parsing

const nat = (s, what) => {
  if (!/^\d+$/.test(s)) throw new TraceError(`${what}: not a natural number: ${JSON.stringify(s)}`)
  const n = Number(s)
  if (n > TLC_MAX_INT) throw new TraceError(`${what}: ${s} exceeds TLC's integer range`)
  return n
}

// Same grammar as flow.ts parseMicro: op + exact arity of digit tokens.
const parseMicro = (text) => {
  const [op, ...rest] = text.trim().split(/\s+/)
  if (!rest.every((t) => /^\d+$/.test(t))) return null
  if (op === undefined || !Object.hasOwn(ARITY, op) || ARITY[op] !== rest.length) return null
  const args = rest.map((t) => {
    const n = Number(t)
    if (!Number.isSafeInteger(n)) return null // flow.ts: err parse
    if (n > TLC_MAX_INT) throw new TraceError(`micro-step argument ${t} exceeds TLC's integer range`)
    return n
  })
  if (args.includes(null)) return null
  return { op, args }
}

const ids = (s, what) => (s === "_" ? [] : s.split(".").map((x) => nat(x, what)))
const section = (s) => (s === "_" ? [] : s.split(" "))

const parseCanonical = (text) => {
  const parts = text.split(" | ")
  if (parts.length !== 5) throw new TraceError(`canonical state must have 5 sections, got ${parts.length}`)
  const head = /^C(\d+) S(\d+) X(\d+)$/.exec(parts[0])
  if (!head) throw new TraceError(`bad counters section ${JSON.stringify(parts[0])}`)
  const st = section(parts[1]).map((e) => {
    const m = /^#(\d+):(\d+):(\d+):(\d+):(\d+):([^:]+):([^:]+):([^:]+)$/.exec(e)
    if (!m) throw new TraceError(`bad station ${JSON.stringify(e)}`)
    let out = null
    if (m[8] !== "_") {
      const o = /^(\d+)\/(\d+)$/.exec(m[8])
      if (!o) throw new TraceError(`bad out ${JSON.stringify(m[8])}`)
      out = [nat(o[1], "out item"), nat(o[2], "out port")]
    }
    return {
      id: nat(m[1], "station id"), kind: nat(m[2], "kind"), cap: nat(m[3], "cap"),
      slots: nat(m[4], "slots"), param: nat(m[5], "param"),
      queue: ids(m[6], "queue"), proc: ids(m[7], "proc"), out,
    }
  })
  const pair = (e, what) => {
    const m = /^(\d+)\/(\d+)$/.exec(e)
    if (!m) throw new TraceError(`bad ${what} ${JSON.stringify(e)}`)
    return [nat(m[1], what), nat(m[2], what)]
  }
  const links = section(parts[2]).map((e) => {
    const m = /^(\d+)\/(\d+)>(\d+)$/.exec(e)
    if (!m) throw new TraceError(`bad link ${JSON.stringify(e)}`)
    return [nat(m[1], "link"), nat(m[2], "link"), nat(m[3], "link")]
  })
  const state = {
    created: nat(head[1], "created"), shipped: nat(head[2], "shipped"), scrapped: nat(head[3], "scrapped"),
    stations: st, links, items: section(parts[3]).map((e) => pair(e, "item")),
    shipLog: section(parts[4]).map((e) => pair(e, "shiplog entry")),
  }
  if (render(state) !== text) throw new TraceError(`canonical state does not re-render identically`)
  return state
}

// Canonical text of a parsed state (in the order given).
const render = (f) => {
  const idl = (xs) => (xs.length === 0 ? "_" : xs.join("."))
  const sec = (xs) => (xs.length === 0 ? "_" : xs.join(" "))
  return [
    `C${f.created} S${f.shipped} X${f.scrapped}`,
    sec(f.stations.map((s) =>
      `#${s.id}:${s.kind}:${s.cap}:${s.slots}:${s.param}:${idl(s.queue)}:${idl(s.proc)}:${s.out ? `${s.out[0]}/${s.out[1]}` : "_"}`)),
    sec(f.links.map(([a, p, b]) => `${a}/${p}>${b}`)),
    sec(f.items.map(([i, p]) => `${i}/${p}`)),
    sec(f.shipLog.map(([g, p]) => `${g}/${p}`)),
  ].join(" | ")
}

const parseLine = (line) => {
  const tab = line.indexOf("\t")
  if (tab < 0) throw new TraceError("missing tab between micro-step and result")
  const microText = line.slice(0, tab)
  const result = line.slice(tab + 1)
  const micro = parseMicro(microText)
  let ok, guard = "", post = null
  if (result.startsWith("ok ")) {
    ok = true
    post = parseCanonical(result.slice(3))
  } else if (/^err [a-z]+$/.test(result)) {
    ok = false
    guard = result.slice(4)
    if (!GUARDS.has(guard)) throw new TraceError(`unknown guard ${JSON.stringify(guard)}`)
  } else throw new TraceError(`result must be "ok <state>" or "err <guard>": ${JSON.stringify(result.slice(0, 40))}`)
  return { op: micro ? micro.op : "parse", args: micro ? micro.args : [], ok, guard, post }
}

// ------------------------------------------------------------ TLA+ output
//
// Recorded values are written as TLA+ literals. To keep the module small
// (SANY's cost grows with its size), equal sub-values are interned: every
// station tuple and every section sequence becomes a zero-arity definition
// that TLC evaluates once, and a ship log that extends an earlier one is
// written as `<earlier> \o <<new entries>>`. This only shares text: each
// name denotes exactly the recorded value.

const tup = (xs) => `<<${xs.join(", ")}>>`
const tlaStr = (s) => JSON.stringify(s) // ASCII identifiers only, safe as a TLA+ string

class Encoder {
  constructor() {
    this.defs = []
    this.names = new Map()
  }
  define(prefix, key, expr) {
    const name = `${prefix}${this.names.size}`
    this.names.set(key, name)
    this.defs.push(`${name} == ${expr}`)
    return name
  }
  intern(prefix, text) {
    return this.names.get(text) ?? this.define(prefix, text, text)
  }
  station(s) {
    return this.intern("s", tup([s.id, s.kind, s.cap, s.slots, s.param, tup(s.queue), tup(s.proc),
      s.out ? tup(s.out) : "<<>>"]))
  }
  // A ship log that extends this trace's previous one is written as an append.
  shipLog(log, prev) {
    const text = tup(log.map(tup))
    const known = this.names.get(text)
    if (known !== undefined) return known
    const extendsPrev = prev && prev.log.length > 0 && prev.log.length < log.length &&
      prev.log.every((e, j) => e[0] === log[j][0] && e[1] === log[j][1])
    return this.define("l", text,
      extendsPrev ? `${prev.name} \\o ${tup(log.slice(prev.log.length).map(tup))}` : text)
  }
  post(f, ctx) {
    const log = this.shipLog(f.shipLog, ctx.prevLog)
    ctx.prevLog = { name: log, log: f.shipLog }
    return tup([
      f.created, f.shipped, f.scrapped,
      this.intern("st", tup(f.stations.map((s) => this.station(s)))),
      this.intern("ln", tup(f.links.map(tup))),
      this.intern("it", tup(f.items.map(tup))),
      log,
    ])
  }
  step(e, ctx) {
    return `[op |-> ${tlaStr(e.op)}, args |-> ${tup(e.args)}, ok |-> ${e.ok ? "TRUE" : "FALSE"}, ` +
      `guard |-> ${tlaStr(e.guard)}, post |-> ${e.post ? this.post(e.post, ctx) : "<<>>"}]`
  }
}

const collectFiles = (paths) => {
  const files = []
  for (const p of paths) {
    const st = statSync(p)
    if (st.isDirectory()) {
      for (const name of readdirSync(p).sort()) {
        if (name.startsWith(".")) continue
        const full = join(p, name)
        if (statSync(full).isFile()) files.push(resolve(full))
      }
    } else files.push(resolve(p))
  }
  return files
}

const writeModule = (dir, batch) => {
  const enc = new Encoder()
  const traceDefs = batch.map((tr, j) => {
    const ctx = { prevLog: null }
    const steps = tr.steps.map((e) => enc.step(e, ctx))
    return `\\* ${tr.file}\nTrace${j + 1} == <<\n  ${steps.join(",\n  ")}\n>>\n`
  })
  const mod = [
    "---------------------------- MODULE TraceData ----------------------------",
    "\\* Generated by scripts/trace2tla.mjs -- do not edit.",
    "\\* Shared sub-values (station tuples s*, sections st*/ln*/it*/l*) first.",
    "EXTENDS Naturals, Sequences",
    "",
    ...enc.defs,
    "",
    ...traceDefs,
    `Traces == <<${batch.map((_, j) => `Trace${j + 1}`).join(", ")}>>`,
    "",
    "=============================================================================",
    "",
  ].join("\n")
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "TraceData.tla"), mod)
  writeFileSync(join(dir, "TraceIndex.json"),
    JSON.stringify({ files: batch.map((tr) => tr.file), lines: batch.map((tr) => tr.lines) }))
}

// Parse every trace, then write them in batches of at most `batchSteps`
// steps (one TLC run each, bounding TLC's memory): <outDir>/batch-<n>/.
const convert = (outDir, paths, batchSteps) => {
  const files = collectFiles(paths)
  if (files.length === 0) throw new TraceError("no trace files given")
  const traces = files.map((file) => {
    const steps = []
    const lines = []
    readFileSync(file, "utf8").split("\n").forEach((raw, li) => {
      const line = raw.replace(/\r$/, "")
      if (line.trim() === "") return
      try {
        steps.push(parseLine(line))
      } catch (err) {
        if (err instanceof TraceError) err.message = `${file}:${li + 1}: ${err.message}`
        throw err
      }
      lines.push(li + 1)
    })
    if (steps.length === 0) throw new TraceError(`${file}: empty trace`)
    return { file, steps, lines }
  })
  const batches = []
  let size = Infinity
  for (const tr of traces) {
    if (size + tr.steps.length > batchSteps) {
      batches.push([])
      size = 0
    }
    batches.at(-1).push(tr)
    size += tr.steps.length
  }
  batches.forEach((batch, b) => writeModule(join(outDir, `batch-${String(b + 1).padStart(3, "0")}`), batch))
  const total = traces.reduce((a, tr) => a + tr.steps.length, 0)
  console.log(`converted ${traces.length} trace(s), ${total} steps, into ${batches.length} TLC run(s)`)
}

// ------------------------------------------------------------ TLC report

// Minimal reader for TLC-printed values: ints, strings, booleans, <<tuples>>,
// {sets}, [records |-> ...]. Returns [value, nextIndex].
const readValue = (s, i0) => {
  let i = i0
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++ }
  const val = () => {
    ws()
    if (s.startsWith("<<", i)) return seq("<<", ">>")
    if (s[i] === "{") return seq("{", "}")
    if (s[i] === "[") {
      i++
      const rec = {}
      ws()
      if (s[i] === "]") { i++; return rec }
      for (;;) {
        ws()
        const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i, i + 64))
        if (!m) throw new Error(`bad record at ${i}`)
        i += m[0].length
        ws()
        if (!s.startsWith("|->", i)) throw new Error(`expected |-> at ${i}`)
        i += 3
        rec[m[0]] = val()
        ws()
        if (s[i] === ",") { i++; continue }
        if (s[i] === "]") { i++; return rec }
        throw new Error(`bad record at ${i}`)
      }
    }
    if (s[i] === '"') {
      let out = ""
      i++
      while (s[i] !== '"') {
        if (s[i] === "\\") { i++; out += s[i] === "n" ? "\n" : s[i]; i++ }
        else out += s[i++]
        if (i >= s.length) throw new Error("unterminated string")
      }
      i++
      return out
    }
    if (s.startsWith("TRUE", i)) { i += 4; return true }
    if (s.startsWith("FALSE", i)) { i += 5; return false }
    const m = /^-?\d+/.exec(s.slice(i, i + 24))
    if (!m) throw new Error(`unexpected ${JSON.stringify(s.slice(i, i + 20))}`)
    i += m[0].length
    return Number(m[0])
  }
  const seq = (open, close) => {
    i += open.length
    const xs = []
    ws()
    if (s.startsWith(close, i)) { i += close.length; return xs }
    for (;;) {
      xs.push(val())
      ws()
      if (s[i] === ",") { i++; continue }
      if (s.startsWith(close, i)) { i += close.length; return xs }
      throw new Error(`expected , or ${close} at ${i}: ${JSON.stringify(s.slice(i, i + 20))}`)
    }
  }
  return [val(), i]
}

// SpecView (sets of tuples) -> canonical text.
const renderView = (v) => {
  const [c, sh, x, st, ln, it, log] = v
  const byKey = (a, b) => a[0] - b[0] || a[1] - b[1]
  return render({
    created: c, shipped: sh, scrapped: x,
    stations: [...st].sort(byKey).map(([id, kind, cap, slots, param, queue, proc, out]) =>
      ({ id, kind, cap, slots, param, queue, proc, out: out.length ? out : null })),
    links: [...ln].sort(byKey), items: [...it].sort(byKey), shipLog: log,
  })
}

// Verdicts of one batch: <dir>/TraceIndex.json, <dir>/tlc.log, <dir>/tlc.exit.
const batchVerdicts = (dir) => {
  const index = JSON.parse(readFileSync(join(dir, "TraceIndex.json"), "utf8"))
  const log = existsSync(join(dir, "tlc.log")) ? readFileSync(join(dir, "tlc.log"), "utf8") : ""
  const exitCode = existsSync(join(dir, "tlc.exit")) ? readFileSync(join(dir, "tlc.exit"), "utf8").trim() : "?"
  const n = index.files.length
  const accepted = new Set()
  const rejected = []
  // (TLC may re-evaluate actions while printing an error trace, so dedupe)
  const seenRejections = new Set()
  for (const m of log.matchAll(/<<\s*"(ACCEPT|REJECT)"/g)) {
    const [v] = readValue(log, m.index)
    if (v[0] === "ACCEPT") accepted.add(v[1])
    else if (!seenRejections.has(`${v[1]}/${v[2]}`)) {
      seenRejections.add(`${v[1]}/${v[2]}`)
      const file = index.files[v[1] - 1]
      rejected.push({ file, k: v[2], line: index.lines[v[1] - 1][v[2] - 1], why: v[3], view: v[4] })
    }
  }

  rejected.sort((a, b) => index.files.indexOf(a.file) - index.files.indexOf(b.file) || a.k - b.k)

  const problems = []
  const finished = /Model checking completed\. No error has been found\./.test(log)
  if (!finished) problems.push("TLC did not complete normally")
  if (finished && exitCode !== "0") problems.push(`TLC exited with code ${exitCode}`)
  const seen = new Set([...accepted, ...rejected.map((r) => index.files.indexOf(r.file) + 1)])
  const missing = index.files.filter((_, j) => !seen.has(j + 1))
  if (missing.length > 0)
    problems.push(`no verdict for ${missing.length} trace(s), e.g. ${missing.slice(0, 3).join(", ")}`)
  // every checked step is one distinct state: guards against a vacuous run
  const ds = [...log.matchAll(/(\d+) distinct states found, 0 states left on queue/g)].at(-1)
  if (!ds && finished) problems.push("TLC reported no final state count")
  if (ds && problems.length === 0) {
    let expected = 0
    index.files.forEach((file, j) => {
      const r = rejected.find((x) => x.file === file)
      expected += r ? r.k + 1 : index.lines[j].length + 1
    })
    if (Number(ds[1]) !== expected) problems.push(`expected ${expected} distinct states, TLC found ${ds[1]}`)
  }
  const tail = log.split("\n").filter((l) => !/^Picked up/.test(l)).slice(-25).join("\n")
  const steps = index.lines.reduce((a, l) => a + l.length, 0)
  return { n, steps, rejected, problems: problems.map((p) => `${dir}: ${p}`), tail }
}

const report = (outDir) => {
  const dirs = readdirSync(outDir).filter((d) => d.startsWith("batch-")).sort().map((d) => join(outDir, d))
  if (dirs.length === 0) throw new Error(`no batches in ${outDir}`)
  const all = dirs.map(batchVerdicts)
  const n = all.reduce((a, b) => a + b.n, 0)
  const steps = all.reduce((a, b) => a + b.steps, 0)
  const rejected = all.flatMap((b) => b.rejected) // file order, then step order
  const problems = all.flatMap((b) => b.problems)
  if (rejected.length === 0 && problems.length === 0) {
    console.log(`ACCEPTED: all ${n} trace(s), ${steps} steps conform to Flow.tla`)
    return 0
  }
  for (const r of rejected) {
    const line = readFileSync(r.file, "utf8").split("\n")[r.line - 1]
    const tab = line.indexOf("\t")
    console.log(`${r === rejected[0] ? "FIRST REJECTION" : "REJECTED"}: ${r.file} step ${r.k} (line ${r.line})`)
    console.log(`  step:     ${line.slice(0, tab)}`)
    console.log(`  recorded: ${line.slice(tab + 1)}`)
    if (Array.isArray(r.view) && r.view.length === 7) console.log(`  spec:     ok ${renderView(r.view)}`)
    console.log(`  reason:   ${r.why}`)
  }
  for (const p of problems) console.log(`ERROR: ${p}`)
  for (const b of all) if (b.problems.length > 0) console.log(`--- TLC output (tail) ---\n${b.tail}`)
  console.log(problems.length > 0
    ? `FAILED: trace check did not run cleanly (${rejected.length} rejection(s) seen)`
    : `REJECTED: ${rejected.length} of ${n} trace(s)`)
  return 1
}

// ------------------------------------------------------------------- main

const USAGE = `usage: trace2tla.mjs convert [--batch-steps N] <outDir> <trace-file-or-dir>...
       trace2tla.mjs report <outDir>`
const [cmd, ...rest] = process.argv.slice(2)
try {
  if (cmd === "convert") {
    let batchSteps = 30000
    if (rest[0] === "--batch-steps") {
      batchSteps = Number(rest[1])
      rest.splice(0, 2)
      if (!(batchSteps > 0)) throw new Error("--batch-steps needs a positive number")
    }
    if (rest.length < 2) {
      console.error(USAGE)
      process.exit(2)
    }
    convert(rest[0], rest.slice(1), batchSteps)
  } else if (cmd === "report" && rest.length === 1) {
    process.exit(report(rest[0]))
  } else {
    console.error(USAGE)
    process.exit(2)
  }
} catch (err) {
  if (err instanceof TraceError) {
    console.log(`REJECTED (malformed trace): ${err.message}`)
    process.exit(1)
  }
  throw err
}
