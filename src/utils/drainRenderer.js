const VERTEX_SHADER = `
attribute vec2 a_pos;
void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform vec2 u_backing;
uniform vec2 u_origin;
uniform float u_R;
uniform float u_g;
uniform float u_blur;
uniform float u_bright;
uniform float u_sat;
uniform float u_opacity;
uniform float u_scale;
uniform float u_wave;
uniform float u_phase;
const int TAPS = 12;
void main() {
  vec2 q = vec2(gl_FragCoord.x / u_backing.x, 1.0 - gl_FragCoord.y / u_backing.y) * u_res;
  vec2 d = q - u_origin;
  float rho = length(d);
  vec2 unit = rho > 0.0001 ? d / rho : vec2(0.0);

  vec2 dir = abs(unit);
  vec2 exitDist = vec2(
    (unit.x > 0.0 ? u_res.x - q.x : q.x) / max(dir.x, 0.00001),
    (unit.y > 0.0 ? u_res.y - q.y : q.y) / max(dir.y, 0.00001)
  );
  float boundary = min(exitDist.x, exitDist.y);

  float front = u_g * u_R;
  float wave = u_wave * sin(rho * 0.021 + u_phase);
  float offset = front + rho * (u_scale - 1.0) + wave;
  float dist = boundary - offset;
  float soft = max(u_blur, 0.001);
  float cover = clamp(dist / soft + 0.5, 0.0, 1.0);
  float alpha = smoothstep(0.0, 1.0, cover) * u_opacity;
  if (alpha <= 0.0005) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float edge = 1.0 - smoothstep(0.0, max(u_blur * 2.0, 1.0), dist);
  float spread = u_blur * mix(0.12, 1.0, edge);
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float k = float(i) / float(TAPS - 1) - 0.5;
    float w = exp(-k * k * 9.0);
    vec2 src = clamp(q + unit * (offset + k * spread), vec2(0.0), u_res);
    acc += texture2D(u_tex, src / u_res).rgb * w;
    wsum += w;
  }
  vec3 c = acc / wsum;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, u_sat) * u_bright;
  gl_FragColor = vec4(c * alpha, alpha);
}
`

export function createDrainRenderer({ onContextLost } = {}) {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.dataset.themeDrain = ''
  canvas.style.cssText =
    'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;pointer-events:none;'

  const gl = canvas.getContext('webgl', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
  })
  if (!gl) return null

  const uniforms = {}
  let vertexShader = null
  let fragmentShader = null
  let program = null
  let buffer = null
  let texture = null
  let lost = false
  let attached = false
  let uploadedCanvas = null
  let width = 0
  let height = 0

  const cleanupResources = () => {
    try {
      if (texture) gl.deleteTexture(texture)
      if (buffer) gl.deleteBuffer(buffer)
      if (program) gl.deleteProgram(program)
      if (vertexShader) gl.deleteShader(vertexShader)
      if (fragmentShader) gl.deleteShader(fragmentShader)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {}
  }

  try {
    const compile = (type, src) => {
      const shader = gl.createShader(type)
      if (!shader) throw new Error('Shader allocation failed')
      gl.shaderSource(shader, src)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader)
        gl.deleteShader(shader)
        throw new Error(log || 'Shader compile failed')
      }
      return shader
    }

    vertexShader = compile(gl.VERTEX_SHADER, VERTEX_SHADER)
    fragmentShader = compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER)

    program = gl.createProgram()
    if (!program) throw new Error('Program allocation failed')
    gl.attachShader(program, vertexShader)
    gl.attachShader(program, fragmentShader)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || 'Program link failed')
    }
    gl.useProgram(program)

    buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const aPos = gl.getAttribLocation(program, 'a_pos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    for (const name of [
      'u_tex',
      'u_res',
      'u_backing',
      'u_origin',
      'u_R',
      'u_g',
      'u_blur',
      'u_bright',
      'u_sat',
      'u_opacity',
      'u_scale',
      'u_wave',
      'u_phase',
    ]) {
      uniforms[name] = gl.getUniformLocation(program, name)
    }
    gl.uniform1i(uniforms.u_tex, 0)
  } catch (error) {
    console.error(error)
    cleanupResources()
    return null
  }

  const handleLost = (event) => {
    event.preventDefault()
    lost = true
    onContextLost?.()
  }
  canvas.addEventListener('webglcontextlost', handleLost)

  const setSnapshot = (snapshot) => {
    if (lost || uploadedCanvas === snapshot.canvas) return
    uploadedCanvas = snapshot.canvas
    width = snapshot.width
    height = snapshot.height
    canvas.width = snapshot.canvas.width
    canvas.height = snapshot.canvas.height
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, snapshot.canvas)
    gl.uniform2f(uniforms.u_res, width, height)
    gl.uniform2f(uniforms.u_backing, canvas.width, canvas.height)
  }

  const setOrigin = (x, y) => {
    if (lost) return
    const maxRadius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y))
    gl.uniform2f(uniforms.u_origin, x, y)
    gl.uniform1f(uniforms.u_R, maxRadius)
  }

  const show = () => {
    if (lost) return false
    if (!attached) {
      document.body.appendChild(canvas)
      attached = true
    }
    return true
  }

  const hide = () => {
    if (!attached) return
    attached = false
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas)
  }

  const smootherstep = (x) => {
    const c = Math.min(1, Math.max(0, x))
    return c * c * c * (c * (c * 6 - 15) + 10)
  }

  const FADE_START = 0.82

  const render = (t) => {
    if (lost) return
    const progress = Math.min(1, Math.max(0, t))
    const g = 1.045 * smootherstep(progress)
    const pulse = Math.max(0, Math.sin(Math.PI * progress))
    const speed = 16 * progress * progress * (1 - progress) * (1 - progress)
    const ramp = smootherstep(progress / 0.32)
    const elastic =
      Math.exp(-2.8 * progress) *
      Math.sin(progress * Math.PI * 2.6) *
      (1 - progress) *
      ramp
    const scale = 1 + 0.22 * elastic
    const squeeze = Math.max(0, scale - 1)
    const blur = 64 * Math.pow(Math.max(0, speed), 1.25)
    const wave = 10 * Math.pow(pulse, 1.2)
    const phase = progress * 16
    const bright = 1 + 0.32 * Math.pow(pulse, 1.5) + 0.8 * squeeze
    const sat = 1 + 0.14 * Math.pow(pulse, 1.5) + 0.2 * squeeze
    const fade = Math.max(0, (progress - FADE_START) / (1 - FADE_START))
    const opacity = 1 - smootherstep(fade)
    gl.uniform1f(uniforms.u_g, g)
    gl.uniform1f(uniforms.u_blur, blur)
    gl.uniform1f(uniforms.u_bright, bright)
    gl.uniform1f(uniforms.u_sat, sat)
    gl.uniform1f(uniforms.u_opacity, opacity)
    gl.uniform1f(uniforms.u_scale, scale)
    gl.uniform1f(uniforms.u_wave, wave)
    gl.uniform1f(uniforms.u_phase, phase)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  return {
    setSnapshot,
    setOrigin,
    show,
    hide,
    render,
    destroy() {
      canvas.removeEventListener('webglcontextlost', handleLost)
      hide()
      cleanupResources()
    },
  }
}
