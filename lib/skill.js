export const PRINT_SKILL_NAME = '3d-printing'
export const PRINT_SKILL_DESCRIPTION =
  '3D 打印设计工作台：检查 STL/OBJ 的水密性、非流形边、悬垂面积、可打印尺寸，搜索打印方向，估算材料/时间/成本，并探测本机切片器。'
export const PRINT_SKILL_WHEN_TO_USE =
  '需要判断一个 3D 模型能不能打印、如何摆放、需要多少材料/时间/费用，或准备 STL 打印交接时。'
export const PRINT_SKILL_CONTENT = `# 3D Printing

面向 FDM 的打印前设计与交接。不是 CAD 建模器，也不替代切片器。

## 流程

1. \`print_studio({ action: 'inspect', path })\` 读取 STL/OBJ 的尺寸、体积、三角面、水密性、悬垂。
2. \`print_studio({ action: 'preflight', path, printerId, profileId })\` 检查构建体积、水密、非流形、悬垂和单位。
3. \`print_studio({ action: 'orient', path })\` 在 90° 方向候选中寻找更低悬垂/更矮高度的摆放。
4. \`print_studio({ action: 'estimate', path, infill, profileId })\` 估算材料、时间与费用。
5. \`print_studio({ action: 'plan', path, printerId, profileId, infill })\` 合成打印计划。
6. \`print_studio({ action: 'slicer' })\` 探测 PrusaSlicer/Orca/Cura/Bambu Studio；不自动切片。

## 边界

- 只支持 STL/OBJ；3MF 先导出 STL。
- 水密性按边共享计数判断，不替代网格修复。
- 悬垂按法线与 Z 轴角度估算，不含支撑生成。
- 时间/费用是几何估算，不含支撑、失败重打、后处理。
- 不自动执行切片，避免覆盖用户切片配置。
- 壁厚、最小特征、公差仍需人工/专业工具确认。
`;
