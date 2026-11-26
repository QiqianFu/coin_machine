// 第四关的几何小工具（物理和画面共用，不依赖 three）：
//   轮盘局部坐标 → 世界坐标的换算、折线路径（管子里的球沿它走）、平滑曲线。

// 轮盘的摆放：盘心在 (x, y, z)。先绕 x 轴把盘面朝 +z 斜立 tilt，再整体绕竖直轴转 yaw（和 three.js 的 rotation.y 一致，
// 渲染那边用 rotation.set(tilt, yaw, 0, 'YXZ')）。
// yaw = 0：局部 +y（盘面法线）→ 世界 (0, cos τ, sin τ)，局部 +z（盘的低处）→ (0, −sin τ, cos τ)，盘面朝 +z。
// yaw = π/2（第四关，相机在机器右侧 +x 往左看）：法线 → (sin τ, cos τ, 0)，低处 → (cos τ, −sin τ, 0)，
//   局部 +x → 世界 −z（画面右边），盘面朝着镜头
export function makeFrame(f) {
  const c = Math.cos(f.tilt);
  const s = Math.sin(f.tilt);
  const yaw = f.yaw || 0;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  return {
    ...f,
    yaw,
    toWorld(p, out = {}) {
      const x = p.x;
      const y = p.y * c - p.z * s;
      const z = p.y * s + p.z * c;
      out.x = f.x + x * cy + z * sy;
      out.y = f.y + y;
      out.z = f.z - x * sy + z * cy;
      return out;
    },
    // 方向（不带平移）
    dirToWorld(p, out = {}) {
      const x = p.x;
      const y = p.y * c - p.z * s;
      const z = p.y * s + p.z * c;
      out.x = x * cy + z * sy;
      out.y = y;
      out.z = -x * sy + z * cy;
      return out;
    },
  };
}

// 折线路径：按弧长取位置和切向
export class Path {
  constructor(points) {
    this.points = points;
    this.cum = [0];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      this.cum.push(this.cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
    }
    this.len = this.cum[this.cum.length - 1];
  }

  at(s, out = {}) {
    const cum = this.cum;
    s = s < 0 ? 0 : s > this.len ? this.len : s;
    let lo = 0;
    let hi = cum.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    const a = this.points[lo];
    const b = this.points[lo + 1];
    const seg = cum[lo + 1] - cum[lo] || 1;
    const u = (s - cum[lo]) / seg;
    out.x = a.x + (b.x - a.x) * u;
    out.y = a.y + (b.y - a.y) * u;
    out.z = a.z + (b.z - a.z) * u;
    out.tx = (b.x - a.x) / seg;
    out.ty = (b.y - a.y) / seg;
    out.tz = (b.z - a.z) / seg;
    return out;
  }
}

// Catmull-Rom 把控制点连成平滑曲线，每段取 n 个点
export function smoothPoints(ctrl, n = 12) {
  const out = [];
  for (let i = 0; i + 1 < ctrl.length; i++) {
    const p0 = ctrl[Math.max(0, i - 1)];
    const p1 = ctrl[i];
    const p2 = ctrl[i + 1];
    const p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ ...ctrl[ctrl.length - 1] });
  return out;
}
