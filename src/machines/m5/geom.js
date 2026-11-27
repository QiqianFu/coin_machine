// 第五关几何小工具（物理和画面共用，不依赖 three）：接币板的板面坐标 ↔ 世界坐标。
// 板在世界里的摆放：局部原点放在 bc.origin，绕 y 轴转 bc.yaw（和 three.js 的 rotation.y 一致）：
//   world = origin + x·U + y·Y + z·N，U = (cos yaw, 0, −sin yaw) 是板面的横向，N = (sin yaw, 0, cos yaw) 是板面朝外的法线

// 板面局部坐标 → 世界坐标（z 是离开板面往外的距离，默认 0）
export function boardToWorld(bc, x, y, out = {}, z = 0) {
  const c = Math.cos(bc.yaw);
  const s = Math.sin(bc.yaw);
  out.x = bc.origin.x + x * c + z * s;
  out.y = bc.origin.y + y;
  out.z = bc.origin.z - x * s + z * c;
  return out;
}
