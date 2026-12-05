/**
 * The WebGL edge. `createStage` wraps one canvas; `render(scene, pose, time)`
 * makes three.js meshes match a SceneSpec and draws one frame. The meshes
 * are a cache keyed by machine id and belt key, rebuilt from the spec: no
 * game or camera state lives here, so any frame can be redrawn from data.
 */
import * as THREE from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { GRID_H, GRID_W, type StationType } from "@proofworks/kernel"
import { FOV_DEG, eyeOf, type Pose } from "./camera.ts"
import { ITEM_SIZE, PAD, PORT_Y, type BeltSpec, type MachineSpec, type SceneSpec } from "./scene.ts"
import { COLORS, FONT_MONO, FONT_SANS, tint } from "./theme.ts"

export interface Stage {
  /** Match the drawing buffer to the canvas's CSS size. */
  resize(w: number, h: number, dpr: number): void
  render(scene: SceneSpec, pose: Pose, time: number): void
  dispose(): void
}

const BODY = "#2b2d35"
const BODY_SEL = "#33363f"
const SLAB = "#1b1d22"
const MAX_ITEMS = 512
const W = 1 - 2 * PAD

const canvasOf = (w: number, h: number): HTMLCanvasElement => {
  const c = document.createElement("canvas")
  c.width = w
  c.height = h
  return c
}

const texOf = (c: HTMLCanvasElement, aniso: number): THREE.CanvasTexture => {
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = aniso
  return t
}

const rr = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

/** The top face of a machine: its colour, its glyph, crew in use, the queue. */
const paintFace = (ctx: CanvasRenderingContext2D, m: MachineSpec) => {
  const S = ctx.canvas.width
  ctx.clearRect(0, 0, S, S)
  ctx.fillStyle = "#2a2c33"
  rr(ctx, 4, 4, S - 8, S - 8, 34)
  ctx.fill()
  const g = ctx.createLinearGradient(0, 0, 0, S)
  g.addColorStop(0, tint(m.color, m.busy ? 0.34 : 0.22))
  g.addColorStop(1, tint(m.color, m.busy ? 0.16 : 0.08))
  ctx.fillStyle = g
  ctx.fill()
  ctx.lineWidth = m.selected ? 10 : 5
  ctx.strokeStyle = m.selected ? COLORS.select : m.blocked ? COLORS.warn : m.needsCrew ? COLORS.fail : tint(m.color, 0.55)
  if (m.blocked && !m.selected) ctx.setLineDash([18, 12])
  rr(ctx, 8, 8, S - 16, S - 16, 30)
  ctx.stroke()
  ctx.setLineDash([])

  ctx.fillStyle = m.color
  ctx.font = `700 74px ${FONT_MONO}`
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(m.glyph, S / 2, 92)

  // ship gate: the checks it insists on
  m.gate.forEach((c, k) => {
    ctx.fillStyle = c
    rr(ctx, S / 2 - (m.gate.length * 30) / 2 + k * 30 + 4, 140, 22, 22, 6)
    ctx.fill()
  })
  if (m.needsCrew) {
    ctx.fillStyle = COLORS.fail
    ctx.font = `650 34px ${FONT_SANS}`
    ctx.fillText("no crew", S / 2, 182)
  } else
    for (let k = 0; k < m.slots; k++) {
      ctx.beginPath()
      ctx.arc(S / 2 + (k - (m.slots - 1) / 2) * 30, 184, 10, 0, Math.PI * 2)
      ctx.fillStyle = k < m.used ? m.color : "rgba(255,255,255,0.2)"
      ctx.fill()
    }
  if (m.cap > 0) {
    const gw = S - 64
    ctx.fillStyle = "rgba(0,0,0,0.35)"
    rr(ctx, 32, S - 42, gw, 12, 6)
    ctx.fill()
    const w = (gw * Math.min(m.queue, m.cap)) / m.cap
    if (w > 0) {
      ctx.fillStyle = m.queue >= m.cap ? COLORS.warn : "rgba(255,255,255,0.7)"
      rr(ctx, 32, S - 42, w, 12, 6)
      ctx.fill()
    }
  }
}

const faceKey = (m: MachineSpec, fonts: boolean): string =>
  [m.glyph, m.color, m.slots, m.used, m.queue, m.cap, m.gate.join(","), m.needsCrew, m.blocked, m.selected, m.busy, fonts].join("|")

interface MObj {
  readonly type: StationType
  readonly group: THREE.Group
  readonly body: THREE.Mesh
  readonly face: THREE.Mesh
  readonly faceCtx: CanvasRenderingContext2D
  readonly faceTex: THREE.CanvasTexture
  readonly faceMat: THREE.MeshBasicMaterial
  readonly bandMat: THREE.MeshStandardMaterial
  readonly select: THREE.Mesh
  readonly ports: THREE.Group
  key: string
  portKey: string
}

interface BObj {
  readonly mesh: THREE.Mesh
  readonly tex: THREE.Texture
  readonly sig: string
}

export const createStage = (canvas: HTMLCanvasElement): Stage | null => {
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" })
  } catch {
    return null
  }
  renderer.setClearColor(COLORS.bg)
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1.05
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  const owned: Array<{ dispose(): void }> = []
  const own = <T extends { dispose(): void }>(x: T): T => {
    owned.push(x)
    return x
  }

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(COLORS.bg)
  const fog = new THREE.Fog(COLORS.bg, 20, 60)
  scene.fog = fog
  const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.1, 500)

  // light: a cool sky, a key light from the south-west, a violet rim from behind
  scene.add(new THREE.HemisphereLight("#ffffff", "#24252b", 2.5))
  const sun = new THREE.DirectionalLight("#ffffff", 2.8)
  sun.position.set(GRID_W * 0.3, 16, GRID_H + 7)
  sun.target.position.set(GRID_W / 2, 0, GRID_H / 2)
  const rim = new THREE.DirectionalLight("#8a93f5", 0.9)
  rim.position.set(GRID_W + 8, 2.5, -8)
  rim.target.position.set(GRID_W / 2, 0, GRID_H / 2)
  scene.add(sun, sun.target, rim, rim.target)

  // --- the floor: a slab with a dot grid at the tile corners
  const slab = new THREE.Mesh(
    own(new RoundedBoxGeometry(GRID_W + 0.7, 0.5, GRID_H + 0.7, 2, 0.16)),
    own(new THREE.MeshStandardMaterial({ color: SLAB, roughness: 0.92 })),
  )
  slab.position.set(GRID_W / 2, -0.251, GRID_H / 2)
  scene.add(slab)
  const T = 64
  const gridCanvas = canvasOf(GRID_W * T, GRID_H * T)
  {
    const g = gridCanvas.getContext("2d")!
    g.fillStyle = SLAB
    g.fillRect(0, 0, gridCanvas.width, gridCanvas.height)
    g.fillStyle = "rgba(255,255,255,0.022)"
    for (let x = 0; x < GRID_W; x++) for (let y = 0; y < GRID_H; y++) if ((x + y) % 2 === 0) g.fillRect(x * T, y * T, T, T)
    for (let x = 0; x <= GRID_W; x++)
      for (let y = 0; y <= GRID_H; y++) {
        const major = x % 4 === 0 && y % 4 === 0
        g.fillStyle = major ? "#6a6e7c" : "#454853"
        g.beginPath()
        g.arc(Math.min(x * T, gridCanvas.width - 2), Math.min(y * T, gridCanvas.height - 2), major ? 3.2 : 2.2, 0, Math.PI * 2)
        g.fill()
      }
  }
  const grid = new THREE.Mesh(own(new THREE.PlaneGeometry(GRID_W, GRID_H)), own(new THREE.MeshStandardMaterial({ map: own(texOf(gridCanvas, aniso)), roughness: 0.95 })))
  grid.rotation.x = -Math.PI / 2
  grid.position.set(GRID_W / 2, 0, GRID_H / 2)
  scene.add(grid)

  // counterexample frame: a warning rail around the floor
  const warn = new THREE.Group()
  const warnMat = own(new THREE.MeshBasicMaterial({ color: COLORS.warn, toneMapped: false, transparent: true, opacity: 0.75 }))
  for (const [w, d, x, z] of [
    [GRID_W + 0.2, 0.05, GRID_W / 2, -0.1],
    [GRID_W + 0.2, 0.05, GRID_W / 2, GRID_H + 0.1],
    [0.05, GRID_H + 0.2, -0.1, GRID_H / 2],
    [0.05, GRID_H + 0.2, GRID_W + 0.1, GRID_H / 2],
  ] as const) {
    const bar = new THREE.Mesh(own(new THREE.BoxGeometry(w, 0.03, d)), warnMat)
    bar.position.set(x, 0.015, z)
    warn.add(bar)
  }
  scene.add(warn)

  // --- shared machine parts
  const bodyGeo = new Map<number, THREE.BufferGeometry>()
  const bodyOf = (h: number) => {
    const k = Math.round(h * 1000)
    const hit = bodyGeo.get(k)
    if (hit) return hit
    const g = own(new RoundedBoxGeometry(W, h, W, 3, 0.06))
    g.translate(0, h / 2, 0)
    bodyGeo.set(k, g)
    return g
  }
  const bodyMat = own(new THREE.MeshStandardMaterial({ color: BODY, roughness: 0.5, metalness: 0.12 }))
  const bodySelMat = own(new THREE.MeshStandardMaterial({ color: BODY_SEL, roughness: 0.45, metalness: 0.12, emissive: COLORS.select, emissiveIntensity: 0.12 }))
  const faceGeo = own(new THREE.PlaneGeometry(W - 0.06, W - 0.06))
  faceGeo.rotateX(-Math.PI / 2)
  const bandGeo = own(new THREE.BoxGeometry(W + 0.05, 0.035, W + 0.05))
  bandGeo.translate(0, 0.0175, 0)
  const portGeo = own(new THREE.SphereGeometry(0.055, 18, 12))
  const collarGeo = own(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 20))
  const portMat = {
    0: own(new THREE.MeshStandardMaterial({ color: COLORS.pass, emissive: COLORS.pass, emissiveIntensity: 0.55, roughness: 0.3 })),
    1: own(new THREE.MeshStandardMaterial({ color: COLORS.fail, emissive: COLORS.fail, emissiveIntensity: 0.55, roughness: 0.3 })),
  } as const
  const darkMat = own(new THREE.MeshStandardMaterial({ color: "#0a0b0d", roughness: 0.8 }))
  const slotGeo = own(new THREE.BoxGeometry(0.03, 0.09, 0.22))

  const blobCanvas = canvasOf(128, 128)
  {
    const g = blobCanvas.getContext("2d")!
    const r = g.createRadialGradient(64, 64, 10, 64, 64, 64)
    r.addColorStop(0, "rgba(0,0,0,0.75)")
    r.addColorStop(0.55, "rgba(0,0,0,0.4)")
    r.addColorStop(1, "rgba(0,0,0,0)")
    g.fillStyle = r
    g.fillRect(0, 0, 128, 128)
  }
  const blobMat = own(new THREE.MeshBasicMaterial({ map: own(texOf(blobCanvas, 1)), transparent: true, depthWrite: false }))
  const blobGeo = own(new THREE.PlaneGeometry(1.25, 1.25))
  blobGeo.rotateX(-Math.PI / 2)

  const ringCanvas = canvasOf(256, 256)
  {
    const g = ringCanvas.getContext("2d")!
    g.shadowColor = COLORS.select
    g.shadowBlur = 18
    g.strokeStyle = COLORS.select
    g.lineWidth = 7
    rr(g, 22, 22, 212, 212, 40)
    g.stroke()
  }
  const selMat = own(new THREE.MeshBasicMaterial({ map: own(texOf(ringCanvas, aniso)), transparent: true, depthWrite: false, toneMapped: false }))
  const selGeo = own(new THREE.PlaneGeometry(1.12, 1.12))
  selGeo.rotateX(-Math.PI / 2)

  const machines = new Map<number, MObj>()

  const makeMachine = (m: MachineSpec): MObj => {
    const group = new THREE.Group()
    const body = new THREE.Mesh(bodyOf(m.h), bodyMat)
    const faceCanvas = canvasOf(256, 256)
    const faceTex = texOf(faceCanvas, aniso)
    const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, transparent: true, toneMapped: false })
    const face = new THREE.Mesh(faceGeo, faceMat)
    face.position.y = m.h + 0.002
    const bandMat = new THREE.MeshStandardMaterial({ color: "#101114", emissive: m.color, emissiveIntensity: 0.4, roughness: 0.5 })
    const band = new THREE.Mesh(bandGeo, bandMat)
    const blob = new THREE.Mesh(blobGeo, blobMat)
    blob.position.y = 0.003
    blob.renderOrder = -1
    const select = new THREE.Mesh(selGeo, selMat)
    select.position.y = 0.006
    const ports = new THREE.Group()
    group.add(blob, band, body, face, select, ports)
    if (m.type !== "inbox") {
      const slot = new THREE.Mesh(slotGeo, darkMat)
      slot.position.set(-W / 2 + 0.008, PORT_Y, 0)
      group.add(slot)
    }
    scene.add(group)
    return { type: m.type, group, body, face, faceCtx: faceCanvas.getContext("2d")!, faceTex, faceMat, bandMat, select, ports, key: "", portKey: "" }
  }

  const dropMachine = (o: MObj) => {
    scene.remove(o.group)
    o.faceTex.dispose()
    o.faceMat.dispose()
    o.bandMat.dispose()
  }

  // --- belts
  const dashCanvas = canvasOf(64, 8)
  {
    const g = dashCanvas.getContext("2d")!
    g.fillStyle = "#000"
    g.fillRect(0, 0, 64, 8)
    g.fillStyle = "#fff"
    g.fillRect(0, 0, 26, 8)
  }
  const dashTex = own(texOf(dashCanvas, aniso))
  dashTex.wrapS = THREE.RepeatWrapping
  const belts = new Map<string, BObj>()
  const DASH = 0.17
  const toCurve = (c: BeltSpec["c"]) => new THREE.CubicBezierCurve3(...c.map((p) => new THREE.Vector3(p[0], p[1], p[2])) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3])
  const makeBelt = (b: { c: BeltSpec["c"]; fail: boolean }, radius = 0.03): BObj => {
    const curve = toCurve(b.c)
    const len = curve.getLength()
    const tex = dashTex.clone()
    tex.wrapS = THREE.RepeatWrapping
    tex.repeat.set(Math.max(1, Math.round(len / DASH)), 1)
    const mat = new THREE.MeshStandardMaterial({
      color: b.fail ? "#2a1717" : "#202227",
      emissive: b.fail ? COLORS.fail : "#a3a8b4",
      emissiveMap: tex,
      emissiveIntensity: b.fail ? 0.75 : 0.55,
      roughness: 0.55,
      metalness: 0.2,
    })
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(12, Math.round(len * 14)), radius, 8, false), mat)
    scene.add(mesh)
    return { mesh, tex, sig: b.c.flat().map((n) => n.toFixed(3)).join(",") }
  }
  const dropBelt = (o: BObj) => {
    scene.remove(o.mesh)
    o.mesh.geometry.dispose()
    ;(o.mesh.material as THREE.Material).dispose()
    o.tex.dispose()
  }

  // --- items: instanced cubes, defect/pass rings, progress bars
  const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.InstancedMesh(own(geo), own(mat), MAX_ITEMS)
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    const white = new THREE.Color("#ffffff")
    for (let k = 0; k < MAX_ITEMS; k++) m.setColorAt(k, white)
    m.count = 0
    m.frustumCulled = false
    scene.add(m)
    return m
  }
  const cubes = instanced(new RoundedBoxGeometry(ITEM_SIZE, ITEM_SIZE, ITEM_SIZE, 2, 0.022), new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.05, emissive: "#ffffff", emissiveIntensity: 0.06 }))
  const ringGeo = new THREE.TorusGeometry(0.078, 0.012, 6, 28)
  ringGeo.rotateX(-Math.PI / 2)
  const rings = instanced(ringGeo, new THREE.MeshBasicMaterial({ toneMapped: false }))
  const track = instanced(new THREE.BoxGeometry(1, 0.01, 0.03), new THREE.MeshBasicMaterial({ color: "#3a3c44", toneMapped: false }))
  const fill = instanced(new THREE.BoxGeometry(1, 0.014, 0.034), new THREE.MeshBasicMaterial({ color: "#f7f8f8", toneMapped: false }))

  // --- build ghost and link drag
  const ghostMat = own(new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.35, depthWrite: false, emissiveIntensity: 0.5 }))
  const ghost = new THREE.Mesh(own(new RoundedBoxGeometry(W, 1, W, 2, 0.06)), ghostMat)
  ghost.geometry.translate(0, 0.5, 0)
  scene.add(ghost)
  let drag: BObj | null = null
  const dragEnd = new THREE.Mesh(portGeo, portMat[0])
  scene.add(dragEnd)

  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const v = new THREE.Vector3()
  const s = new THREE.Vector3()
  const col = new THREE.Color()
  const UP = new THREE.Vector3(0, 1, 0)
  const PASS = new THREE.Color(COLORS.pass)
  const FAIL = new THREE.Color(COLORS.fail)

  return {
    resize(w, h, dpr) {
      renderer.setPixelRatio(dpr)
      renderer.setSize(Math.max(1, w), Math.max(1, h), false)
      camera.aspect = Math.max(1, w) / Math.max(1, h)
      camera.updateProjectionMatrix()
    },

    render(spec, pose, time) {
      const eye = eyeOf(pose)
      camera.position.set(eye[0], eye[1], eye[2])
      camera.lookAt(pose.tx, 0, pose.tz)
      fog.near = pose.dist * 1.6
      fog.far = pose.dist * 4.5
      warn.visible = spec.warn
      const fonts = document.fonts?.status === "loaded"
      // faces turn in quarter steps with the camera so their glyphs read upright
      const faceYaw = Math.round(pose.yaw / (Math.PI / 2)) * (Math.PI / 2)

      // machines
      const seen = new Set<number>()
      for (const m of spec.machines) {
        seen.add(m.id)
        let o = machines.get(m.id)
        if (o && o.type !== m.type) {
          dropMachine(o)
          o = undefined
        }
        if (!o) {
          o = makeMachine(m)
          machines.set(m.id, o)
        }
        o.group.position.set(m.x + 0.5, m.selected ? 0.035 : 0, m.y + 0.5)
        o.body.material = m.selected ? bodySelMat : bodyMat
        o.select.visible = m.selected
        o.face.rotation.y = faceYaw
        const key = faceKey(m, fonts)
        if (key !== o.key) {
          o.key = key
          paintFace(o.faceCtx, m)
          o.faceTex.needsUpdate = true
        }
        const band = m.needsCrew ? COLORS.fail : m.blocked ? COLORS.warn : m.color
        o.bandMat.emissive.set(band)
        o.bandMat.emissiveIntensity = m.blocked ? 0.45 + 0.55 * Math.sin(time * 4) ** 2 : m.busy ? 1.25 : 0.4
        const pk = m.ports.map((p) => p.port).join(",")
        if (pk !== o.portKey) {
          o.portKey = pk
          o.ports.clear()
          for (const p of m.ports) {
            const ball = new THREE.Mesh(portGeo, portMat[p.port])
            const collar = new THREE.Mesh(collarGeo, darkMat)
            const lx = p.p[0] - (m.x + 0.5)
            const lz = p.p[2] - (m.y + 0.5)
            ball.position.set(lx, PORT_Y, lz)
            collar.position.set(lx, PORT_Y, lz)
            collar.rotation.set(p.port === 1 ? Math.PI / 2 : 0, 0, p.port === 0 ? Math.PI / 2 : 0)
            o.ports.add(collar, ball)
          }
        }
      }
      for (const [id, o] of machines)
        if (!seen.has(id)) {
          dropMachine(o)
          machines.delete(id)
        }

      // belts
      const live = new Set<string>()
      const shift = -((time * 0.6) / DASH)
      for (const b of spec.belts) {
        live.add(b.key)
        let o = belts.get(b.key)
        const sig = b.c.flat().map((n) => n.toFixed(3)).join(",")
        if (o && o.sig !== sig) {
          dropBelt(o)
          o = undefined
        }
        if (!o) {
          o = makeBelt(b)
          belts.set(b.key, o)
        }
        o.tex.offset.x = shift % 1
      }
      for (const [k, o] of belts)
        if (!live.has(k)) {
          dropBelt(o)
          belts.delete(k)
        }

      // items
      const n = Math.min(MAX_ITEMS, spec.items.length)
      const barYaw = new THREE.Quaternion().setFromAxisAngle(UP, pose.yaw)
      let bars = 0
      let rn = 0
      for (let k = 0; k < n; k++) {
        const it = spec.items[k]!
        q.setFromAxisAngle(UP, it.spin)
        s.setScalar(Math.max(0.0001, it.scale))
        m4.compose(v.set(it.p[0], it.p[1], it.p[2]), q, s)
        cubes.setMatrixAt(k, m4)
        cubes.setColorAt(k, col.set(it.color))
        if (it.ring && it.scale > 0.05) {
          m4.compose(v.set(it.p[0], it.p[1] - (ITEM_SIZE / 2) * it.scale + 0.012, it.p[2]), q.identity(), s.setScalar(it.scale))
          rings.setMatrixAt(rn, m4)
          rings.setColorAt(rn, it.ring === "fail" ? FAIL : PASS)
          rn++
        }
        if (it.progress !== null) {
          const y = it.p[1] + ITEM_SIZE / 2 + 0.07
          m4.compose(v.set(it.p[0], y, it.p[2]), barYaw, s.set(0.17, 1, 1))
          track.setMatrixAt(bars, m4)
          const w = Math.max(0.001, 0.17 * it.progress)
          const off = new THREE.Vector3(-(0.17 - w) / 2, 0, 0).applyQuaternion(barYaw)
          m4.compose(v.set(it.p[0] + off.x, y + 0.002, it.p[2] + off.z), barYaw, s.set(w, 1, 1))
          fill.setMatrixAt(bars, m4)
          bars++
        }
      }
      cubes.count = n
      rings.count = rn
      track.count = bars
      fill.count = bars
      for (const im of [cubes, rings, track, fill]) {
        im.instanceMatrix.needsUpdate = true
        if (im.instanceColor) im.instanceColor.needsUpdate = true
      }

      // build ghost
      ghost.visible = spec.ghost !== null
      if (spec.ghost) {
        ghost.position.set(spec.ghost.x + 0.5, 0, spec.ghost.y + 0.5)
        ghost.scale.set(1, spec.ghost.h, 1)
        ghostMat.color.set(spec.ghost.color)
        ghostMat.emissive.set(spec.ghost.color)
        ghostMat.opacity = 0.3 + 0.1 * Math.sin(time * 5)
      }

      // link being dragged: rebuilt each frame while it lasts
      if (drag) {
        dropBelt(drag)
        drag = null
      }
      dragEnd.visible = spec.drag !== null
      if (spec.drag) {
        drag = makeBelt(spec.drag, 0.022)
        drag.tex.offset.x = shift % 1
        const end = spec.drag.c[3]
        dragEnd.position.set(end[0], end[1], end[2])
        dragEnd.material = portMat[spec.drag.fail ? 1 : 0]
      }

      renderer.render(scene, camera)
    },

    dispose() {
      for (const o of machines.values()) dropMachine(o)
      machines.clear()
      for (const o of belts.values()) dropBelt(o)
      belts.clear()
      if (drag) dropBelt(drag)
      for (const x of owned) x.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
