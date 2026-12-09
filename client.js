window.__ModuleLoader__.load({
  id: 'dsh-print-hub',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect } = React

    const PANEL_ID = 'print-hub'
    const CSS_TEXT = [
      '.dsh-ph-root{padding:12px;display:flex;flex-direction:column;gap:10px;color:var(--dsw-alias-label-primary);max-width:720px}',
      '.dsh-ph-head{font-size:13px;font-weight:600}',
      '.dsh-ph-sub{font-size:11px;line-height:1.6;color:var(--dsw-alias-label-secondary)}',
      '.dsh-ph-section{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-2);padding:8px;display:flex;flex-direction:column;gap:6px}',
      '.dsh-ph-title{font-size:10px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}',
      '.dsh-ph-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}',
      '.dsh-ph-field{display:flex;flex-direction:column;gap:3px;font-size:10px;color:var(--dsw-alias-label-secondary);min-width:0}',
      '.dsh-ph-input,.dsh-ph-select{border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:11px;padding:5px 7px;min-width:0}',
      '.dsh-ph-input:focus-visible,.dsh-ph-select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.dsh-ph-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center}',
      '.dsh-ph-btn{border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:11px;padding:5px 9px;cursor:pointer}',
      '.dsh-ph-btn:hover{border-color:var(--dsw-alias-brand-primary)}',
      '.dsh-ph-btn:disabled{opacity:.55;cursor:default}',
      '.dsh-ph-btn.is-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:#fff}',
      '.dsh-ph-error{font-size:11px;color:var(--dsw-alias-state-error-primary);white-space:pre-wrap}',
      '.dsh-ph-card{border:1px solid var(--dsw-alias-border-l1);border-radius:7px;background:var(--dsw-alias-bg-layer-1);padding:7px;display:flex;flex-direction:column;gap:3px;font-size:10.5px}',
      '.dsh-ph-kv{display:flex;justify-content:space-between;gap:8px}',
      '.dsh-ph-kv span:last-child{color:var(--dsw-alias-label-secondary);text-align:right;overflow-wrap:anywhere;max-width:70%}',
      '.dsh-ph-findings{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:3px}',
      '.dsh-ph-findings li{font-size:10.5px;line-height:1.45;padding:4px 6px;border-left:2px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2)}',
      '.dsh-ph-findings li.is-error{border-left-color:var(--dsw-alias-state-error-primary)}',
      '.dsh-ph-findings li.is-warning{border-left-color:var(--dsw-alias-state-warn-primary)}',
      '.dsh-ph-code{font:10px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;max-height:140px;overflow:auto;background:var(--dsw-alias-bg-layer-1);border-radius:6px;padding:6px}',
    ].join('')

    function PrintIcon() {
      return h('svg', { viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', 'aria-hidden': 'true' }, [
        h('path', { key: 'a', d: 'M6 8.5 12 5l6 3.5v7L12 19l-6-3.5v-7Z', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }),
        h('path', { key: 'b', d: 'M6 8.5 12 12l6-3.5M12 12v7M9 15.5h6', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      ])
    }

    function Panel() {
      const [path, setPath] = useState('')
      const [printerId, setPrinterId] = useState('ender-3')
      const [profileId, setProfileId] = useState('pla')
      const [infill, setInfill] = useState('20')
      const [overhangAngle, setOverhangAngle] = useState('45')
      const [supportStyle, setSupportStyle] = useState('linear')
      const [supportDensity, setSupportDensity] = useState('15')
      const [platePaths, setPlatePaths] = useState('')
      const [slicerPath, setSlicerPath] = useState('')
      const [profiles, setProfiles] = useState([])
      const [printers, setPrinters] = useState([])
      const [state, setState] = useState({ status: 'idle', action: '', data: null, error: '' })

      useEffect(function () {
        fetch('/print-hub/profiles', { headers: { accept: 'application/json' } })
          .then(function (response) { return response.ok ? response.json() : null })
          .then(function (body) { if (body !== null && body.ok === true) { setProfiles(body.profiles || []); setPrinters(body.printers || []) } })
          .catch(function () { /* profiles are best-effort */ })
      }, [])

      function request(action) {
        const clean = path.trim()
        if (clean === '') { setState({ status: 'error', action: action, data: null, error: '先填 STL/OBJ 路径' }); return }
        setState({ status: 'loading', action: action, data: null, error: '' })
        fetch('/print-hub/' + action, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ path: clean, paths: platePaths.split(/\n/).map((entry) => entry.trim()).filter(Boolean), printerId: printerId, profileId: profileId, infill: Number(infill) || 20, overhangAngle: Number(overhangAngle) || 45, supportStyle: supportStyle, supportDensity: Number(supportDensity) || 15, slicerPath: slicerPath }),
        })
          .then(function (response) { return response.json().then(function (body) { return { ok: response.ok, body: body } }) })
          .then(function (result) {
            if (result.ok !== true || result.body === null || result.body.ok !== true) throw new Error(result.body && result.body.error ? result.body.error : action + ' failed')
            setState({ status: 'ready', action: action, data: result.body, error: '' })
          })
          .catch(function (cause) { setState({ status: 'error', action: action, data: null, error: String(cause && cause.message ? cause.message : cause) }) })
      }

      const data = state.data
      const model = data !== null && data.model !== undefined ? data.model : (data !== null && data.dimensions !== undefined ? data : null)
      const preflight = data !== null && data.preflight !== undefined ? data.preflight : (data !== null && data.findings !== undefined ? data : null)
      const estimate = data !== null && data.estimate !== undefined ? data.estimate : (data !== null && data.massG !== undefined ? data : null)
      const orientation = data !== null && data.orientation !== undefined ? data.orientation : (data !== null && data.best !== undefined ? data.best : null)

      return h('div', { className: 'dsh-ph-root' }, [
        h('style', { key: 'css' }, CSS_TEXT),
        h('div', { key: 'head', className: 'dsh-ph-head' }, '3D Print Studio'),
        h('div', { key: 'sub', className: 'dsh-ph-sub' }, 'STL/OBJ 水密性、悬垂、构建体积、方向搜索、材料/时间/成本与切片器探测。不自动切片。'),
        h('div', { key: 'section', className: 'dsh-ph-section' }, [
          h('div', { key: 'title', className: 'dsh-ph-title' }, '模型与打印配置'),
          h('label', { key: 'path', className: 'dsh-ph-field' }, [h('span', { key: 'l' }, '模型路径'), h('input', { className: 'dsh-ph-input', value: path, placeholder: 'models/part.stl / part.3mf', onChange: function (event) { setPath(event.target.value) } })]),
          h('label', { key: 'plate', className: 'dsh-ph-field' }, [h('span', { key: 'l' }, '多件排盘（每行一个路径）'), h('textarea', { className: 'dsh-ph-input', value: platePaths, placeholder: 'models/a.stl\nmodels/b.3mf', onChange: function (event) { setPlatePaths(event.target.value) } })]),
          h('label', { key: 'slicerPath', className: 'dsh-ph-field' }, [h('span', { key: 'l' }, '切片器路径（dry-run 可选）'), h('input', { className: 'dsh-ph-input', value: slicerPath, placeholder: 'C:/Program Files/.../prusa-slicer.exe', onChange: function (event) { setSlicerPath(event.target.value) } })]),
          h('div', { key: 'grid', className: 'dsh-ph-grid' }, [
            h('label', { key: 'printer', className: 'dsh-ph-field' }, [h('span', { key: 'l' }, '打印机'), h('select', { className: 'dsh-ph-select', value: printerId, onChange: function (event) { setPrinterId(event.target.value) } }, (printers.length > 0 ? printers : [{ id: 'ender-3', label: 'Ender-3' }]).map(function (entry) { return h('option', { key: entry.id, value: entry.id }, entry.label + ' · ' + entry.x + '×' + entry.y + '×' + entry.z) }))]),
            h('label', { key: 'profile', className: 'dsh-ph-field' }, [h('span', { key: 'l' }, '材料'), h('select', { className: 'dsh-ph-select', value: profileId, onChange: function (event) { setProfileId(event.target.value) } }, (profiles.length > 0 ? profiles : [{ id: 'pla', label: 'PLA' }]).map(function (entry) { return h('option', { key: entry.id, value: entry.id }, entry.label) }))]),
            h('label', { key: 'infill', className: 'dsh-ph-field' }, [h('span', { key: 'l' }, '填充 %'), h('input', { className: 'dsh-ph-input', value: infill, onChange: function (event) { setInfill(event.target.value) } })]),
            h('label', { key: 'overhang', className: 'dsh-ph-field' }, [h('span', { key: 'l' }, '悬垂角 °'), h('input', { className: 'dsh-ph-input', value: overhangAngle, onChange: function (event) { setOverhangAngle(event.target.value) } })]),
            h('label', { key: 'supportStyle', className: 'dsh-ph-field' }, [h('span', { key: 'l' }, '支撑样式'), h('select', { className: 'dsh-ph-input', value: supportStyle, onChange: function (event) { setSupportStyle(event.target.value) } }, [h('option', { key: 'linear', value: 'linear' }, 'linear'), h('option', { key: 'tree', value: 'tree' }, 'tree')])]),
            h('label', { key: 'supportDensity', className: 'dsh-ph-field' }, [h('span', { key: 'l' }, '支撑密度 %'), h('input', { className: 'dsh-ph-input', value: supportDensity, onChange: function (event) { setSupportDensity(event.target.value) } })]),
          ]),
        ]),
        h('div', { key: 'actions', className: 'dsh-ph-row' }, [
          h('button', { key: 'inspect', className: 'dsh-ph-btn', disabled: state.status === 'loading', onClick: function () { request('inspect') } }, '检查'),
          h('button', { key: 'preflight', className: 'dsh-ph-btn', disabled: state.status === 'loading', onClick: function () { request('preflight') } }, '打印预检'),
          h('button', { key: 'orient', className: 'dsh-ph-btn', disabled: state.status === 'loading', onClick: function () { request('orient') } }, '方向搜索'),
          h('button', { key: 'support', className: 'dsh-ph-btn', disabled: state.status === 'loading', onClick: function () { request('support') } }, '支撑参数'),
          h('button', { key: 'plate', className: 'dsh-ph-btn', disabled: state.status === 'loading', onClick: function () { request('plate') } }, '多件排盘'),
          h('button', { key: 'slice', className: 'dsh-ph-btn', disabled: state.status === 'loading', onClick: function () { request('slice-preview') } }, '切片参数'),
          h('button', { key: 'dryrun', className: 'dsh-ph-btn', disabled: state.status === 'loading', onClick: function () { request('slicer-dry-run') } }, '切片器 dry-run'),
          h('button', { key: 'plan', className: 'dsh-ph-btn is-primary', disabled: state.status === 'loading', onClick: function () { request('plan') } }, '生成打印计划'),
        ]),
        state.status === 'loading' ? h('div', { key: 'loading', className: 'dsh-ph-sub' }, '分析中…') : null,
        state.status === 'error' ? h('div', { key: 'error', className: 'dsh-ph-error', role: 'alert' }, state.error) : null,
        model !== null ? h('div', { key: 'model', className: 'dsh-ph-card' }, [
          h('div', { key: 'dims', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '尺寸'), h('span', { key: 'v' }, model.dimensions.x + '×' + model.dimensions.y + '×' + model.dimensions.z + ' mm')]),
          h('div', { key: 'vol', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '体积 / 三角面'), h('span', { key: 'v' }, Math.round(model.volumeMm3) + ' mm³ · ' + model.triangles)]),
          h('div', { key: 'water', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '水密 / 悬垂'), h('span', { key: 'v' }, String(model.watertight) + ' · ' + Math.round(model.overhangRatio * 100) + '%')]),
          h('div', { key: 'fits', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '构建体积'), h('span', { key: 'v' }, model.fits ? 'fits' : 'TOO LARGE')]),
          model.materials && model.materials.length > 0 ? h('div', { key: 'materials', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '3MF 材质'), h('span', { key: 'v' }, model.materials.map(function (entry) { return entry.name + ' ' + entry.color }).join(', '))]) : null,
        ]) : null,
        data !== null && (data.supportMassG !== undefined || data.support !== undefined) ? h('div', { key: 'supportplan', className: 'dsh-ph-card' }, [
          h('div', { key: 'title', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '支撑参数'), h('span', { key: 'v' }, String((data.support || data).style) + ' · ' + String((data.support || data).density) + '%')]),
          h('div', { key: 'meta', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '接触面积 / 支撑点'), h('span', { key: 'v' }, String((data.support || data).contactAreaMm2) + 'mm² · ' + String((data.support || data).supportPoints))]),
          h('div', { key: 'mass', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '支撑材料'), h('span', { key: 'v' }, String((data.support || data).supportMassG) + 'g')]),
        ]) : null,
        orientation !== null ? h('div', { key: 'orientation', className: 'dsh-ph-card' }, [
          h('div', { key: 'title', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '最佳方向'), h('span', { key: 'v' }, JSON.stringify(orientation.rotation || orientation))]),
        ]) : null,
        preflight !== null ? h('div', { key: 'preflight', className: 'dsh-ph-card' }, [
          h('div', { key: 'verdict', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '预检'), h('span', { key: 'v' }, String(preflight.verdict).toUpperCase() + ' · ' + preflight.score + '/100')]),
          preflight.findings.length === 0 ? h('div', { key: 'ok', className: 'dsh-ph-sub' }, '没有自动发现的问题') : h('ul', { key: 'list', className: 'dsh-ph-findings' }, preflight.findings.map(function (finding, index) { return h('li', { key: index, className: 'is-' + finding.severity }, finding.ruleId + ' · ' + finding.actual) })),
        ]) : null,
        estimate !== null ? h('div', { key: 'estimate', className: 'dsh-ph-card' }, [
          h('div', { key: 'mass', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '材料'), h('span', { key: 'v' }, estimate.massG + ' g · ' + estimate.materialVolumeMm3 + ' mm³')]),
          h('div', { key: 'time', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '时间 / 成本'), h('span', { key: 'v' }, '~' + estimate.timeHours + ' h · ¥' + estimate.estimatedCost)]),
          h('div', { key: 'note', className: 'dsh-ph-sub' }, estimate.note),
        ]) : null,
        data !== null && data.slicer !== undefined ? h('div', { key: 'slicer', className: 'dsh-ph-card' }, [
          h('div', { key: 'title', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '切片器'), h('span', { key: 'v' }, data.slicer.available.length > 0 ? data.slicer.available.map(function (entry) { return entry.label }).join(', ') : '未探测到')]),
        ]) : null,
        data !== null && Array.isArray(data.placements) ? h('div', { key: 'plate', className: 'dsh-ph-card' }, [
          h('div', { key: 'title', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '排盘'), h('span', { key: 'v' }, data.count + ' objects · ' + (data.fits ? 'fits' : 'OVERFLOW'))]),
          data.svg ? h('img', { key: 'img', src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data.svg), alt: 'print plate layout', style: { width: '100%', maxHeight: '320px', objectFit: 'contain', background: '#101218', borderRadius: '6px' } }) : null,
        ]) : null,
        data !== null && typeof data.supportSvg === 'string' && data.supportSvg !== '' ? h('div', { key: 'support', className: 'dsh-ph-card' }, [
          h('div', { key: 'title', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '支撑需求'), h('span', { key: 'v' }, String((data.model && data.model.supportCells || []).length) + ' cells')]),
          h('img', { key: 'img', src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data.supportSvg), alt: 'support need top view', style: { width: '100%', maxHeight: '320px', objectFit: 'contain', background: '#101218', borderRadius: '6px' } }),
        ]) : null,
        data !== null && (Array.isArray(data.suggestions) || (data.repair && Array.isArray(data.repair.suggestions))) ? h('div', { key: 'repair', className: 'dsh-ph-card' }, [
          h('div', { key: 'title', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '修复建议'), h('span', { key: 'v' }, String((data.suggestions || data.repair.suggestions).length))]),
          (data.suggestions || data.repair.suggestions).length === 0 ? h('div', { key: 'ok', className: 'dsh-ph-sub' }, '没有自动发现的问题') : h('ul', { key: 'list', className: 'dsh-ph-findings' }, (data.suggestions || data.repair.suggestions).map(function (entry, index) { return h('li', { key: index, className: 'is-' + entry.severity }, entry.issue + ' → ' + entry.action) })),
        ]) : null,
        data !== null && (typeof data.command === 'string' || (data.slice && typeof data.slice.command === 'string')) ? h('div', { key: 'slice', className: 'dsh-ph-card' }, [
          h('div', { key: 'title', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '切片参数预览'), h('span', { key: 'v' }, '只读')]),
          h('pre', { key: 'command', className: 'dsh-ph-code' }, data.command || data.slice.command),
        ]) : null,
        data !== null && data.dryRun !== undefined ? h('div', { key: 'dryrun', className: 'dsh-ph-card' }, [
          h('div', { key: 'title', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, '切片器 dry-run'), h('span', { key: 'v' }, data.available ? 'available' : 'not available')]),
          h('div', { key: 'note', className: 'dsh-ph-sub' }, data.note),
          data.output ? h('pre', { key: 'out', className: 'dsh-ph-code' }, String(data.output).slice(0, 600)) : null,
        ]) : null,
        data !== null && data.registration !== undefined && data.registration.markdown !== undefined ? h('div', { key: 'md', className: 'dsh-ph-card' }, [
          h('div', { key: 'title', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, 'Markdown 计划'), h('span', { key: 'v' }, data.registration.markdown)]),
        ]) : null,
        data !== null && data.registration !== undefined && data.registration.artifact !== undefined ? h('div', { key: 'artifact', className: 'dsh-ph-card' }, [
          h('div', { key: 'title', className: 'dsh-ph-kv' }, [h('span', { key: 'k' }, 'Artifact'), h('span', { key: 'v' }, data.registration.artifact.id)]),
        ]) : null,
      ])
    }

    function apply(ctx) {
      try {
        ctx.effect(function () {
          return ctx.slots.inject('sidebar.panellist', function () {
            return ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 77, label: function () { return 'Print' } }, PrintIcon)
          })
        }, 'print-hub: sidebar entry')
      } catch (error) { void error }
      try {
        ctx.effect(function () {
          return ctx.slots.inject('main', function () {
            return ctx.slots.register({ name: 'main', key: PANEL_ID }, Panel)
          })
        }, 'print-hub: main panel')
      } catch (error) { void error }
    }

    return { inject: ['slots'], apply: apply, __internals: { Panel: Panel } }
  },
})
