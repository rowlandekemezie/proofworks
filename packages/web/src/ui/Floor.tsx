/**
 * The factory floor. In 3D (the default) a WebGL stage draws the snapshot
 * from the camera pose held in the machine; gestures become CAMERA, SELECT,
 * DRAG and CMD events. The 2D canvas stays as an explicit view and as the
 * fallback when WebGL is missing. Neither keeps state beyond the gesture in
 * progress: every frame is painted from `actor.getSnapshot()`.
 */
import { useEffect, useRef, type ReactNode } from "react"
import { Flow, type Command } from "@proofworks/kernel"
import { TICK_MS, type ViewMode } from "../machine.ts"
import { now } from "../effects.ts"
import { draw, geometry, machineAt, portHit, tileAt, toTiles, type Geometry, type View } from "../render.ts"
import { floorAt, gamePose, orbitBy, panBy, pinch, zoomAt, type Pose, type V2, type Viewport } from "../camera.ts"
import { PORT_Y, buildScene, pick, tileOf, type MachineSpec, type Pick } from "../scene.ts"
import type { Stage } from "../stage3d.ts"
import { AppCtx, useSel, useSend } from "./ctx.ts"
import { Icon } from "./icons.tsx"

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x)

type Snap = ReturnType<ReturnType<typeof AppCtx.useActorRef>["getSnapshot"]>

/** The renderer's input for this instant: the snapshot plus how far the current tick has progressed. */
const viewOf = (snap: Snap, t: number, interactive: boolean): View | null => {
  const c = snap.context
  if (!c.game) return null
  const live = snap.matches({ game: "running" }) || snap.matches({ watching: "running" })
  return {
    game: c.game,
    prev: c.prev,
    alpha: live ? clamp01((t - c.lastTickAt) / TICK_MS[c.speed]) : 1,
    time: t / 1000,
    tool: interactive ? c.tool : { kind: "select" },
    hover: interactive ? c.hover : null,
    selected: c.selected,
    drag: interactive ? c.drag : null,
    ghost: snap.matches({ game: "verified" }) ? (c.verify?.violation?.trace[c.verifyFrame]?.[1] ?? null) : null,
  }
}

export function Floor({ interactive, children }: { interactive: boolean; children?: ReactNode }) {
  const view = useSel((s) => s.context.view)
  return (
    <div className={`floor${view === "3d" ? " gl" : ""}`}>
      <div className="floor-scroll">{view === "3d" ? <Floor3D key="3d" interactive={interactive} /> : <Floor2D key="2d" interactive={interactive} />}</div>
      <FloorTools view={view} />
      {children}
    </div>
  )
}

function FloorTools({ view }: { view: ViewMode }) {
  const send = useSend()
  const moved = useSel((s) => s.context.camera !== null)
  const building = useSel((s) => s.context.tool.kind === "build")
  return (
    <>
      {view === "3d" && !moved && !building && (
        <div className="gesture-hint" aria-hidden="true">
          <span className="coarse">Drag to pan · pinch to zoom · twist to turn</span>
          <span className="fine">Drag to pan · scroll to zoom · right-drag to orbit</span>
        </div>
      )}
      <div className="floor-tools">
        {view === "3d" && (
          <button className="tool-btn" aria-label="Recenter the camera" title="Recenter" disabled={!moved} onClick={() => send({ type: "CAMERA", pose: null })}>
            <Icon name="focus" size={15} />
          </button>
        )}
        <div className="seg" role="group" aria-label="Floor view">
          <button className={view === "3d" ? "on" : ""} aria-pressed={view === "3d"} onClick={() => send({ type: "VIEW", view: "3d" })}>
            <Icon name="cube" size={13} />3D
          </button>
          <button className={view === "2d" ? "on" : ""} aria-pressed={view === "2d"} onClick={() => send({ type: "VIEW", view: "2d" })}>
            <Icon name="grid" size={13} />2D
          </button>
        </div>
      </div>
    </>
  )
}

// ================================================================== 3D

type Mode = "idle" | "press" | "pan" | "orbit" | "two" | "pinch" | "tilt" | "link"
/** A pointer that is down, where it is and where its current gesture began. */
interface Pointer {
  x: number
  y: number
  x0: number
  y0: number
}

function Floor3D({ interactive }: { interactive: boolean }) {
  const actor = AppCtx.useActorRef()
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches

    // --- effect-local resources: the WebGL stage, its size, the frame loop
    let stage: Stage | null = null
    let disposed = false
    let handle = 0
    let vp: Viewport = { w: 1, h: 1 }
    const fit = () => {
      const r = canvas.getBoundingClientRect()
      vp = { w: Math.max(1, r.width), h: Math.max(1, r.height) }
      stage?.resize(vp.w, vp.h, Math.min(2, window.devicePixelRatio || 1))
    }
    const ro = new ResizeObserver(fit)
    ro.observe(canvas)
    fit()

    const poseOf = (): Pose => {
      const c = actor.getSnapshot().context
      return c.camera ?? gamePose(c.game?.machines ?? [], vp)
    }
    const machines = (): ReadonlyArray<MachineSpec> => {
      const v = viewOf(actor.getSnapshot(), now(), interactive)
      return v ? buildScene(v, true).machines : []
    }
    const pickAt = (x: number, y: number, touch: boolean): Pick => pick(poseOf(), vp, x, y, machines(), touch ? 24 : 12)
    const camera = (pose: Pose) => actor.send({ type: "CAMERA", pose })

    const frame = () => {
      handle = requestAnimationFrame(frame)
      const t = now()
      const v = viewOf(actor.getSnapshot(), t, interactive)
      if (v && stage) stage.render(buildScene(v, still), poseOf(), still ? 0 : t / 1000)
    }
    import("../stage3d.ts")
      .then(({ createStage }) => {
        if (disposed) return
        stage = createStage(canvas)
        if (!stage) {
          actor.send({ type: "VIEW", view: "2d" })
          return
        }
        fit()
        canvas.classList.add("ready")
        handle = requestAnimationFrame(frame)
      })
      .catch(() => {
        if (!disposed) actor.send({ type: "VIEW", view: "2d" })
      })

    // --- gestures in progress (pointers down right now)
    const pts = new Map<number, Pointer>()
    let mode: Mode = "idle"
    const local = (e: PointerEvent | WheelEvent): V2 => {
      const r = canvas.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }
    const slop = (e: PointerEvent) => (e.pointerType === "mouse" ? 4 : 9)

    /** A tap or click that did not move: build, select, or clear the selection. */
    const tap = (x: number, y: number, touch: boolean) => {
      const c = actor.getSnapshot().context
      if (!c.game) return
      const hit = pickAt(x, y, touch)
      const id = hit.kind === "machine" || hit.kind === "port" ? hit.id : null
      if (interactive && c.tool.kind === "build") {
        const tile = tileOf(hit)
        if (!tile) return
        // hold the camera still while building: the default frame follows the factory's extent
        if (c.camera === null) camera(poseOf())
        actor.send({ type: "CMD", cmd: { t: "build", type: c.tool.type, x: tile.x, y: tile.y }, at: now() })
        // a touch builds one station, then opens it to staff and connect;
        // a mouse keeps the tool armed for more
        const built = machineAt(actor.getSnapshot().context.game?.machines ?? [], tile)
        if (touch && built && built.type === c.tool.type && !c.game.machines.some((m) => m.id === built.id)) {
          actor.send({ type: "TOOL", tool: { kind: "select" } })
          actor.send({ type: "SELECT", id: built.id })
        }
        return
      }
      actor.send({ type: "SELECT", id })
    }

    /** Release a dragged link over a machine (connect) or the floor (disconnect). */
    const drop = (x: number, y: number, touch: boolean) => {
      const c = actor.getSnapshot().context
      actor.send({ type: "DRAG", drag: null })
      if (!c.game || !c.drag) return
      const hit = pickAt(x, y, touch)
      const target = hit.kind === "machine" || hit.kind === "port" ? hit.id : null
      const existing = Flow.linkAt(c.game.flow, c.drag.from, c.drag.port)
      const cmds: Command[] = []
      if (target !== null && target !== c.drag.from) {
        if (existing?.to !== target) {
          if (existing) cmds.push({ t: "unlink", from: c.drag.from, port: c.drag.port })
          cmds.push({ t: "link", from: c.drag.from, port: c.drag.port, to: target })
        }
      } else if (target === null && existing) cmds.push({ t: "unlink", from: c.drag.from, port: c.drag.port })
      if (cmds.length > 0) actor.send({ type: "CMDS", cmds, at: now() })
    }

    const onDown = (e: PointerEvent) => {
      if (!actor.getSnapshot().context.game) return
      const [x, y] = local(e)
      canvas.setPointerCapture(e.pointerId)
      pts.set(e.pointerId, { x, y, x0: x, y0: y })
      if (pts.size >= 2) {
        if (mode === "link") actor.send({ type: "DRAG", drag: null })
        if (pts.size === 2) {
          mode = "two"
          for (const p of pts.values()) {
            p.x0 = p.x
            p.y0 = p.y
          }
        }
        return
      }
      if (e.pointerType === "mouse" && e.button === 2) mode = "orbit"
      else if (e.pointerType === "mouse" && e.button === 1) mode = "pan"
      else {
        mode = "press"
        const c = actor.getSnapshot().context
        if (interactive && c.tool.kind === "select") {
          const hit = pickAt(x, y, e.pointerType !== "mouse")
          const f = floorAt(poseOf(), vp, x, y, PORT_Y)
          if (hit.kind === "port" && f) {
            mode = "link"
            actor.send({ type: "SELECT", id: hit.id })
            actor.send({ type: "DRAG", drag: { from: hit.id, port: hit.port, x: f[0], y: f[1] } })
          }
        }
      }
    }

    const onMove = (e: PointerEvent) => {
      const [x, y] = local(e)
      const p = pts.get(e.pointerId)
      const c = actor.getSnapshot().context
      if (!c.game) return
      if (interactive && e.pointerType === "mouse" && (!p || mode === "link")) {
        const hit = pickAt(x, y, false)
        const tile = tileOf(hit)
        if (tile?.x !== c.hover?.x || tile?.y !== c.hover?.y) actor.send({ type: "HOVER", tile })
        canvas.style.cursor = mode === "link" ? "grabbing" : hit.kind === "port" && c.tool.kind === "select" ? "crosshair" : c.tool.kind === "build" ? "copy" : hit.kind === "machine" ? "pointer" : "grab"
      }
      if (!p) return
      const prev: V2 = [p.x, p.y]
      p.x = x
      p.y = y
      const pose = poseOf()
      if (mode === "press" && Math.hypot(x - p.x0, y - p.y0) > slop(e)) {
        mode = "pan"
        if (e.pointerType === "mouse") canvas.style.cursor = "grabbing"
      }
      switch (mode) {
        case "pan":
          camera(panBy(pose, vp, prev, [x, y]))
          break
        case "orbit":
          camera(orbitBy(pose, -(x - prev[0]) * 0.008, (y - prev[1]) * 0.006))
          break
        case "link": {
          const f = floorAt(pose, vp, x, y, PORT_Y)
          if (f && c.drag) actor.send({ type: "DRAG", drag: { ...c.drag, x: f[0], y: f[1] } })
          break
        }
        case "two": {
          // decide once the fingers have travelled: both sliding up or down together tilts, anything else pinches
          const [a, b] = [...pts.values()]
          if (!a || !b) break
          const va = [a.x - a.x0, a.y - a.y0] as const
          const vb = [b.x - b.x0, b.y - b.y0] as const
          if (Math.hypot(...va) + Math.hypot(...vb) < 14) break
          const vertical = (v: readonly [number, number]) => Math.abs(v[1]) > 2 * Math.abs(v[0]) && Math.abs(v[1]) > 5
          mode = vertical(va) && vertical(vb) && va[1] * vb[1] > 0 ? "tilt" : "pinch"
          break
        }
        case "pinch": {
          const other = [...pts.entries()].find(([id]) => id !== e.pointerId)?.[1]
          if (other) camera(pinch(pose, vp, prev, [other.x, other.y], [x, y], [other.x, other.y]))
          break
        }
        case "tilt":
          camera(orbitBy(pose, 0, (y - prev[1]) * 0.004))
          break
      }
    }

    const onUp = (e: PointerEvent) => {
      const p = pts.get(e.pointerId)
      if (!p) return
      pts.delete(e.pointerId)
      const [x, y] = local(e)
      const touch = e.pointerType !== "mouse"
      if (mode === "press" && pts.size === 0) tap(x, y, touch)
      else if (mode === "link") drop(x, y, touch)
      else if (mode === "orbit" && Math.hypot(x - p.x0, y - p.y0) <= slop(e) && actor.getSnapshot().context.tool.kind === "build")
        actor.send({ type: "TOOL", tool: { kind: "select" } })
      // lifting one of two fingers hands the gesture to the other as a pan
      mode = pts.size === 0 ? "idle" : mode === "two" || mode === "pinch" || mode === "tilt" ? "pan" : mode
      if (e.pointerType === "mouse") canvas.style.cursor = "grab"
    }

    const onCancel = (e: PointerEvent) => {
      pts.delete(e.pointerId)
      if (mode === "link") actor.send({ type: "DRAG", drag: null })
      if (pts.size === 0) mode = "idle"
    }

    const onWheel = (e: WheelEvent) => {
      if (!actor.getSnapshot().context.game) return
      e.preventDefault()
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      camera(zoomAt(poseOf(), vp, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0016)), local(e)))
    }
    const onLeave = () => {
      if (interactive && actor.getSnapshot().context.hover) actor.send({ type: "HOVER", tile: null })
    }
    const noMenu = (e: Event) => e.preventDefault()

    canvas.addEventListener("pointerdown", onDown)
    canvas.addEventListener("pointermove", onMove)
    canvas.addEventListener("pointerup", onUp)
    canvas.addEventListener("pointercancel", onCancel)
    canvas.addEventListener("pointerleave", onLeave)
    canvas.addEventListener("wheel", onWheel, { passive: false })
    canvas.addEventListener("contextmenu", noMenu)
    return () => {
      disposed = true
      cancelAnimationFrame(handle)
      ro.disconnect()
      canvas.removeEventListener("pointerdown", onDown)
      canvas.removeEventListener("pointermove", onMove)
      canvas.removeEventListener("pointerup", onUp)
      canvas.removeEventListener("pointercancel", onCancel)
      canvas.removeEventListener("pointerleave", onLeave)
      canvas.removeEventListener("wheel", onWheel)
      canvas.removeEventListener("contextmenu", noMenu)
      stage?.dispose()
    }
  }, [actor, interactive])

  return <canvas ref={canvasRef} className="gl" aria-label="factory floor, 3D" />
}

// ================================================================== 2D

function Floor2D({ interactive }: { interactive: boolean }) {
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
      const t = now()
      const v = viewOf(actor.getSnapshot(), t, interactive)
      if (v) {
        const dpr = canvas.width / Math.max(1, canvas.getBoundingClientRect().width)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        draw(ctx, geo(), v)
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
        actor.send({ type: "DRAG", drag: { from: hit.id, port: hit.port, ...toTiles(g, px, py) } })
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
      if (c.drag) actor.send({ type: "DRAG", drag: { ...c.drag, ...toTiles(g, px, py) } })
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

  return <canvas ref={canvasRef} aria-label="factory floor, 2D" />
}
