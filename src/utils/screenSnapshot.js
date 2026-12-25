const FONT_URL_PATTERN = /url\(\s*(['"]?)([^'")]+\.woff2?(?:[?#][^'")]*)?)\1\s*\)/g
const assetCache = new Map()

function getDpr() {
  return Math.min(window.devicePixelRatio || 1, 2)
}

function getViewport() {
  const root = document.documentElement
  return {
    width: root.clientWidth || window.innerWidth,
    height: root.clientHeight || window.innerHeight,
  }
}

function buildSignature(theme, width, height, dpr, scrollY) {
  return `${theme}|${width}x${height}|${dpr}|${Math.round(scrollY)}`
}

export function snapshotSignature() {
  const theme = document.documentElement.getAttribute('data-theme') || 'light'
  const { width, height } = getViewport()
  return buildSignature(theme, width, height, getDpr(), window.scrollY)
}

function toDataUrl(url) {
  if (!url) return Promise.resolve(null)
  if (url.startsWith('data:')) return Promise.resolve(url)

  let absolute
  try {
    absolute = new URL(url, document.baseURI).href
  } catch {
    return Promise.resolve(null)
  }

  let pending = assetCache.get(absolute)
  if (!pending) {
    pending = fetch(absolute)
      .then((response) => {
        if (!response.ok) throw new Error(`Failed to load ${absolute}`)
        return response.blob()
      })
      .then(
        (blob) =>
          new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result)
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(blob)
          })
      )
      .catch(() => null)
    assetCache.set(absolute, pending)
  }
  return pending
}

function collectCss() {
  let css = ''
  const liveHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches
  for (const sheet of Array.from(document.styleSheets)) {
    let rules
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    for (const rule of Array.from(rules)) {
      if (
        liveHover &&
        rule.type === 4 &&
        /hover\s*:\s*none/.test(rule.conditionText || rule.media?.mediaText || '')
      ) {
        continue
      }
      css += `${rule.cssText}\n`
    }
  }
  return css
}

export async function captureScreenSnapshot() {
  const { width, height } = getViewport()
  const scrollY = window.scrollY
  const dpr = getDpr()
  const root = document.getElementById('root')
  if (!root || !width || !height) throw new Error('Snapshot source unavailable')

  const theme = document.documentElement.getAttribute('data-theme') || 'light'
  const htmlCs = getComputedStyle(document.documentElement)
  const bodyCs = getComputedStyle(document.body)

  let css = collectCss()
  const fontUrls = new Set()
  for (const match of css.matchAll(FONT_URL_PATTERN)) fontUrls.add(match[2])
  for (const fontUrl of fontUrls) {
    const dataUrl = await toDataUrl(fontUrl)
    if (dataUrl) css = css.split(fontUrl).join(dataUrl)
  }

  const sourceImages = Array.from(root.querySelectorAll('img'))
  const imageUrls = await Promise.all(
    sourceImages.map((img) => toDataUrl(img.currentSrc || img.src))
  )

  const htmlNs = 'http://www.w3.org/1999/xhtml'
  const outer = document.createElementNS(htmlNs, 'div')
  outer.setAttribute('data-theme', theme)
  for (let i = 0; i < htmlCs.length; i += 1) {
    const prop = htmlCs[i]
    if (prop.startsWith('--')) outer.style.setProperty(prop, htmlCs.getPropertyValue(prop))
  }
  const bodyFontSize = parseFloat(bodyCs.fontSize) || 16
  const lineHeight =
    bodyCs.lineHeight === 'normal'
      ? 'normal'
      : String(parseFloat(bodyCs.lineHeight) / bodyFontSize)
  outer.style.cssText += `;position:relative;width:${width}px;height:${height}px;overflow:hidden;background:${bodyCs.backgroundColor};color:${bodyCs.color};font-family:${bodyCs.fontFamily};font-size:${bodyCs.fontSize};line-height:${lineHeight};-webkit-font-smoothing:${bodyCs.webkitFontSmoothing};`

  const stage = document.createElementNS(htmlNs, 'div')
  stage.style.cssText = `position:absolute;left:0;top:${-scrollY}px;width:${width}px;`
  const fixedWrap = document.createElementNS(htmlNs, 'div')
  fixedWrap.style.cssText = 'position:absolute;inset:0;pointer-events:none;'

  let imageOffset = 0
  for (const child of Array.from(root.children)) {
    const position = getComputedStyle(child).position
    const clone = child.cloneNode(true)
    if (clone.querySelectorAll) {
      clone.querySelectorAll('source').forEach((node) => node.remove())
      const cloneImages = Array.from(clone.querySelectorAll('img'))
      cloneImages.forEach((img, index) => {
        const dataUrl = imageUrls[imageOffset + index]
        if (dataUrl) img.setAttribute('src', dataUrl)
        img.removeAttribute('srcset')
        img.removeAttribute('sizes')
        img.removeAttribute('loading')
      })
      imageOffset += cloneImages.length
    }
    if (child.tagName === 'NAV') fixedWrap.appendChild(clone)
    else if (position !== 'fixed') stage.appendChild(clone)
  }

  outer.appendChild(stage)
  outer.appendChild(fixedWrap)

  const styleEl = document.createElementNS(htmlNs, 'style')
  styleEl.textContent = css
  const holder = document.createElementNS(htmlNs, 'div')
  holder.appendChild(styleEl)
  holder.appendChild(outer)

  const serialized = new XMLSerializer().serializeToString(holder)
  const outWidth = Math.max(1, Math.round(width * dpr))
  const outHeight = Math.max(1, Math.round(height * dpr))
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${outWidth}" height="${outHeight}" viewBox="0 0 ${width} ${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">${serialized}</foreignObject></svg>`

  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await image.decode()

  const canvas = document.createElement('canvas')
  canvas.width = outWidth
  canvas.height = outHeight
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Snapshot canvas unavailable')
  context.drawImage(image, 0, 0, outWidth, outHeight)

  return {
    canvas,
    width,
    height,
    dpr,
    scrollY,
    signature: buildSignature(theme, width, height, dpr, scrollY),
  }
}
