import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { extname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { inflateRawSync } from 'node:zlib'

export const PRINT_PROFILES = [
  { id: 'pla', label: 'PLA', densityGcm3: 1.24, pricePerKg: 120, nozzleMm: 0.4, layerMm: 0.2, speedMmS: 60, wallMm: 1.2, supports: false },
  { id: 'petg', label: 'PETG', densityGcm3: 1.27, pricePerKg: 140, nozzleMm: 0.4, layerMm: 0.2, speedMmS: 45, wallMm: 1.2, supports: false },
  { id: 'abs', label: 'ABS', densityGcm3: 1.04, pricePerKg: 130, nozzleMm: 0.4, layerMm: 0.2, speedMmS: 50, wallMm: 1.2, supports: true },
  { id: 'tpu', label: 'TPU', densityGcm3: 1.21, pricePerKg: 180, nozzleMm: 0.4, layerMm: 0.2, speedMmS: 25, wallMm: 1.2, supports: false },
]

export const PRINTERS = [
  { id: 'bambu-a1-mini', label: 'Bambu Lab A1 mini', x: 180, y: 180, z: 180 },
  { id: 'prusa-mk4', label: 'Prusa MK4', x: 250, y: 210, z: 220 },
  { id: 'ender-3', label: 'Ender-3', x: 220, y: 220, z: 250 },
  { id: 'custom-220', label: 'Generic 220³', x: 220, y: 220, z: 220 },
]

export function findPrintProfile(id) {
  return PRINT_PROFILES.find((entry) => entry.id === id) || PRINT_PROFILES[0]
}

export function findPrinter(id) {
  return PRINTERS.find((entry) => entry.id === id) || PRINTERS[3]
}

function readStlBuffer(path) {
  const buffer = readFileSync(path)
  if (buffer.length < 84) throw new Error('STL 文件过小或不是有效 STL。')
  const count = buffer.readUInt32LE(80)
  if (count > 0 && buffer.length === 84 + count * 50) {
    const triangles = []
    for (let index = 0; index < count; index += 1) {
      const offset = 84 + index * 50
      const vertices = []
      for (let vertex = 0; vertex < 3; vertex += 1) {
        const base = offset + 12 + vertex * 12
        vertices.push([buffer.readFloatLE(base), buffer.readFloatLE(base + 4), buffer.readFloatLE(base + 8)])
      }
      triangles.push(vertices)
    }
    return { binary: true, triangles }
  }
  const text = buffer.toString('utf8')
  if (/facet\s+normal/i.test(text) === false) throw new Error('无法识别 STL：既不是二进制也不是 ASCII。')
  const vertices = []
  const regex = /vertex\s+(-?[\d.]+(?:[eE][+-]?\d+)?)\s+(-?[\d.]+(?:[eE][+-]?\d+)?)\s+(-?[\d.]+(?:[eE][+-]?\d+)?)/g
  let match
  while ((match = regex.exec(text)) !== null) vertices.push([Number(match[1]), Number(match[2]), Number(match[3])])
  const triangles = []
  for (let index = 0; index + 2 < vertices.length; index += 3) triangles.push([vertices[index], vertices[index + 1], vertices[index + 2]])
  if (triangles.length === 0) throw new Error('STL 没有可解析的三角面。')
  return { binary: false, triangles }
}

function readObj(path) {
  const text = readFileSync(path, 'utf8')
  const vertices = []
  const triangles = []
  for (const line of text.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/)
    if (parts[0] === 'v' && parts.length >= 4) vertices.push([Number(parts[1]), Number(parts[2]), Number(parts[3])])
    else if (parts[0] === 'f' && parts.length >= 4) {
      const indices = parts.slice(1).map((entry) => Number(entry.split('/')[0])).filter((index) => Number.isInteger(index))
      for (let index = 1; index + 1 < indices.length; index += 1) {
        const a = vertices[indices[0] - 1]
        const b = vertices[indices[index] - 1]
        const c = vertices[indices[index + 1] - 1]
        if (a !== undefined && b !== undefined && c !== undefined) triangles.push([a, b, c])
      }
    }
  }
  if (triangles.length === 0) throw new Error('OBJ 没有可解析的三角面（需要三角化面）。')
  return triangles
}

function findModelFile(root) {
  if (existsSync(root) === false) return undefined
  for (const name of readdirSync(root)) {
    const path = join(root, name)
    if (statSync(path).isDirectory()) {
      const found = findModelFile(path)
      if (found !== undefined) return found
    } else if (/\.model$/i.test(name)) return path
  }
  return undefined
}

function applyTransform(point, transform) {
  if (transform.length < 12) return point
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22, m30, m31, m32] = transform
  return [
    point[0] * m00 + point[1] * m10 + point[2] * m20 + m30,
    point[0] * m01 + point[1] * m11 + point[2] * m21 + m31,
    point[0] * m02 + point[1] * m12 + point[2] * m22 + m32,
  ]
}

function readZipEntries(buffer) {
  let eocd = -1
  const min = Math.max(0, buffer.length - 65557)
  for (let cursor = buffer.length - 22; cursor >= min; cursor -= 1) {
    if (buffer.readUInt32LE(cursor) === 0x06054b50) { eocd = cursor; break }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP/3MF。')
  const count = buffer.readUInt16LE(eocd + 10)
  const centralOffset = buffer.readUInt32LE(eocd + 16)
  const entries = []
  let cursor = centralOffset
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) break
    const method = buffer.readUInt16LE(cursor + 10)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const uncompressedSize = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString('utf8').replace(/\\/g, '/')
    cursor += 46 + nameLength + extraLength + commentLength
    if (name.endsWith('/') || localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) continue
    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize)
    let data
    if (method === 0) data = compressed
    else if (method === 8) data = inflateRawSync(compressed)
    else continue
    if (uncompressedSize > 0 && data.length !== uncompressedSize) continue
    entries.push({ name, data })
  }
  return entries
}

function read3mfModelXml(path) {
  try {
    const entries = readZipEntries(readFileSync(path))
    const model = entries.find((entry) => /(^|\/)3dmodel\.model$/i.test(entry.name)) || entries.find((entry) => /\.model$/i.test(entry.name))
    if (model !== undefined) return model.data.toString('utf8')
  } catch { /* fall back to bsdtar for unusual archives */ }
  const temp = mkdtempSync(join(tmpdir(), 'print-3mf-'))
  try {
    const extracted = spawnSync('tar', ['-xf', path, '-C', temp], { encoding: 'utf8', windowsHide: true, timeout: 30000 })
    if (extracted.status !== 0) throw new Error('3MF 解包失败：' + String(extracted.stderr || '').slice(-400))
    const modelPath = findModelFile(temp)
    if (modelPath === undefined) throw new Error('3MF 内没有 .model 文件。')
    return readFileSync(modelPath, 'utf8')
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

function parse3mf(path) {
  try {
    const xml = read3mfModelXml(path)
    const materials = []
    const materialGroups = new Map()
    const materialRegex = /<basematerials\b([^>]*)>([\s\S]*?)<\/basematerials>/g
    let materialMatch
    while ((materialMatch = materialRegex.exec(xml)) !== null) {
      const groupId = /id="([^"]+)"/.exec(materialMatch[1])?.[1]
      const colors = []
      const baseRegex = /<base\b([^>]*)\/?>/g
      let baseMatch
      while ((baseMatch = baseRegex.exec(materialMatch[2])) !== null) {
        const attrs = baseMatch[1]
        const material = { name: /name="([^"]+)"/.exec(attrs)?.[1] || 'material-' + materials.length, color: /displaycolor="([^"]+)"/.exec(attrs)?.[1] || '#CCCCCC' }
        materials.push(material)
        colors.push(material)
      }
      if (groupId !== undefined) materialGroups.set(String(groupId), colors)
    }
    function colorAt(pid, pindex) {
      const group = materialGroups.get(String(pid))
      if (group === undefined) return undefined
      return group[Math.max(0, pindex)]?.color
    }
    function materialColor(attrs) {
      const pid = /pid="([^"]+)"/.exec(attrs)?.[1]
      const pindex = Number(/pindex="([^"]+)"/.exec(attrs)?.[1] || 0)
      return pid === undefined ? undefined : colorAt(pid, pindex)
    }
    const objects = new Map()
    const objectRegex = /<object\b([^>]*)>([\s\S]*?)<\/object>/g
    let objectMatch
    while ((objectMatch = objectRegex.exec(xml)) !== null) {
      const attrs = objectMatch[1]
      const id = /id="([^"]+)"/.exec(attrs)?.[1]
      if (id === undefined) continue
      const body = objectMatch[2]
      const color = materialColor(attrs)
      const vertices = []
      const vertexRegex = /<vertex\b([^>]*)\/?>/g
      let vertexMatch
      while ((vertexMatch = vertexRegex.exec(body)) !== null) {
        const a = vertexMatch[1]
        vertices.push([Number(/x="([^"]+)"/.exec(a)?.[1] || 0), Number(/y="([^"]+)"/.exec(a)?.[1] || 0), Number(/z="([^"]+)"/.exec(a)?.[1] || 0)])
      }
      const triangles = []
      const triangleColors = []
      const triangleRegex = /<triangle\b([^>]*)\/?>/g
      let triangleMatch
      while ((triangleMatch = triangleRegex.exec(body)) !== null) {
        const a = triangleMatch[1]
        const v1 = Number(/v1="([^"]+)"/.exec(a)?.[1])
        const v2 = Number(/v2="([^"]+)"/.exec(a)?.[1])
        const v3 = Number(/v3="([^"]+)"/.exec(a)?.[1])
        if (vertices[v1] === undefined || vertices[v2] === undefined || vertices[v3] === undefined) continue
        const pid = /pid="([^"]+)"/.exec(a)?.[1] || /pid="([^"]+)"/.exec(attrs)?.[1]
        const p1 = Number(/p1="([^"]+)"/.exec(a)?.[1] || /pindex="([^"]+)"/.exec(attrs)?.[1] || 0)
        triangles.push([vertices[v1], vertices[v2], vertices[v3]])
        triangleColors.push(pid === undefined ? color : colorAt(pid, p1) || color)
      }
      if (triangles.length > 0) objects.set(id, { id, triangles, triangleColors, color: color || triangleColors.find((entry) => entry !== undefined), name: /name="([^"]+)"/.exec(attrs)?.[1] || id })
    }
    if (objects.size === 0) throw new Error('3MF 没有可解析的网格对象。')
    const parts = []
    const itemRegex = /<item\b([^>]*)\/?>/g
    let itemMatch
    while ((itemMatch = itemRegex.exec(xml)) !== null) {
      const attrs = itemMatch[1]
      const objectId = /objectid="([^"]+)"/.exec(attrs)?.[1]
      if (objectId === undefined || objects.has(objectId) === false) continue
      const transform = /transform="([^"]+)"/.exec(attrs)?.[1]
      const matrix = transform === undefined ? [] : transform.trim().split(/\s+/).map(Number)
      const source = objects.get(objectId)
      parts.push({ id: objectId, name: source.name, color: source.color, triangleColors: source.triangleColors, triangles: source.triangles.map((triangle) => triangle.map((point) => applyTransform(point, matrix))) })
    }
    if (parts.length === 0) for (const object of objects.values()) parts.push({ id: object.id, name: object.name, color: object.color, triangleColors: object.triangleColors, triangles: object.triangles })
    const triangles = parts.flatMap((part) => part.triangles)
    const triangleColors = parts.flatMap((part) => part.triangleColors || [])
    return { triangles, triangleColors, parts, materials }
  } catch (error) {
    throw error
  }
}

function rotatePoint(point, degrees) {
  const rx = (degrees.x * Math.PI) / 180
  const ry = (degrees.y * Math.PI) / 180
  const rz = (degrees.z * Math.PI) / 180
  let [x, y, z] = point
  let temp = y * Math.cos(rx) - z * Math.sin(rx)
  z = y * Math.sin(rx) + z * Math.cos(rx)
  y = temp
  temp = x * Math.cos(ry) + z * Math.sin(ry)
  z = -x * Math.sin(ry) + z * Math.cos(ry)
  x = temp
  temp = x * Math.cos(rz) - y * Math.sin(rz)
  y = x * Math.sin(rz) + y * Math.cos(rz)
  x = temp
  return [x, y, z]
}

function rotateTriangles(triangles, degrees) {
  return triangles.map((triangle) => triangle.map((point) => rotatePoint(point, degrees)))
}

function metricsOf(triangles, overhangAngle, buildVolume) {
  let min = [Infinity, Infinity, Infinity]
  let max = [-Infinity, -Infinity, -Infinity]
  let volume = 0
  let area = 0
  let overhang = 0
  const edges = new Map()
  const normals = []
  for (const triangle of triangles) {
    for (const point of triangle) {
      min = [Math.min(min[0], point[0]), Math.min(min[1], point[1]), Math.min(min[2], point[2])]
      max = [Math.max(max[0], point[0]), Math.max(max[1], point[1]), Math.max(max[2], point[2])]
    }
    const [a, b, c] = triangle
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const cross = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]]
    const length = Math.hypot(cross[0], cross[1], cross[2])
    area += length / 2
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
    if (length > 0) normals.push({ normal: cross.map((value) => value / length), area: length / 2, centroid: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3] })
    const keys = triangle.map((point) => point.map((value) => Math.round(value * 1000) / 1000).join(','))
    for (let index = 0; index < 3; index += 1) {
      const first = keys[index]
      const second = keys[(index + 1) % 3]
      const key = first < second ? first + '|' + second : second + '|' + first
      edges.set(key, (edges.get(key) || 0) + 1)
    }
  }
  const threshold = -Math.cos((Math.min(80, Math.max(0, overhangAngle)) * Math.PI) / 180)
  for (const entry of normals) {
    if (entry.normal[2] < threshold && entry.centroid[2] > min[2] + 0.01) overhang += entry.area
  }
  const boundaryEdges = Array.from(edges.values()).filter((count) => count === 1).length
  const nonManifoldEdges = Array.from(edges.values()).filter((count) => count > 2).length
  const dimensions = [max[0] - min[0], max[1] - min[1], max[2] - min[2]]
  const fits = buildVolume === undefined ? true : dimensions[0] <= buildVolume.x + 0.01 && dimensions[1] <= buildVolume.y + 0.01 && dimensions[2] <= buildVolume.z + 0.01
  return {
    bbox: { min, max },
    dimensions: { x: Math.round(dimensions[0] * 100) / 100, y: Math.round(dimensions[1] * 100) / 100, z: Math.round(dimensions[2] * 100) / 100 },
    volumeMm3: Math.abs(volume),
    surfaceAreaMm2: area,
    overhangAreaMm2: overhang,
    overhangRatio: area > 0 ? overhang / area : 0,
    boundaryEdges,
    nonManifoldEdges,
    watertight: boundaryEdges === 0 && nonManifoldEdges === 0,
    fits,
    triangles: triangles.length,
    usedTriangles: normals.length,
  }
}

function supportCellsOf(triangles, metrics, overhangAngle) {
  const threshold = -Math.cos((Math.min(80, Math.max(0, overhangAngle)) * Math.PI) / 180)
  const cell = Math.max(2, Math.max(metrics.dimensions.x, metrics.dimensions.y) / 40)
  const cells = new Map()
  for (const triangle of triangles) {
    const [a, b, c] = triangle
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const cross = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]]
    const length = Math.hypot(cross[0], cross[1], cross[2])
    if (length === 0) continue
    const normalZ = cross[2] / length
    if (normalZ >= threshold) continue
    const cx = (a[0] + b[0] + c[0]) / 3
    const cy = (a[1] + b[1] + c[1]) / 3
    const cz = (a[2] + b[2] + c[2]) / 3
    if (cz <= metrics.bbox.min[2] + 0.01) continue
    const key = Math.floor(cx / cell) + ':' + Math.floor(cy / cell)
    const entry = cells.get(key) || { x: Math.floor(cx / cell) * cell, y: Math.floor(cy / cell) * cell, area: 0 }
    entry.area += length / 2
    cells.set(key, entry)
  }
  return Array.from(cells.values()).sort((a, b) => b.area - a.area).slice(0, 300)
}

export function inspectPrintModel(path, options = {}) {  if (existsSync(path) === false) return { ok: false, error: '模型不存在：' + String(path) }
  const extension = extname(path).toLowerCase()
  if (extension !== '.stl' && extension !== '.obj' && extension !== '.3mf') return { ok: false, error: '打印审阅支持 STL/OBJ/3MF。' }
  let triangles
  let parts = []
  let materials = []
  let triangleColors = []
  try {
    if (extension === '.obj') triangles = readObj(path)
    else if (extension === '.3mf') {
      const parsed = parse3mf(path)
      triangles = parsed.triangles
      parts = parsed.parts
      materials = parsed.materials
      triangleColors = parsed.triangleColors
    } else triangles = readStlBuffer(path).triangles
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  const profile = findPrintProfile(options.profileId)
  const printer = findPrinter(options.printerId)
  const metrics = metricsOf(triangles, options.overhangAngle === undefined ? 45 : options.overhangAngle, { x: printer.x, y: printer.y, z: printer.z })
  const supportCells = supportCellsOf(triangles, metrics, options.overhangAngle === undefined ? 45 : options.overhangAngle)
  const colorSummary = Array.from(new Set(triangleColors.filter((color) => typeof color === 'string')))
  return { ok: true, path, format: extension.slice(1), profile, printer, materials, colorCount: colorSummary.length, colors: colorSummary, parts: parts.map((part) => ({ id: part.id, name: part.name, color: part.color || null, triangles: part.triangles.length })), supportCells, ...metrics }
}

export function preflightPrintModel(model, options = {}) {
  if (model === null || model === undefined || model.ok !== true) return model
  const findings = []
  if (model.watertight !== true) findings.push({ ruleId: 'print.watertight', severity: 'error', where: 'mesh', expected: 'closed manifold', actual: String(model.boundaryEdges) + ' boundary / ' + String(model.nonManifoldEdges) + ' non-manifold edges', fix: '在 CAD/网格修复工具中补洞并移除多余面。' })
  if (model.fits !== true) findings.push({ ruleId: 'print.build-volume', severity: 'error', where: 'dimensions', expected: model.printer.x + '×' + model.printer.y + '×' + model.printer.z + 'mm', actual: model.dimensions.x + '×' + model.dimensions.y + '×' + model.dimensions.z + 'mm', fix: '缩小、拆分或更换打印机。' })
  if (model.dimensions.x < 1 || model.dimensions.y < 1 || model.dimensions.z < 1) findings.push({ ruleId: 'print.units', severity: 'warning', where: 'dimensions', expected: 'mm-scale model', actual: model.dimensions.x + '×' + model.dimensions.y + '×' + model.dimensions.z + 'mm', fix: '确认单位；必要时按 10 或 25.4 缩放。' })
  if (model.overhangRatio > 0.15) findings.push({ ruleId: 'print.overhang', severity: 'warning', where: 'mesh', expected: '<= 15% overhang area', actual: Math.round(model.overhangRatio * 100) + '%', fix: '旋转模型或启用支撑；最大悬垂角建议 45°。' })
  if (model.triangles < 12) findings.push({ ruleId: 'print.triangles', severity: 'warning', where: 'mesh', expected: '>= 12 triangles', actual: String(model.triangles), fix: '确认模型没有缺失面。' })
  const errors = findings.filter((finding) => finding.severity === 'error').length
  const warnings = findings.filter((finding) => finding.severity === 'warning').length
  return { ok: true, verdict: errors > 0 ? 'fail' : warnings > 0 ? 'warn' : 'pass', score: Math.max(0, 100 - errors * 22 - warnings * 6), findings, counts: { errors, warnings, infos: 0 }, manual: ['确认壁厚/最小特征', '确认公差与装配间隙', '确认支撑接触面质量'] }
}

export function orientPrintModel(model, options = {}) {
  if (model === null || model === undefined || model.ok !== true) return model
  if (model.triangles > 150000) return { ok: false, error: '模型三角面过多，方向搜索跳过；请先简化网格。' }
  const path = model.path
  let triangles
  try {
    const extension = extname(path).toLowerCase()
    triangles = extension === '.obj' ? readObj(path) : readStlBuffer(path).triangles
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  let best = null
  for (const rx of [0, 90, 180, 270]) {
    for (const ry of [0, 90, 180, 270]) {
      for (const rz of [0, 90, 180, 270]) {
        const rotated = rotateTriangles(triangles, { x: rx, y: ry, z: rz })
        const metrics = metricsOf(rotated, options.overhangAngle === undefined ? 45 : options.overhangAngle, { x: model.printer.x, y: model.printer.y, z: model.printer.z })
        const score = metrics.overhangRatio * 100 + metrics.dimensions.z * 0.08 + (metrics.fits ? 0 : 100)
        if (best === null || score < best.score) best = { rotation: { x: rx, y: ry, z: rz }, metrics, score: Math.round(score * 100) / 100 }
      }
    }
  }
  return { ok: true, best, candidates: 64 }
}

export function estimatePrint(model, options = {}) {
  if (model === null || model === undefined || model.ok !== true) return model
  const profile = findPrintProfile(options.profileId || model.profile?.id)
  const printer = findPrinter(options.printerId || model.printer?.id)
  const infill = Math.max(0, Math.min(100, Number(options.infill) || 20))
  const wall = Math.max(0.4, Number(options.wallMm) || profile.wallMm)
  const volume = Math.max(0.001, model.volumeMm3)
  const shellVolume = Math.min(volume, model.surfaceAreaMm2 * wall)
  const infillVolume = Math.max(0, (volume - shellVolume) * (infill / 100))
  const materialVolume = shellVolume + infillVolume
  const mass = (materialVolume / 1000) * profile.densityGcm3
  const layerMm = Math.max(0.05, Number(options.layerMm) || profile.layerMm)
  const flowMm3S = profile.speedMmS * (profile.nozzleMm * 1.05) * layerMm * 0.75
  const timeHours = materialVolume / (Math.max(0.1, flowMm3S) * 3600)
  const materialCost = (mass / 1000) * profile.pricePerKg
  const energyCost = timeHours * 0.12 * 0.6
  return {
    ok: true,
    profile: profile.id,
    printer: printer.id,
    infill,
    wallMm: wall,
    materialVolumeMm3: Math.round(materialVolume * 10) / 10,
    massG: Math.round(mass * 10) / 10,
    timeHours: Math.round(timeHours * 100) / 100,
    materialCost: Math.round(materialCost * 100) / 100,
    energyCost: Math.round(energyCost * 100) / 100,
    estimatedCost: Math.round((materialCost + energyCost) * 100) / 100,
    currency: 'CNY',
    note: '体积/时间/费用为几何估算，不含支撑、失败重打与后处理。',
  }
}

function localSlicerPaths() {
  const pluginRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
  const roots = [process.env.PRINT_SLICER_PATH, process.env.PRUSA_SLICER_PATH, resolve(process.cwd(), '.tools'), resolve(pluginRoot, '.tools')].filter((entry) => typeof entry === 'string' && entry !== '')
  const configPath = resolve(pluginRoot, '.print-hub', 'slicer.json')
  if (existsSync(configPath)) {
    try {
      const config = JSON.parse(readFileSync(configPath, 'utf8'))
      if (typeof config.path === 'string' && config.path !== '') roots.unshift(config.path)
    } catch { /* ignore malformed local config */ }
  }
  const names = new Set(['prusa-slicer-console.exe', 'prusa-slicer.exe', 'orca-slicer.exe', 'bambu-studio.exe', 'curaengine.exe'])
  const found = []
  function walk(directory, depth) {
    if (depth > 4 || existsSync(directory) === false) return
    let entries
    try { entries = readdirSync(directory) } catch { return }
    for (const name of entries) {
      const path = join(directory, name)
      let info
      try { info = statSync(path) } catch { continue }
      if (info.isDirectory()) walk(path, depth + 1)
      else if (names.has(name.toLowerCase())) found.push(path)
    }
  }
  for (const root of roots) {
    if (existsSync(root) === false) continue
    const info = statSync(root)
    if (info.isDirectory()) walk(root, 0)
    else found.push(root)
  }
  return Array.from(new Set(found))
}

export function slicerStatus() {
  const candidates = [
    { id: 'prusa-slicer', label: 'PrusaSlicer', commands: ['prusa-slicer', 'PrusaSlicer'], paths: ['C:/Program Files/Prusa3D/PrusaSlicer/prusa-slicer.exe'] },
    { id: 'orca-slicer', label: 'OrcaSlicer', commands: ['orca-slicer', 'OrcaSlicer'], paths: ['C:/Program Files/OrcaSlicer/orca-slicer.exe'] },
    { id: 'cura', label: 'Ultimaker Cura', commands: ['cura', 'Cura'], paths: ['C:/Program Files/Ultimaker Cura 5.0.0/Cura.exe'] },
    { id: 'bambu-studio', label: 'Bambu Studio', commands: ['bambu-studio'], paths: ['C:/Program Files/Bambu Studio/bambu-studio.exe'] },
  ]
  const available = []
  for (const candidate of candidates) {
    for (const path of candidate.paths) {
      if (existsSync(path)) { available.push({ id: candidate.id, label: candidate.label, path }); break }
    }
  }
  const localPaths = localSlicerPaths()
  for (const path of localPaths) {
    const lower = path.toLowerCase()
    if (lower.endsWith('prusa-slicer.exe') && localPaths.some((entry) => entry.toLowerCase().endsWith('prusa-slicer-console.exe'))) continue
    const id = lower.includes('orca') ? 'orca-slicer' : lower.includes('bambu') ? 'bambu-studio' : lower.includes('cura') ? 'cura' : 'prusa-slicer'
    const label = id === 'orca-slicer' ? 'OrcaSlicer' : id === 'bambu-studio' ? 'Bambu Studio' : id === 'cura' ? 'Ultimaker Cura' : 'PrusaSlicer (local)'
    if (available.some((entry) => entry.path === path) === false) available.push({ id, label, path })
  }
  return { ok: true, available, count: available.length, note: available.length === 0 ? '未探测到切片器；print-hub 只输出打印计划与预检，不自动切片。' : '检测到切片器；print-hub 仍不自动执行切片，避免覆盖用户配置。' }
}

export function slicerDryRun(options = {}) {
  const customPath = typeof options.slicerPath === 'string' && options.slicerPath.trim() !== '' ? options.slicerPath.trim() : ''
  const status = slicerStatus()
  const slicer = customPath !== '' ? { id: 'custom', label: 'Custom slicer', path: customPath } : status.available[0]
  if (slicer === undefined) return { ok: true, available: false, dryRun: false, note: '未探测到切片器，无法执行 CLI dry-run。可传 slicerPath 指定可执行文件。' }
  if (existsSync(slicer.path) === false) return { ok: false, available: true, dryRun: false, slicer: slicer.label, path: slicer.path, note: '切片器路径不存在。' }
  const result = spawnSync(slicer.path, ['--help'], { encoding: 'utf8', windowsHide: true, timeout: 15000 })
  const output = String(result.stdout || result.stderr || '')
  const ok = result.status === 0 || /Usage:|PrusaSlicer-|OrcaSlicer|CuraEngine|Bambu Studio/i.test(output)
  return { ok, available: true, dryRun: true, slicer: slicer.label, path: slicer.path, probe: '--help', exitCode: result.status, output: output.slice(0, 1200), note: '只调用 --help 验证 CLI，不读取模型、不生成 G-code。' }
}

export function repairSuggestions(model) {
  if (model === null || model === undefined || model.ok !== true) return model
  const suggestions = []
  if (model.boundaryEdges > 0) suggestions.push({ severity: 'error', issue: '开放边 ' + model.boundaryEdges + ' 条', action: '补洞并重新导出水密网格', tools: ['Blender', '3D Builder', 'Netfabb'] })
  if (model.nonManifoldEdges > 0) suggestions.push({ severity: 'error', issue: '非流形边 ' + model.nonManifoldEdges + ' 条', action: '合并重复顶点、删除内部面或修复交叉面', tools: ['Blender', 'Meshmixer', 'Netfabb'] })
  if (model.dimensions.x < 1 || model.dimensions.y < 1 || model.dimensions.z < 1) suggestions.push({ severity: 'warning', issue: '尺寸接近零', action: '检查导出单位并按 10/25.4 缩放', tools: ['Blender', 'CAD 导出设置'] })
  if (model.overhangRatio > 0.15) suggestions.push({ severity: 'warning', issue: '悬垂面积 ' + Math.round(model.overhangRatio * 100) + '%', action: '旋转模型或启用支撑；优先把大面朝下', tools: ['print_studio orient', '切片器支撑'] })
  if (model.triangles < 12) suggestions.push({ severity: 'warning', issue: '三角面过少', action: '确认没有缺失面或退化面', tools: ['Blender', 'Meshmixer'] })
  return { ok: true, suggestions, count: suggestions.length, note: '自动建议不执行修复；保存前在外部工具确认。' }
}

export function supportPlan(model, options = {}) {
  if (model === null || model === undefined || model.ok !== true) return model
  const style = options.supportStyle === 'tree' ? 'tree' : 'linear'
  const density = Math.max(5, Math.min(50, Number(options.supportDensity) || 15))
  const profile = findPrintProfile(options.profileId || model.profile?.id)
  const cells = model.supportCells || []
  const overhangArea = Math.max(0, model.overhangAreaMm2 || 0)
  const supportVolume = overhangArea * Math.max(2, model.dimensions.z) * 0.16 * (density / 15)
  const mass = (supportVolume / 1000) * profile.densityGcm3
  return {
    ok: true,
    needed: overhangArea > 0 && options.supports !== false,
    style,
    density,
    overhangAngle: Number(options.overhangAngle) || 45,
    contactAreaMm2: Math.round(overhangArea * 10) / 10,
    supportCells: cells.length,
    supportPoints: Math.max(0, Math.round(cells.length * 1.6)),
    supportVolumeMm3: Math.round(supportVolume * 10) / 10,
    supportMassG: Math.round(mass * 10) / 10,
    note: '支撑参数为估算，不含真实支撑生成；需要切片器或支撑生成工具确认。',
  }
}

export function supportPreviewSvg(model) {
  if (model === null || model === undefined || model.ok !== true) return ''
  const width = 420
  const height = 420
  const pad = 20
  const span = Math.max(1, model.dimensions.x, model.dimensions.y)
  const scale = (Math.min(width, height) - pad * 2) / span
  const ox = pad + (Math.min(width, height) - model.dimensions.x * scale) / 2
  const oy = pad + (Math.min(width, height) - model.dimensions.y * scale) / 2
  const cells = (model.supportCells || []).map((cell) => '<rect x="' + (ox + cell.x * scale) + '" y="' + (oy + cell.y * scale) + '" width="' + Math.max(2, cell.area > 0 ? Math.sqrt(cell.area) * scale : 2) + '" height="' + Math.max(2, cell.area > 0 ? Math.sqrt(cell.area) * scale : 2) + '" fill="#FF6B35" opacity="0.62"/>').join('')
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '"><rect width="100%" height="100%" fill="#101218"/><rect x="' + ox + '" y="' + oy + '" width="' + (model.dimensions.x * scale) + '" height="' + (model.dimensions.y * scale) + '" fill="none" stroke="#9CA5B4" stroke-dasharray="4 4"/>' + cells + '<text x="' + pad + '" y="' + (height - 8) + '" fill="#9CA5B4" font-family="Arial" font-size="10">support need · top view · ' + String(model.supportCells?.length || 0) + ' cells</text></svg>'
}

export function platePrint(specs, options = {}) {
  const printer = findPrinter(options.printerId)
  const margin = Math.max(2, Number(options.marginMm) || 5)
  const rotations = Array.isArray(options.rotations) && options.rotations.length > 0 ? options.rotations.map(Number) : [0, 90]
  const items = []
  for (const spec of specs) {
    if (typeof spec.path !== 'string' || spec.path === '') continue
    const model = inspectPrintModel(spec.path, options)
    if (model.ok !== true) return model
    const copies = Math.max(1, Math.min(20, Number(spec.copies) || 1))
    for (let index = 0; index < copies; index += 1) items.push({ path: spec.path, name: spec.name || model.path.split(/[\\/]/).pop(), model, index })
  }
  if (items.length === 0) return { ok: false, error: 'plate 需要至少一个模型。' }
  items.sort((a, b) => (b.model.dimensions.x * b.model.dimensions.y) - (a.model.dimensions.x * a.model.dimensions.y))
  function packMaxRects(order) {
    const free = [{ x: margin, y: margin, w: printer.x - margin * 2, h: printer.y - margin * 2 }]
    const placements = []
    let fits = true
    for (const item of items) {
      let best = null
      for (const rect of free) {
        for (const rotation of order) {
          const width = rotation % 180 === 0 ? item.model.dimensions.x : item.model.dimensions.y
          const depth = rotation % 180 === 0 ? item.model.dimensions.y : item.model.dimensions.x
          if (width > rect.w || depth > rect.h) continue
          const leftoverW = rect.w - width
          const leftoverH = rect.h - depth
          const score = Math.min(leftoverW, leftoverH) * 1000 + Math.max(leftoverW, leftoverH)
          if (best === null || score < best.score) best = { rect, rotation, width, depth, score }
        }
      }
      if (best === null) { fits = false; break }
      const placed = { x: best.rect.x, y: best.rect.y, width: best.width, depth: best.depth }
      placements.push({ name: item.name, copy: item.index + 1, rotation: best.rotation, x: Math.round(placed.x * 10) / 10, y: Math.round(placed.y * 10) / 10, z: 0, width: placed.width, depth: placed.depth, height: item.model.dimensions.z, path: item.path, color: item.model.parts?.[0]?.color || null })
      const rect = best.rect
      const right = { x: placed.x + placed.width, y: rect.y, w: rect.x + rect.w - (placed.x + placed.width), h: rect.h }
      const top = { x: rect.x, y: placed.y + placed.depth, w: rect.w, h: rect.y + rect.h - (placed.y + placed.depth) }
      const left = { x: rect.x, y: rect.y, w: placed.x - rect.x, h: rect.h }
      const bottom = { x: rect.x, y: placed.y, w: rect.w, h: placed.y - rect.y }
      const index = free.indexOf(rect)
      if (index >= 0) free.splice(index, 1)
      for (const candidate of [right, top, left, bottom]) {
        if (candidate.w > 0.01 && candidate.h > 0.01) {
          const contained = free.some((other) => candidate.x >= other.x && candidate.y >= other.y && candidate.x + candidate.w <= other.x + other.w && candidate.y + candidate.h <= other.y + other.h)
          if (contained === false) free.push(candidate)
        }
      }
      for (let cursor = free.length - 1; cursor >= 0; cursor -= 1) {
        const other = free[cursor]
        const contained = free.some((candidate, candidateIndex) => candidateIndex !== cursor && other.x >= candidate.x && other.y >= candidate.y && other.x + other.w <= candidate.x + candidate.w && other.y + other.h <= candidate.y + candidate.h)
        if (contained) free.splice(cursor, 1)
      }
    }
    const usedY = placements.reduce((max, entry) => Math.max(max, entry.y + entry.depth), margin)
    return { placements, fits, usedY, algorithm: 'maxrects' }
  }
  const candidates = [packMaxRects(rotations), packMaxRects([...rotations].reverse())].filter((entry) => entry.fits)
  const best = candidates.length > 0 ? candidates.sort((a, b) => a.usedY - b.usedY)[0] : packMaxRects(rotations)
  const placements = best.placements
  const fits = best.fits
  const scale = Math.min(520 / printer.x, 520 / printer.y)
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600"><rect width="600" height="600" fill="#101218"/><rect x="30" y="30" width="' + (printer.x * scale) + '" height="' + (printer.y * scale) + '" fill="#181B22" stroke="#9CA5B4"/>' + placements.map((entry) => '<rect x="' + (30 + entry.x * scale) + '" y="' + (30 + entry.y * scale) + '" width="' + (entry.width * scale) + '" height="' + (entry.depth * scale) + '" fill="' + (entry.color || '#4F7CFF') + '" opacity="0.45" stroke="' + (entry.color || '#4F7CFF') + '"/><text x="' + (34 + entry.x * scale) + '" y="' + (44 + entry.y * scale) + '" fill="#F5F7FB" font-family="Arial" font-size="10">' + entry.copy + (entry.rotation ? ' · ' + entry.rotation + '°' : '') + '</text>').join('') + '<text x="30" y="590" fill="#9CA5B4" font-family="Arial" font-size="11">' + (fits ? 'fits' : 'OVERFLOW') + ' · ' + printer.label + '</text></svg>'
  return { ok: true, printer, placements, fits, count: placements.length, usedY: Math.round(best.usedY * 10) / 10, algorithm: best.algorithm, svg }
}

export function slicePreview(model, options = {}) {
  if (model === null || model === undefined || model.ok !== true) return model
  const profile = findPrintProfile(options.profileId || model.profile?.id)
  const printer = findPrinter(options.printerId || model.printer?.id)
  const layer = Math.max(0.05, Number(options.layerMm) || profile.layerMm)
  const infill = Math.max(0, Math.min(100, Number(options.infill) || 20))
  const support = supportPlan(model, options)
  const supports = options.supports !== false && support.needed === true
  const slicer = slicerStatus()
  const executable = slicer.available[0]?.path || 'prusa-slicer'
  const command = String(executable) + ' --export-gcode --layer-height ' + layer + ' --fill-density ' + infill + '%' + (supports ? ' --support-material' : '') + ' "' + model.path + '"'
  return { ok: true, profile: profile.id, printer: printer.id, layerMm: layer, infill, supports, supportStyle: support.style, supportDensity: support.density, command, slicer, note: '只读参数预览；print-hub 不执行切片，不修改用户切片配置。' }
}

export function planPrint(model, options = {}) {
  const inspected = model.ok === true ? model : inspectPrintModel(model.path, options)
  if (inspected.ok !== true) return inspected
  const oriented = orientPrintModel(inspected, options)
  const bestModel = oriented.ok === true && oriented.best !== undefined ? Object.assign({}, inspected, oriented.best.metrics) : inspected
  const preflight = preflightPrintModel(bestModel, options)
  const estimate = estimatePrint(bestModel, options)
  const slicer = slicerStatus()
  return { ok: true, model: bestModel, orientation: oriented.best || null, preflight, estimate, slicer, support: supportPlan(bestModel, options), supportSvg: supportPreviewSvg(bestModel), repair: repairSuggestions(bestModel), slice: slicePreview(bestModel, options), plan: { profile: findPrintProfile(options.profileId).id, printer: findPrinter(options.printerId).id, infill: Number(options.infill) || 20 } }
}

export function renderPrintInspect(value) {
  if (value === null || value === undefined || value.ok !== true) return '# Print inspect\n\n' + String(value?.error || 'No result.')
  return ['# Print inspect', '', '- `' + String(value.path) + '`', '- dimensions: ' + String(value.dimensions.x) + '×' + String(value.dimensions.y) + '×' + String(value.dimensions.z) + 'mm', '- volume: ' + String(Math.round(value.volumeMm3)) + ' mm³', '- triangles: ' + String(value.triangles), '- watertight: ' + String(value.watertight), '- overhang: ' + String(Math.round(value.overhangRatio * 100)) + '%', '- build volume: ' + (value.fits ? 'fits' : 'TOO LARGE'), value.materials?.length > 0 ? '- materials: ' + value.materials.map((entry) => entry.name + ' ' + entry.color).join(', ') : '', value.parts?.length > 0 ? '- parts: ' + value.parts.map((entry) => entry.name + (entry.color ? ' ' + entry.color : '')).join(', ') : ''].filter(Boolean).join('\n')
}

export function renderPrintPreflight(value) {
  if (value === null || value === undefined || value.ok !== true) return '# Print preflight\n\n' + String(value?.error || 'No result.')
  return ['# Print preflight · ' + String(value.verdict).toUpperCase(), '', '- score: ' + String(value.score) + '/100', ...value.findings.map((finding) => '- [' + finding.severity + '] `' + finding.ruleId + '` ' + finding.expected + ' vs ' + finding.actual)].join('\n')
}

export function renderPrintPlan(value) {
  if (value === null || value === undefined || value.ok !== true) return '# Print plan\n\n' + String(value?.error || 'No result.')
  const estimate = value.estimate
  return ['# 3D print plan', '', '- dimensions: ' + String(value.model.dimensions.x) + '×' + String(value.model.dimensions.y) + '×' + String(value.model.dimensions.z) + 'mm', '- orientation: ' + (value.orientation ? JSON.stringify(value.orientation.rotation) : 'as imported'), '- preflight: ' + String(value.preflight.verdict).toUpperCase() + ' · ' + String(value.preflight.score) + '/100', '- material: ' + String(estimate.massG) + 'g · ' + String(estimate.materialVolumeMm3) + 'mm³', '- time: ~' + String(estimate.timeHours) + 'h · cost: ¥' + String(estimate.estimatedCost), '- support cells: ' + String((value.model.supportCells || []).length), '- repair suggestions: ' + String(value.repair?.count || 0), '- slicer: ' + (value.slicer.available.length > 0 ? value.slicer.available.map((entry) => entry.label).join(', ') : 'not detected'), value.registration?.artifact !== undefined ? '- artifact: `' + value.registration.artifact.id + '`' : '', value.registration?.markdown !== undefined ? '- markdown: `' + value.registration.markdown + '`' : ''].filter(Boolean).join('\n')
}

export function renderPrintMarkdown(value) {
  if (value === null || value === undefined || value.ok !== true) return '# 3D Print Plan\n\n' + String(value?.error || 'No plan.')
  const model = value.model
  const estimate = value.estimate
  const support = value.support || supportPlan(model, {})
  const findings = value.preflight?.findings || []
  return [
    '# 3D Print Plan',
    '',
    '## Model',
    '- Path: `' + String(model.path) + '`',
    '- Format: ' + String(model.format),
    '- Dimensions: ' + String(model.dimensions.x) + ' × ' + String(model.dimensions.y) + ' × ' + String(model.dimensions.z) + ' mm',
    '- Volume: ' + String(Math.round(model.volumeMm3)) + ' mm³',
    '- Triangles: ' + String(model.triangles),
    '- Watertight: ' + String(model.watertight),
    '- Overhang: ' + String(Math.round((model.overhangRatio || 0) * 100)) + '%',
    model.materials?.length > 0 ? '- Materials: ' + model.materials.map((entry) => entry.name + ' ' + entry.color).join(', ') + ' · ' + String(model.colorCount || 0) + ' colors' : '',
    '',
    '## Orientation',
    '- Rotation: ' + (value.orientation ? JSON.stringify(value.orientation.rotation) : 'as imported'),
    '',
    '## Preflight · ' + String(value.preflight?.verdict || 'unknown').toUpperCase(),
    ...(findings.length === 0 ? ['- No automatic findings.'] : findings.map((finding) => '- [' + finding.severity + '] `' + finding.ruleId + '` — ' + finding.actual)),
    '',
    '## Material',
    '- Profile: ' + String(estimate.profile) + ' · Printer: ' + String(estimate.printer) + ' · Infill: ' + String(estimate.infill) + '%',
    '- Material: ' + String(estimate.massG) + ' g',
    '- Estimated time: ~' + String(estimate.timeHours) + ' h',
    '- Estimated cost: ¥' + String(estimate.estimatedCost),
    '',
    '## Support',
    '- Needed: ' + String(support.needed) + ' · Style: ' + String(support.style) + ' · Density: ' + String(support.density) + '%',
    '- Contact area: ' + String(support.contactAreaMm2) + ' mm² · Points: ' + String(support.supportPoints),
    '- Estimated support mass: ' + String(support.supportMassG) + ' g',
    '',
    '## Repair Suggestions',
    ...(value.repair?.suggestions?.length > 0 ? value.repair.suggestions.map((entry) => '- ' + entry.issue + ' → ' + entry.action) : ['- No automatic repair suggestions.']),
    '',
    '## Slice Preview',
    '```text',
    String(value.slice?.command || 'No slicer command.'),
    '```',
    '- Dry-run only; no G-code generated.',
    '',
  ].join('\n')
}

export function fileInfo(path) {
  return { bytes: statSync(path).size, modifiedAt: statSync(path).mtimeMs }
}
