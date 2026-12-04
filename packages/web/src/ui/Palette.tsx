import { useEffect, useRef, type ReactNode } from "react"
import { commandsFor, filterCommands, situationOf, type PaletteCommand, type Ranked } from "../commands.ts"
import { freshSeed, now, todayUtc } from "../effects.ts"
import { AppCtx, useSel, useSend } from "./ctx.ts"
import { Icon } from "./icons.tsx"
import { Kbd } from "./common.tsx"

const highlight = (label: string, hits: ReadonlyArray<number>): ReactNode => {
  if (hits.length === 0) return label
  const set = new Set(hits)
  return [...label].map((ch, k) => (set.has(k) ? <mark key={k}>{ch}</mark> : ch))
}

function PaletteBody() {
  const send = useSend()
  // While open, the palette follows the whole snapshot: the command list is a pure function of it.
  const value = useSel((s) => s.value)
  const ctx = useSel((s) => s.context)
  const listRef = useRef<HTMLDivElement>(null)
  const { query, index } = ctx.palette
  const ranked: ReadonlyArray<Ranked> = filterCommands(commandsFor(situationOf(value, ctx)), query)
  const active = ranked.length === 0 ? -1 : Math.min(index, ranked.length - 1)

  useEffect(() => {
    listRef.current?.querySelector(".cmd.on")?.scrollIntoView({ block: "nearest" })
  }, [active])

  const run = (cmd: PaletteCommand) => {
    const events = cmd.run({ seed: freshSeed(), at: now(), date: todayUtc() })
    send({ type: "PALETTE.CLOSE" })
    for (const e of events) send(e)
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
      e.preventDefault()
      send({ type: "PALETTE.MOVE", index: ranked.length === 0 ? 0 : (active + 1) % ranked.length })
    } else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
      e.preventDefault()
      send({ type: "PALETTE.MOVE", index: ranked.length === 0 ? 0 : (active - 1 + ranked.length) % ranked.length })
    } else if (e.key === "Enter") {
      e.preventDefault()
      const pick = ranked[active]
      if (pick) run(pick.cmd)
    } else if (e.key === "Escape") {
      e.preventDefault()
      send({ type: "PALETTE.CLOSE" })
    }
  }

  return (
    <div
      className="overlay palette-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onMouseDown={(e) => e.target === e.currentTarget && send({ type: "PALETTE.CLOSE" })}
    >
      <div className="palette">
        <div className="q">
          <Icon name="search" />
          <input
            autoFocus
            value={query}
            placeholder="Type a command or search…"
            aria-label="command"
            aria-activedescendant={active >= 0 ? `cmd-${ranked[active]!.cmd.id}` : undefined}
            onChange={(e) => send({ type: "PALETTE.QUERY", query: e.target.value })}
            onKeyDown={onKey}
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="results" ref={listRef} role="listbox">
          {ranked.length === 0 && <div className="empty" style={{ padding: "18px 12px" }}>No commands match “{query}”.</div>}
          {ranked.map(({ cmd, hits }, k) => (
            <div key={cmd.id}>
              {(query.trim() === "" ? k === 0 || ranked[k - 1]!.cmd.group !== cmd.group : k === 0) && (
                <div className="group">{query.trim() === "" ? cmd.group : "Best matches"}</div>
              )}
              <button
                id={`cmd-${cmd.id}`}
                role="option"
                aria-selected={k === active}
                className={`cmd${k === active ? " on" : ""}`}
                onMouseMove={() => k !== active && send({ type: "PALETTE.MOVE", index: k })}
                onClick={() => run(cmd)}
              >
                <Icon name={cmd.icon} />
                <span className="ellipsis">{highlight(cmd.label, hits)}</span>
                <span className="hint">
                  {cmd.detail && <span>{cmd.detail}</span>}
                  {query.trim() !== "" && <span>{cmd.group}</span>}
                  {cmd.keys?.map((key) => <Kbd key={key}>{key}</Kbd>)}
                </span>
              </button>
            </div>
          ))}
        </div>
        <div className="foot">
          <span><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
          <span><Kbd>↵</Kbd> run</span>
          <span><Kbd>⌘</Kbd><Kbd>K</Kbd> toggle</span>
          <span style={{ marginLeft: "auto" }}>{ranked.length} command{ranked.length === 1 ? "" : "s"}</span>
        </div>
      </div>
    </div>
  )
}

export function CommandPalette() {
  const open = useSel((s) => s.context.palette.open)
  return open ? <PaletteBody /> : null
}

/** ⌘K / Ctrl+K toggles the palette from anywhere. */
export function usePaletteHotkey() {
  const actor = AppCtx.useActorRef()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        actor.send(actor.getSnapshot().context.palette.open ? { type: "PALETTE.CLOSE" } : { type: "PALETTE.OPEN" })
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [actor])
}
