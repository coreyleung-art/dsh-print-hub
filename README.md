# Print Hub

3D 打印设计工作台（Host-only）。

## 能力

- STL（二进制/ASCII）、三角化 OBJ、3MF（zip + model XML）
- 3MF 材质与 displaycolor 保留
- 3MF 逐三角面主颜色保留（p1/object pindex）
- 多件排盘：MaxRects + 0/90° 旋转候选
- 尺寸、体积、表面积、三角面
- 水密性 / 边界边 / 非流形边
- 悬垂面积与悬垂比例（默认 45°）
- 支撑热区 SVG
- 支撑参数预览（线/树、密度、接触面积、支撑点、材料）
- 构建体积检查
- 64 个 90° 方向候选
- 多件排盘、0/90° 旋转候选与 MaxRects 装箱
- PLA/PETG/ABS/TPU 材料估算
- 材料质量、时间、成本估算
- STL/OBJ 修复建议
- 切片参数只读预览
- 切片器 CLI `--help` dry-run
- Markdown 打印计划
- 打印计划写入 Artifact / 画布

## 工具

```js
print_studio({ action: 'inspect', path: 'model.stl' })
print_studio({ action: 'preflight', path: 'model.stl', printerId: 'ender-3', profileId: 'pla' })
print_studio({ action: 'orient', path: 'model.stl' })
print_studio({ action: 'plan', path: 'model.stl', infill: 20 })
print_studio({ action: 'support', path: 'model.stl', supportStyle: 'tree', supportDensity: 15 })
print_studio({ action: 'plate', paths: ['a.stl', 'b.3mf'], copies: 2, rotations: [0, 90] })
print_studio({ action: 'repair', path: 'model.stl' })
print_studio({ action: 'slice-preview', path: 'model.stl', profileId: 'pla' })
print_studio({ action: 'slicer-dry-run' })
print_studio({ action: 'slicer' })
```

## 边界

支持 STL/OBJ/3MF；不做网格修复、不做支撑结构生成、不自动切片。时间/费用为几何估算。3MF 解析覆盖常见 core model 网格、材质组与 build item transform；复杂扩展/贴图不解析。切片器 dry-run 只执行 `--help` 验证 CLI，不读取模型、不生成 G-code。

## 环境

- 3MF：内置 ZIP central-directory 解析 + Node zlib，不依赖系统 `tar`。
- 切片器：优先读取 `.print-hub/slicer.json`，其次 `PRINT_SLICER_PATH` / `PRUSA_SLICER_PATH`，再扫描 `.tools/`。
- 当前便携版：`.tools/PrusaSlicer-2.9.7/PrusaSlicer-2.9.7/prusa-slicer-console.exe`。
- 当前检测结果：`PrusaSlicer (local)`，dry-run 返回 `--help` 输出。
- `.print-hub/slicer.json` 已写入当前路径；也可用 `PRINT_SLICER_PATH` 覆盖。

```json
{
  "path": "C:/path/to/prusa-slicer-console.exe",
  "label": "PrusaSlicer portable"
}
```

- dry-run 只调用 `--help`；不会加载模型或生成 G-code。
