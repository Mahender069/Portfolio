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
void main() {
  vec2 q = vec2(gl_FragCoord.x / u_backing.x, 1.0 - gl_FragCoord.y / u_backing.y) * u_res;
  vec2 d = q - u_origin;
  float rho = length(d);
  vec2 unit = rho > 0.0001 ? d / rho : vec2(0.0);
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 8; i++) {
    float k = float(i) / 7.0 - 0.5;
    vec2 src = q + unit * (u_g * u_R + k * u_blur);
    if (src.x >= 0.0 && src.x <= u_res.x && src.y >= 0.0 && src.y <= u_res.y) {
      acc += texture2D(u_tex, src / u_res).rgb;
      wsum += 1.0;
    }
  }
  float a = wsum / 8.0;
  if (wsum > 0.0) {
    vec3 c = acc / wsum;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(vec3(l), c, u_sat) * u_bright;
    float alpha = a * u_opacity;
    gl_FragColor = vec4(c * alpha, alpha);
  } else {
    gl_FragColor = vec4(0.0);
  }
}
`

export function createDrainRenderer({ onContextLost } = {}) {
  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  canvas.dataset.themeDrain = ''
  canvas.style.cssText =
    'position:fixed;inset:0;width:100vw;height:100vh;z-index:-1;pointer-events:none;'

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
    const backingWidth =
      snapshot.backingWidth ?? Math.max(1, Math.round(width * (snapshot.dpr || 1)))
    const backingHeight =
      snapshot.backingHeight ?? Math.max(1, Math.round(height * (snapshot.dpr || 1)))
    canvas.width = backingWidth
    canvas.height = backingHeight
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

  const render = (t) => {
    if (lost) return
    const g = 1.08 * Math.pow(t, 2.2)
    const blur = 56 * Math.pow(t, 2.4)
    const bright = 1 + 0.18 * t * t
    const sat = 1
    const opacity = t > 0.88 ? Math.max(0, 1 - Math.pow((t - 0.88) / 0.12, 1.5)) : 1
    gl.uniform1f(uniforms.u_g, g)
    gl.uniform1f(uniforms.u_blur, blur)
    gl.uniform1f(uniforms.u_bright, bright)
    gl.uniform1f(uniforms.u_sat, sat)
    gl.uniform1f(uniforms.u_opacity, opacity)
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
