/**
 * The factory floor canvas. A requestAnimationFrame loop paints the current
 * machine snapshot (no copies kept here); pointer input becomes machine events.
 */
import { useEffect, useRef, type ReactNode } from "react"
import { Flow, type Command } from "@proofworks/kernel"
import { TICK_MS } from "../machine.ts"
import { now } from "../effects.ts"
import { draw, geometry, machineAt, portHit, tileAt, type Geometry } from "../render.ts"
import { AppCtx } from "./ctx.ts"

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)

export function Floor({ interactive, children }: { interactive: boolean; children?: ReactNode }) {
  const actor = AppCtx.useActorRef()
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    // --- effect-local resources (the edge): canvas sizing and the frame loop
    const fit = () => {
      const r = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.max(1, Math.round(r.width * dpr))
      canvas.height = Math.max(1, Math.round(r.height * dpr))
    }
    const ro = new ResizeObserver(fit)
    ro.observe(canvas)
    fit()

    const geo = (): Geometry => {
      const r = canvas.getBoundingClientRect()
      return geometry(r.width, r.height)
    }
    const local = (e: PointerEvent): readonly [number, number] => {
      const r = canvas.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }

    const frame = () => {
      const snap = actor.getSnapshot()
      const c = snap.context
      if (c.game) {
        const t = now()
        const live = snap.matches({ game: "running" }) || snap.matches({ watching: "running" })
        const alpha = live ? clamp01((t - c.lastTickAt) / TICK_MS[c.speed]) : 1
        const ghost = snap.matches({ game: "verified" }) ? (c.verify?.violation?.trace[c.verifyFrame]?.[1] ?? null) : null
        const dpr = canvas.width / Math.max(1, canvas.getBoundingClientRect().width)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        draw(ctx, geo(), {
          game: c.game,
          prev: c.prev,
          alpha,
          time: t / 1000,
          tool: interactive ? c.tool : { kind: "select" },
          hover: interactive ? c.hover : null,
          selected: c.selected,
          drag: interactive ? c.drag : null,
          ghost,
        })
      }
      handle = requestAnimationFrame(frame)
    }
    let handle = requestAnimationFrame(frame)

    // On phones the floor pans natively (touch-action: pan-x pan-y), so a touch
    // only counts once the browser decides it was a tap: it arrives as a click.
    const pans = () => getComputedStyle(canvas).touchAction !== "none"
    let tapPending = false

    /** Build or select at a point: shared by mouse presses and touch taps. */
    const tap = (px: number, py: number): boolean => {
      const c = actor.getSnapshot().context
      if (!c.game) return true
      const tile = tileAt(geo(), px, py)
      if (!interactive) {
        actor.send({ type: "SELECT", id: machineAt(c.game.machines, tile)?.id ?? null })
        return true
      }
      if (c.tool.kind === "build") {
        if (!tile) return true
        actor.send({ type: "CMD", cmd: { t: "build", type: c.tool.type, x: tile.x, y: tile.y }, at: now() })
        // On the phone layout one tap builds one station, then opens it so it can be
        // staffed and connected; a desktop pointer keeps the tool armed for more.
        const built = machineAt(actor.getSnapshot().context.game?.machines ?? [], tile)
        if (pans() && built && built.type === c.tool.type && !c.game.machines.some((m) => m.id === built.id)) {
          actor.send({ type: "TOOL", tool: { kind: "select" } })
          actor.send({ type: "SELECT", id: built.id })
        }
        return true
      }
      return false
    }

    const onDown = (e: PointerEvent) => {
      const c = actor.getSnapshot().context
      if (!c.game) return
      if (e.pointerType !== "mouse" && pans()) {
        tapPending = true
        return
      }
      tapPending = false
      const g = geo()
      const [px, py] = local(e)
      const tile = tileAt(g, px, py)
      if (e.button === 2) {
        actor.send({ type: "TOOL", tool: { kind: "select" } })
        return
      }
      if (tap(px, py)) return
      const hit = portHit(g, c.game.machines, c.game.flow, px, py)
      if (hit) {
        canvas.setPointerCapture(e.pointerId)
        actor.send({ type: "SELECT", id: hit.id })
        actor.send({ type: "DRAG", drag: { from: hit.id, port: hit.port, px, py } })
        return
      }
      actor.send({ type: "SELECT", id: machineAt(c.game.machines, tile)?.id ?? null })
    }

    const onClick = (e: MouseEvent) => {
      if (!tapPending) return
      tapPending = false
      const c = actor.getSnapshot().context
      if (!c.game) return
      const r = canvas.getBoundingClientRect()
      const [px, py] = [e.clientX - r.left, e.clientY - r.top]
      if (!tap(px, py)) actor.send({ type: "SELECT", id: machineAt(c.game.machines, tileAt(geo(), px, py))?.id ?? null })
    }

    const onMove = (e: PointerEvent) => {
      const c = actor.getSnapshot().context
      if (!c.game || !interactive) return
      if (e.pointerType !== "mouse" && !c.drag) return
      const g = geo()
      const [px, py] = local(e)
      const tile = tileAt(g, px, py)
      if (tile?.x !== c.hover?.x || tile?.y !== c.hover?.y) actor.send({ type: "HOVER", tile })
      if (c.drag) actor.send({ type: "DRAG", drag: { ...c.drag, px, py } })
      canvas.style.cursor = c.drag ? "grabbing" : portHit(g, c.game.machines, c.game.flow, px, py) ? "crosshair" : c.tool.kind === "build" ? "copy" : machineAt(c.game.machines, tile) ? "pointer" : "default"
    }

    const onUp = (e: PointerEvent) => {
      const c = actor.getSnapshot().context
      if (!c.game || !c.drag) return
      const g = geo()
      const [px, py] = local(e)
      const target = machineAt(c.game.machines, tileAt(g, px, py))
      const existing = Flow.linkAt(c.game.flow, c.drag.from, c.drag.port)
      const cmds: Command[] = []
      if (target && target.id !== c.drag.from) {
        if (existing?.to !== target.id) {
          if (existing) cmds.push({ t: "unlink", from: c.drag.from, port: c.drag.port })
          cmds.push({ t: "link", from: c.drag.from, port: c.drag.port, to: target.id })
        }
      } else if (!target && existing) {
        cmds.push({ t: "unlink", from: c.drag.from, port: c.drag.port })
      }
      actor.send({ type: "DRAG", drag: null })
      if (cmds.length > 0) actor.send({ type: "CMDS", cmds, at: now() })
    }

    const onCancel = () => {
      tapPending = false
      if (actor.getSnapshot().context.drag) actor.send({ type: "DRAG", drag: null })
    }

    const onLeave = () => {
      if (interactive && actor.getSnapshot().context.hover) actor.send({ type: "HOVER", tile: null })
    }
    const noMenu = (e: Event) => e.preventDefault()

    canvas.addEventListener("pointerdown", onDown)
    canvas.addEventListener("pointermove", onMove)
    canvas.addEventListener("pointerup", onUp)
    canvas.addEventListener("pointercancel", onCancel)
    canvas.addEventListener("click", onClick)
    canvas.addEventListener("pointerleave", onLeave)
    canvas.addEventListener("contextmenu", noMenu)
    return () => {
      cancelAnimationFrame(handle)
      ro.disconnect()
      canvas.removeEventListener("pointerdown", onDown)
      canvas.removeEventListener("pointermove", onMove)
      canvas.removeEventListener("pointerup", onUp)
      canvas.removeEventListener("pointercancel", onCancel)
      canvas.removeEventListener("click", onClick)
      canvas.removeEventListener("pointerleave", onLeave)
      canvas.removeEventListener("contextmenu", noMenu)
    }
  }, [actor, interactive])

  return (
    <div className="floor">
      <div className="floor-scroll">
        <canvas ref={canvasRef} aria-label="factory floor" />
      </div>
      {children}
    </div>
  )
}
