import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { estimatePrint, inspectPrintModel, orientPrintModel, planPrint, platePrint, preflightPrintModel, repairSuggestions, slicePreview, slicerDryRun, slicerStatus, supportPreviewSvg } from '../lib/print.js'

let checks = 0
function check(name, value) {
  checks += 1
  if (!value) throw new Error('failed: ' + name)
}

function facet(a, b, c) {
  return ['  facet normal 0 0 0', '    outer loop', '      vertex ' + a.join(' '), '      vertex ' + b.join(' '), '      vertex ' + c.join(' '), '    endloop', '  endfacet'].join('\n')
}

const size = 20
const v = [
  [0, 0, 0], [size, 0, 0], [size, size, 0], [0, size, 0],
  [0, 0, size], [size, 0, size], [size, size, size], [0, size, size],
]
const faces = [
  [0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7],
  [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
  [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
]
const stl = 'solid cube\n' + faces.map(([a, b, c]) => facet(v[a], v[b], v[c])).join('\n') + '\nendsolid cube\n'
const dir = mkdtempSync(join(tmpdir(), 'print-hub-'))
try {
  const path = join(dir, 'cube.stl')
  writeFileSync(path, stl, 'utf8')
  const inspect = inspectPrintModel(path)
  check('inspect', inspect.ok === true && inspect.triangles === 12 && Math.abs(inspect.volumeMm3 - 8000) < 1 && inspect.watertight === true)
  check('dimensions', inspect.dimensions.x === 20 && inspect.dimensions.y === 20 && inspect.dimensions.z === 20)
  const preflight = preflightPrintModel(inspect)
  check('preflight', preflight.ok === true && preflight.verdict === 'pass')
  const openPath = join(dir, 'open.stl')
  writeFileSync(openPath, 'solid open\n' + faces.slice(0, 11).map(([a, b, c]) => facet(v[a], v[b], v[c])).join('\n') + '\nendsolid open\n', 'utf8')
  const open = inspectPrintModel(openPath)
  check('open mesh', open.ok === true && open.watertight === false && open.boundaryEdges > 0 && preflightPrintModel(open).verdict === 'fail')
  check('repair suggestions', repairSuggestions(open).count > 0)
  const plate = platePrint([{ path, copies: 2 }], { printerId: 'ender-3' })
  check('plate', plate.ok === true && plate.count === 2 && plate.fits === true && plate.algorithm === 'maxrects')
  check('slice preview', slicePreview(inspect, { profileId: 'pla' }).command.includes('--export-gcode'))
  check('support svg', supportPreviewSvg(inspect).includes('<svg'))
  const customDryRun = slicerDryRun({ slicerPath: process.execPath })
  check('slicer dry-run', customDryRun.ok === true && customDryRun.dryRun === true && customDryRun.probe === '--help')
  const sample3mf = join(process.cwd(), '..', 'print-samples', 'cube.3mf')
  if (existsSync(sample3mf)) {
    const three = inspectPrintModel(sample3mf)
    check('3mf', three.ok === true && three.format === '3mf' && three.parts.length === 1)
    const color3mf = join(process.cwd(), '..', 'print-samples', 'cube-color.3mf')
    if (existsSync(color3mf)) {
      const colored = inspectPrintModel(color3mf)
      check('3mf color', colored.ok === true && colored.materials[0].color === '#FF6B35FF' && colored.parts[0].color === '#FF6B35FF' && colored.colorCount === 1)
    }
  }
  const orient = orientPrintModel(inspect)
  check('orient', orient.ok === true && orient.best !== null)
  const estimate = estimatePrint(inspect, { infill: 20, profileId: 'pla' })
  check('estimate', estimate.ok === true && estimate.massG > 0 && estimate.estimatedCost > 0)
  const plan = planPrint(inspect, { infill: 20 })
  check('plan', plan.ok === true && plan.preflight.ok === true && plan.estimate.ok === true)
  const slicer = slicerStatus()
  check('slicer', slicer.ok === true && Array.isArray(slicer.available))
  console.log('print-hub print: ' + String(checks) + ' checks passed')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
