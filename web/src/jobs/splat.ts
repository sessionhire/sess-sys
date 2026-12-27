import * as THREE from 'three'

/**
 * A scan of how a place looks, drawn (ADR 0337): each splat is a soft patch of colour, laid flat to the eye and mixed over
 * what's behind it, so they're put in order from the back each time the view turns. It's drawn in the same scene as the plan,
 * at the same size, and anything solid there hides what's behind it as it should. Made here rather than taken from a library,
 * as those need the page's rules loosened (ADR 0337).
 */

/** Where the splats start in the file, after its name, how many there are and the box they're in. */
export const SPLAT_START = 48

export interface SplatBox {
  low: [number, number, number]
  high: [number, number, number]
}

const WIDE = 2048

const VERTEX = `
precision highp float;
precision highp int;
precision highp usampler2D;
uniform usampler2D splats;
uniform vec3 low;
uniform vec3 span;
uniform vec2 screen;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in uint splat;
out vec2 off;
out vec4 paint;
void main() {
  gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  uvec4 s = texelFetch(splats, ivec2(int(splat) % ${WIDE}, int(splat) / ${WIDE}), 0);
  vec3 at = low + span * vec3(float(s.x & 0xffffu), float(s.x >> 16), float(s.y & 0xffffu)) / 65535.0;
  vec4 eye = modelViewMatrix * vec4(at, 1.0);
  vec4 clip = projectionMatrix * eye;
  float edge = clip.w * 1.2;
  if (eye.z > -0.05 || abs(clip.x) > edge || abs(clip.y) > edge) return;
  vec3 size = exp(vec3(float((s.y >> 16) & 0xffu), float(s.y >> 24), float(s.w & 0xffu)) / 16.0 - 10.0);
  vec3 q = (vec3(float((s.w >> 8) & 0xffu), float((s.w >> 16) & 0xffu), float(s.w >> 24)) - 128.0) / 127.0;
  float w = sqrt(max(0.0, 1.0 - dot(q, q)));
  mat3 turn = mat3(
    1.0 - 2.0 * (q.y * q.y + q.z * q.z), 2.0 * (q.x * q.y + w * q.z), 2.0 * (q.x * q.z - w * q.y),
    2.0 * (q.x * q.y - w * q.z), 1.0 - 2.0 * (q.x * q.x + q.z * q.z), 2.0 * (q.y * q.z + w * q.x),
    2.0 * (q.x * q.z + w * q.y), 2.0 * (q.y * q.z - w * q.x), 1.0 - 2.0 * (q.x * q.x + q.y * q.y));
  mat3 shape = mat3(modelViewMatrix) * mat3(turn[0] * size.x, turn[1] * size.y, turn[2] * size.z);
  // How each of its sides falls on the screen, in the screen's own dots.
  vec2 focal = vec2(projectionMatrix[0][0] * screen.x, projectionMatrix[1][1] * screen.y) * 0.5;
  float far = -eye.z;
  vec3 across = vec3(focal.x / far, 0.0, focal.x * eye.x / (far * far)) * shape;
  vec3 up = vec3(0.0, focal.y / far, focal.y * eye.y / (far * far)) * shape;
  // A little softer than a dot, so one far off doesn't flicker.
  float a = dot(across, across) + 0.3;
  float b = dot(across, up);
  float c = dot(up, up) + 0.3;
  float middle = 0.5 * (a + c);
  float apart = length(vec2(0.5 * (a - c), b));
  float longer = middle + apart;
  float shorter = max(middle - apart, 0.1);
  vec2 way = abs(b) < 1e-5 ? (a >= c ? vec2(1.0, 0.0) : vec2(0.0, 1.0)) : normalize(vec2(b, longer - a));
  vec2 one = min(sqrt(2.0 * longer), 1024.0) * way;
  vec2 other = min(sqrt(2.0 * shorter), 1024.0) * vec2(way.y, -way.x);
  off = position.xy * 2.0;
  paint = vec4(float(s.z & 0xffu), float((s.z >> 8) & 0xffu), float((s.z >> 16) & 0xffu), float(s.z >> 24)) / 255.0;
  gl_Position = clip + vec4((off.x * one + off.y * other) * 2.0 / screen * clip.w, 0.0, 0.0);
}`

const FRAGMENT = `
precision highp float;
in vec2 off;
in vec4 paint;
out vec4 colour;
void main() {
  float out2 = dot(off, off);
  if (out2 > 4.0) discard;
  float solid = exp(-out2) * paint.a;
  colour = vec4(paint.rgb * solid, solid);
}`

export interface DrawnSplat {
  mesh: THREE.Mesh
  box: SplatBox
  /** Puts them in order for where it's seen from. Called before each drawing. */
  sort: (camera: THREE.Camera) => void
  dispose: () => void
}

/** The file as this app keeps it, ready to go in a scene. */
export function drawSplat(file: ArrayBuffer): DrawnSplat {
  const v = new DataView(file)
  const count = v.getUint32(8, true)
  if (count < 1 || SPLAT_START + count * 16 > file.byteLength) throw new Error("That scan can't be drawn. Remove it and add it again.")
  const read = (at: number) => [0, 4, 8].map((i) => v.getFloat32(at + i, true)) as [number, number, number]
  const box = { low: read(16), high: read(28) }
  const span = box.high.map((h, i) => h - box.low[i]!) as [number, number, number]
  const high = Math.ceil(count / WIDE)
  const texels = new Uint32Array(WIDE * high * 4)
  texels.set(new Uint32Array(file, SPLAT_START, count * 4))
  const places = new Uint16Array(file, SPLAT_START, count * 8)

  const texture = new THREE.DataTexture(texels, WIDE, high, THREE.RGBAIntegerFormat, THREE.UnsignedIntType)
  texture.internalFormat = 'RGBA32UI'
  texture.needsUpdate = true
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  const order = new THREE.InstancedBufferAttribute(new Uint32Array(count).map((_, i) => i), 1)
  order.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('splat', order)
  geometry.instanceCount = count
  const screen = new THREE.Vector2(1, 1)
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { splats: { value: texture }, low: { value: new THREE.Vector3(...box.low) }, span: { value: new THREE.Vector3(...span) }, screen: { value: screen } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.frustumCulled = false
  // Nothing is measured from it, nor put down on it.
  mesh.raycast = () => undefined
  mesh.onBeforeRender = (renderer) => void renderer.getDrawingBufferSize(screen)

  const STEPS = 65_536
  const depths = new Uint16Array(count)
  const starts = new Uint32Array(STEPS + 1)
  const from = new THREE.Vector3()
  const last = new THREE.Vector3()
  return {
    mesh,
    box,
    sort(camera) {
      // Which way the eye faces, as the scan itself is turned.
      mesh.updateWorldMatrix(true, false)
      from.set(0, 0, -1).transformDirection(camera.matrixWorld).transformDirection(new THREE.Matrix4().copy(mesh.matrixWorld).invert())
      if (from.dot(last) > 0.9995) return
      last.copy(from)
      const [a, b, c] = [from.x * span[0], from.y * span[1], from.z * span[2]]
      const [nearest, furthest] = [Math.min(0, a) + Math.min(0, b) + Math.min(0, c), Math.max(0, a) + Math.max(0, b) + Math.max(0, c)]
      const scale = (STEPS - 1) / Math.max(1e-6, furthest - nearest)
      const [ka, kb, kc] = [(a * scale) / 65535, (b * scale) / 65535, (c * scale) / 65535]
      starts.fill(0)
      for (let i = 0; i < count; i++) {
        // The furthest first.
        depths[i] = STEPS - 1 - Math.max(0, Math.min(STEPS - 1, places[i * 8]! * ka + places[i * 8 + 1]! * kb + places[i * 8 + 2]! * kc - nearest * scale))
        starts[depths[i]! + 1]!++
      }
      for (let i = 0; i < STEPS; i++) starts[i + 1]! += starts[i]!
      const to = order.array as Uint32Array
      for (let i = 0; i < count; i++) to[starts[depths[i]!]!++] = i
      order.needsUpdate = true
    },
    dispose() {
      texture.dispose()
      geometry.dispose()
      material.dispose()
    },
  }
}
