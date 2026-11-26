// 第五关几何小工具（物理和画面共用，不依赖 three）：平滑路径、板面坐标换算、悬空管道 / 滑道的路径。
// 折线路径（Catmull-Rom 平滑过的控制点），按弧长取位置
export class Path {
  constructor(ctrl, samplesPerSeg = 12) {
    const pts = [];
    const n = ctrl.length;
    const P = (i) => ctrl[Math.max(0, Math.min(n - 1, i))];
    for (let i = 0; i < n - 1; i++) {
      const p0 = P(i - 1);
      const p1 = P(i);
      const p2 = P(i + 1);
      const p3 = P(i + 2);
      for (let k = 0; k < samplesPerSeg; k++) {
        const t = k / samplesPerSeg;
        const t2 = t * t;
        const t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        pts.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y), z: f(p0.z, p1.z, p2.z, p3.z) });
      }
    }
    pts.push({ ...ctrl[n - 1] });
    this.points = pts;
    this.cum = [0];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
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

// 板面局部坐标 → 世界坐标
export function boardToWorld(bc, x, y, out = {}) {
  const c = Math.cos(bc.yaw);
  const s = Math.sin(bc.yaw);
  out.x = bc.origin.x + x * c;
  out.y = bc.origin.y + y;
  out.z = bc.origin.z - x * s;
  return out;
}

// 几条悬空管道 / 滑道的路径（物理侧用球的那条；画面两条都画）
export function buildRoutes(cfg, disc) {
  const bc = cfg.board;
  const W = bc.halfW;
  const w = (x, y) => boardToWorld(bc, x, y);
  // 球的管道：篮子底下的收集口（板底左下角外侧）→ 沿板的左外侧一路往上 → 板顶上方 →
  // 从主机招牌后上方横跨整台机器 → 落到右边圆盘进球螺旋管的入口
  const feed0 = disc.layout.feed.points[0];
  const ballCtrl = [
    w(-W - 0.9, -0.2),
    w(-W - 0.9, 4),
    w(-W - 0.9, 12),
    w(-W - 0.8, bc.height + 2),
    w(-W * 0.3, bc.height + 3.7),
    { x: -4, y: 20, z: -5.6 },
    { x: 4, y: 20, z: -5.6 },
    { x: feed0.x - 1.6, y: feed0.y + 3.2, z: feed0.z - 1.8 },
    { x: feed0.x - 0.4, y: feed0.y + 0.9, z: feed0.z - 0.4 },
    { x: feed0.x, y: feed0.y, z: feed0.z },
  ];
  // 硬币滑道（纯画面）：篮子底下 → 往右斜着爬上来，越过左侧墙、从背板前面经过 → 喷嘴上方的料斗
  const inl = cfg.inlet;
  const coinCtrl = [
    w(W + 0.9, -0.3),
    w(W + 2.2, 3.5),
    { x: -6.2, y: 7.6, z: -3.5 },
    { x: -2.6, y: 6.6, z: -3.6 },
    { x: 0, y: inl.y + 2.2, z: inl.z - 0.4 },
  ];
  return {
    ball: new Path(ballCtrl, 14),
    coin: new Path(coinCtrl, 14),
    hopper: { x: 0, y: inl.y + 2.2, z: inl.z - 0.4 },
  };
}

