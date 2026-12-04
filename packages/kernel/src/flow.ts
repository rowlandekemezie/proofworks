/**
 * The flow core: how work items move between stations.
 *
 * This module is the TypeScript implementation of SEMANTICS.md. The same
 * state machine is specified in TLA+ (spec/tla/Flow.tla) and modelled and
 * proved in Lean 4 (proofs/Proofworks/Flow.lean). Property tests replay
 * kernel-generated micro-step traces through the compiled Lean oracle and
 * through TLC, and require byte-identical canonical states.
 *
 * Everything here is a pure function of explicit, immutable data.
 */

export const MAXCAP = 64
export const MAXSLOTS = 16
export const MAXPARAM = 31

export const Kind = {
  intake: 0,
  spec: 1,
  dev: 2,
  check: 3,
  deploy: 4,
  discard: 5,
} as const
export type Kind = (typeof Kind)[keyof typeof Kind]

export const Bit = {
  unit: 1,
  property: 2,
  model: 4,
  proof: 8,
  review: 16,
} as const
export type Bit = (typeof Bit)[keyof typeof Bit]
export const CHECK_BITS: ReadonlyArray<number> = [1, 2, 4, 8, 16]

export type Port = 0 | 1
export type Out = { readonly item: number; readonly port: Port } | null

export interface Station {
  readonly id: number
  readonly kind: Kind
  readonly cap: number
  readonly slots: number
  readonly param: number
  readonly queue: ReadonlyArray<number>
  readonly proc: ReadonlyArray<number>
  readonly out: Out
}

export interface Link {
  readonly from: number
  readonly port: Port
  readonly to: number
}

export interface Item {
  readonly id: number
  readonly passed: number
}

export interface Flow {
  readonly stations: ReadonlyArray<Station>
  readonly links: ReadonlyArray<Link>
  readonly items: ReadonlyArray<Item>
  readonly created: number
  readonly shipped: number
  readonly scrapped: number
  readonly shipLog: ReadonlyArray<readonly [gate: number, passed: number]>
}

export type Micro =
  | { readonly op: "build"; readonly s: number; readonly kind: number; readonly cap: number; readonly slots: number; readonly param: number }
  | { readonly op: "demolish"; readonly s: number }
  | { readonly op: "link"; readonly a: number; readonly p: number; readonly b: number }
  | { readonly op: "unlink"; readonly a: number; readonly p: number }
  | { readonly op: "setcap"; readonly s: number; readonly cap: number }
  | { readonly op: "setslots"; readonly s: number; readonly n: number }
  | { readonly op: "setparam"; readonly s: number; readonly v: number }
  | { readonly op: "create"; readonly s: number }
  | { readonly op: "move"; readonly s: number }
  | { readonly op: "start"; readonly s: number }
  | { readonly op: "finish"; readonly s: number; readonly i: number; readonly p: number }
  | { readonly op: "ship"; readonly s: number; readonly i: number }
  | { readonly op: "reject"; readonly s: number; readonly i: number }
  | { readonly op: "scrap"; readonly s: number; readonly i: number }

export type Guard =
  | "parse"
  | "exists"
  | "kind"
  | "cap"
  | "slots"
  | "param"
  | "nostation"
  | "self"
  | "port"
  | "noout"
  | "portkind"
  | "sink"
  | "taken"
  | "nolink"
  | "shrink"
  | "busy"
  | "empty"
  | "full"
  | "noitem"
  | "gate"

export type Applied = { readonly ok: true; readonly flow: Flow } | { readonly ok: false; readonly guard: Guard }

export const empty: Flow = {
  stations: [],
  links: [],
  items: [],
  created: 0,
  shipped: 0,
  scrapped: 0,
  shipLog: [],
}

// ---------------------------------------------------------------- helpers

const fail = (guard: Guard): Applied => ({ ok: false, guard })
const done = (flow: Flow): Applied => ({ ok: true, flow })

export const station = (f: Flow, id: number): Station | undefined => {
  // stations are sorted by id: binary search
  let lo = 0
  let hi = f.stations.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const s = f.stations[mid]!
    if (s.id === id) return s
    if (s.id < id) lo = mid + 1
    else hi = mid - 1
  }
  return undefined
}

export const linkAt = (f: Flow, from: number, port: number): Link | undefined =>
  f.links.find((l) => l.from === from && l.port === port)

export const passedOf = (f: Flow, item: number): number => {
  let lo = 0
  let hi = f.items.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const it = f.items[mid]!
    if (it.id === item) return it.passed
    if (it.id < item) lo = mid + 1
    else hi = mid - 1
  }
  return 0
}

const paramOk = (kind: number, param: number): boolean =>
  kind === Kind.check ? CHECK_BITS.includes(param) : param >= 0 && param <= MAXPARAM

const replaceStation = (f: Flow, s: Station): ReadonlyArray<Station> =>
  f.stations.map((x) => (x.id === s.id ? s : x))

const setPassed = (items: ReadonlyArray<Item>, id: number, passed: number): ReadonlyArray<Item> =>
  items.map((it) => (it.id === id ? { id, passed } : it))

const without = (xs: ReadonlyArray<number>, x: number): ReadonlyArray<number> => {
  const k = xs.indexOf(x)
  return k < 0 ? xs : [...xs.slice(0, k), ...xs.slice(k + 1)]
}

const isNat = (n: number): boolean => Number.isSafeInteger(n) && n >= 0

const microNats = (m: Micro): ReadonlyArray<number> => {
  switch (m.op) {
    case "build":
      return [m.s, m.kind, m.cap, m.slots, m.param]
    case "demolish":
    case "create":
    case "move":
    case "start":
      return [m.s]
    case "link":
      return [m.a, m.p, m.b]
    case "unlink":
      return [m.a, m.p]
    case "setcap":
      return [m.s, m.cap]
    case "setslots":
      return [m.s, m.n]
    case "setparam":
      return [m.s, m.v]
    case "finish":
      return [m.s, m.i, m.p]
    case "ship":
    case "reject":
    case "scrap":
      return [m.s, m.i]
  }
}

// ------------------------------------------------------------------ apply

/** Apply one micro-step. Total, pure, and guard order matches SEMANTICS.md. */
export const apply = (f: Flow, m: Micro): Applied => {
  if (!microNats(m).every(isNat)) return fail("parse")
  switch (m.op) {
    case "build": {
      if (station(f, m.s)) return fail("exists")
      if (m.kind > 5) return fail("kind")
      if (m.cap > MAXCAP) return fail("cap")
      if (m.slots > MAXSLOTS) return fail("slots")
      if (!paramOk(m.kind, m.param)) return fail("param")
      const st: Station = {
        id: m.s,
        kind: m.kind as Kind,
        cap: m.cap,
        slots: m.slots,
        param: m.param,
        queue: [],
        proc: [],
        out: null,
      }
      const stations = [...f.stations, st].sort((x, y) => x.id - y.id)
      return done({ ...f, stations })
    }
    case "demolish": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      const gone = new Set<number>([...st.queue, ...st.proc, ...(st.out ? [st.out.item] : [])])
      return done({
        ...f,
        stations: f.stations.filter((x) => x.id !== m.s),
        links: f.links.filter((l) => l.from !== m.s && l.to !== m.s),
        items: f.items.filter((it) => !gone.has(it.id)),
        scrapped: f.scrapped + gone.size,
      })
    }
    case "link": {
      const a = station(f, m.a)
      const b = station(f, m.b)
      if (!a || !b) return fail("nostation")
      if (m.a === m.b) return fail("self")
      if (m.p > 1) return fail("port")
      if (a.kind === Kind.discard || (a.kind === Kind.deploy && m.p === 0)) return fail("noout")
      if (m.p === 1 && a.kind !== Kind.check && a.kind !== Kind.deploy) return fail("portkind")
      if (b.kind === Kind.intake) return fail("sink")
      if (linkAt(f, m.a, m.p)) return fail("taken")
      const links = [...f.links, { from: m.a, port: m.p as Port, to: m.b }].sort(
        (x, y) => x.from - y.from || x.port - y.port,
      )
      return done({ ...f, links })
    }
    case "unlink": {
      if (!linkAt(f, m.a, m.p)) return fail("nolink")
      return done({ ...f, links: f.links.filter((l) => !(l.from === m.a && l.port === m.p)) })
    }
    case "setcap": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      if (m.cap > MAXCAP) return fail("cap")
      if (m.cap < st.queue.length) return fail("shrink")
      return done({ ...f, stations: replaceStation(f, { ...st, cap: m.cap }) })
    }
    case "setslots": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      if (m.n > MAXSLOTS) return fail("slots")
      if (m.n < st.proc.length) return fail("shrink")
      return done({ ...f, stations: replaceStation(f, { ...st, slots: m.n }) })
    }
    case "setparam": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      if (!paramOk(st.kind, m.v)) return fail("param")
      return done({ ...f, stations: replaceStation(f, { ...st, param: m.v }) })
    }
    case "create": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      if (st.kind !== Kind.intake) return fail("kind")
      if (st.out) return fail("busy")
      const id = f.created
      return done({
        ...f,
        stations: replaceStation(f, { ...st, out: { item: id, port: 0 } }),
        items: [...f.items, { id, passed: 0 }],
        created: f.created + 1,
      })
    }
    case "move": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      if (!st.out) return fail("empty")
      const l = linkAt(f, m.s, st.out.port)
      if (!l) return fail("nolink")
      const t = station(f, l.to)!
      if (t.queue.length >= t.cap) return fail("full")
      const item = st.out.item
      const stations = f.stations.map((x) =>
        x.id === st.id ? { ...x, out: null } : x.id === t.id ? { ...x, queue: [...x.queue, item] } : x,
      )
      return done({ ...f, stations })
    }
    case "start": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      if (st.kind === Kind.intake) return fail("kind")
      if (st.queue.length === 0) return fail("empty")
      if (st.proc.length >= st.slots) return fail("busy")
      const [head, ...rest] = st.queue
      return done({ ...f, stations: replaceStation(f, { ...st, queue: rest, proc: [...st.proc, head!] }) })
    }
    case "finish": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      if (st.kind === Kind.intake || st.kind === Kind.deploy || st.kind === Kind.discard) return fail("kind")
      if (!st.proc.includes(m.i)) return fail("noitem")
      if (m.p > 1 || (m.p === 1 && st.kind !== Kind.check)) return fail("port")
      if (st.out) return fail("busy")
      const before = passedOf(f, m.i)
      const passed = st.kind === Kind.dev ? 0 : st.kind === Kind.check && m.p === 0 ? before | st.param : before
      return done({
        ...f,
        stations: replaceStation(f, { ...st, proc: without(st.proc, m.i), out: { item: m.i, port: m.p as Port } }),
        items: passed === before ? f.items : setPassed(f.items, m.i, passed),
      })
    }
    case "ship": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      if (st.kind !== Kind.deploy) return fail("kind")
      if (!st.proc.includes(m.i)) return fail("noitem")
      const passed = passedOf(f, m.i)
      if ((st.param & passed) !== st.param) return fail("gate")
      return done({
        ...f,
        stations: replaceStation(f, { ...st, proc: without(st.proc, m.i) }),
        items: f.items.filter((it) => it.id !== m.i),
        shipped: f.shipped + 1,
        shipLog: [...f.shipLog, [st.param, passed] as const],
      })
    }
    case "reject": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      if (st.kind !== Kind.deploy) return fail("kind")
      if (!st.proc.includes(m.i)) return fail("noitem")
      if ((st.param & passedOf(f, m.i)) === st.param) return fail("gate")
      if (st.out) return fail("busy")
      return done({
        ...f,
        stations: replaceStation(f, { ...st, proc: without(st.proc, m.i), out: { item: m.i, port: 1 } }),
      })
    }
    case "scrap": {
      const st = station(f, m.s)
      if (!st) return fail("nostation")
      if (st.kind !== Kind.discard) return fail("kind")
      if (!st.proc.includes(m.i)) return fail("noitem")
      return done({
        ...f,
        stations: replaceStation(f, { ...st, proc: without(st.proc, m.i) }),
        items: f.items.filter((it) => it.id !== m.i),
        scrapped: f.scrapped + 1,
      })
    }
  }
}

// ------------------------------------------------------- text encodings

export const showMicro = (m: Micro): string => `${m.op} ${microNats(m).join(" ")}`

export const parseMicro = (line: string): Micro | null => {
  const [op, ...rest] = line.trim().split(/\s+/)
  if (!rest.every((t) => /^\d+$/.test(t))) return null
  const n = rest.map(Number)
  const arity: Record<string, number> = {
    build: 5, demolish: 1, link: 3, unlink: 2, setcap: 2, setslots: 2, setparam: 2,
    create: 1, move: 1, start: 1, finish: 3, ship: 2, reject: 2, scrap: 2,
  }
  if (op === undefined || arity[op] !== n.length) return null
  const [a = 0, b = 0, c = 0, d = 0, e = 0] = n
  switch (op) {
    case "build": return { op, s: a, kind: b, cap: c, slots: d, param: e }
    case "demolish": return { op, s: a }
    case "link": return { op, a, p: b, b: c }
    case "unlink": return { op, a, p: b }
    case "setcap": return { op, s: a, cap: b }
    case "setslots": return { op, s: a, n: b }
    case "setparam": return { op, s: a, v: b }
    case "create": return { op, s: a }
    case "move": return { op, s: a }
    case "start": return { op, s: a }
    case "finish": return { op, s: a, i: b, p: c }
    case "ship": return { op, s: a, i: b }
    case "reject": return { op, s: a, i: b }
    case "scrap": return { op, s: a, i: b }
    default: return null
  }
}

const ids = (xs: ReadonlyArray<number>): string => (xs.length === 0 ? "_" : xs.join("."))
const section = (xs: ReadonlyArray<string>): string => (xs.length === 0 ? "_" : xs.join(" "))

/** Canonical text form, byte-identical with the Lean oracle's output. */
export const canonical = (f: Flow): string =>
  [
    `C${f.created} S${f.shipped} X${f.scrapped}`,
    section(
      f.stations.map(
        (s) =>
          `#${s.id}:${s.kind}:${s.cap}:${s.slots}:${s.param}:${ids(s.queue)}:${ids(s.proc)}:${
            s.out ? `${s.out.item}/${s.out.port}` : "_"
          }`,
      ),
    ),
    section(f.links.map((l) => `${l.from}/${l.port}>${l.to}`)),
    section(f.items.map((it) => `${it.id}/${it.passed}`)),
    section(f.shipLog.map(([g, p]) => `${g}/${p}`)),
  ].join(" | ")

// ------------------------------------------------------------ invariants

export type Violation = { readonly invariant: string; readonly detail: string }

/** The seven invariants of SEMANTICS.md, as an executable predicate. */
export const violations = (f: Flow): ReadonlyArray<Violation> => {
  const v: Violation[] = []
  const bad = (invariant: string, detail: string) => v.push({ invariant, detail })
  if (f.created !== f.items.length + f.shipped + f.scrapped)
    bad("conservation", `${f.created} != ${f.items.length} + ${f.shipped} + ${f.scrapped}`)
  const located: number[] = []
  for (const s of f.stations) {
    if (s.queue.length > s.cap) bad("capacity", `#${s.id} queue ${s.queue.length} > cap ${s.cap}`)
    if (s.proc.length > s.slots) bad("capacity", `#${s.id} proc ${s.proc.length} > slots ${s.slots}`)
    if (s.out?.port === 1 && s.kind !== Kind.check && s.kind !== Kind.deploy) bad("port", `#${s.id}`)
    located.push(...s.queue, ...s.proc, ...(s.out ? [s.out.item] : []))
  }
  const itemIds = f.items.map((it) => it.id)
  const sortedLoc = [...located].sort((a, b) => a - b)
  if (sortedLoc.join() !== itemIds.join()) bad("location", `located ${sortedLoc.join()} vs items ${itemIds.join()}`)
  for (let k = 1; k < itemIds.length; k++) if (itemIds[k - 1]! >= itemIds[k]!) bad("location", "items not strictly sorted")
  for (const id of itemIds) if (id >= f.created) bad("fresh", `${id} >= ${f.created}`)
  for (const [g, p] of f.shipLog) if ((g & p) !== g) bad("shipsafety", `${g}/${p}`)
  for (const l of f.links) {
    const a = station(f, l.from)
    const b = station(f, l.to)
    if (!a || !b || l.from === l.to || b.kind === Kind.intake) bad("links", `${l.from}/${l.port}>${l.to}`)
  }
  return v
}

// ------------------------------------------------------ enabled dynamics

/**
 * Every enabled *dynamic* micro-step (create, move, start, finish, ship,
 * reject, scrap) in a state. Reconfiguration steps are player intents and
 * are not enumerated. Used by the in-game model checker and the generators.
 */
export const enabledDynamics = (f: Flow, opts: { readonly maxCreated?: number } = {}): ReadonlyArray<Micro> => {
  const out: Micro[] = []
  const maxCreated = opts.maxCreated ?? Number.POSITIVE_INFINITY
  for (const s of f.stations) {
    if (s.kind === Kind.intake && !s.out && f.created < maxCreated) out.push({ op: "create", s: s.id })
    if (s.out) {
      const l = linkAt(f, s.id, s.out.port)
      if (l) {
        const t = station(f, l.to)!
        if (t.queue.length < t.cap) out.push({ op: "move", s: s.id })
      }
    }
    if (s.kind !== Kind.intake && s.queue.length > 0 && s.proc.length < s.slots) out.push({ op: "start", s: s.id })
    for (const i of s.proc) {
      switch (s.kind) {
        case Kind.spec:
        case Kind.dev:
          if (!s.out) out.push({ op: "finish", s: s.id, i, p: 0 })
          break
        case Kind.check:
          if (!s.out) out.push({ op: "finish", s: s.id, i, p: 0 }, { op: "finish", s: s.id, i, p: 1 })
          break
        case Kind.deploy:
          if ((s.param & passedOf(f, i)) === s.param) out.push({ op: "ship", s: s.id, i })
          else if (!s.out) out.push({ op: "reject", s: s.id, i })
          break
        case Kind.discard:
          out.push({ op: "scrap", s: s.id, i })
          break
      }
    }
  }
  return out
}
