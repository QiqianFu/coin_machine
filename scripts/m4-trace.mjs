// 第四关轮盘的调参小工具：一个一个地甩球，打印用时 / 分布；TRACE=1 打印第一个球的轨迹。
// 用法：node scripts/m4-trace.mjs [球数=50]；OVER='{"ball.linearDamping":0.3}' 临时改参数，SPEED=17 改甩出速度
import RAPIER from '@dimforge/rapier3d-compat';
import { CasinoWheel } from '../src/machines/m4/wheel.js';
import level from '../src/levels/level4.js';

const cfg = structuredClone(level.wheel);
const over = JSON.parse(process.env.OVER || '{}');
for (const [k, v] of Object.entries(over)) {
  const ks = k.split('.');
  let o = cfg;
  while (ks.length > 1) o = o[ks.shift()];
  o[ks[0]] = v;
}
await RAPIER.init();
let s = Number(process.env.SEED ?? 7);
const rng = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const w = new CasinoWheel(RAPIER, cfg, rng);
const N = Number(process.argv[2] ?? 50);
const speed = Number(process.env.SPEED ?? cfg.launch.speed);
const counts = new Array(cfg.pockets).fill(0);
const times = [];
const trace = process.env.TRACE;
for (let i = 0; i < N; i++) {
  const ang = process.env.RANDANG ? rng() * Math.PI * 2 : cfg.launch.angle;
  const b = w.launch(ang, speed * (1 + (rng() * 2 - 1) * cfg.launch.jitter));
  let t = 0;
  while (b.state === 'roll' && t < 40) {
    w.step(1 / 120);
    t += 1 / 120;
    if (process.env.LONG && t > 9 && Math.round(t * 120) % 30 === 0) {
      const v = b.body.linvel();
      const rvx = v.x - w.omega * b.z;
      const rvz = v.z + w.omega * b.x;
      console.log(`  #${i} ${t.toFixed(1)}s r ${Math.hypot(b.x, b.z).toFixed(2)} y ${b.y.toFixed(3)} 相对速度 ${Math.hypot(rvx, rvz, v.y).toFixed(2)} 格 ${w.pocketAt(b.x, b.z)}`);
    }
    if (trace && i === 0 && Math.round(t * 120) % 15 === 0) {
      const v = b.body.linvel();
      console.log(t.toFixed(2), 'r', Math.hypot(b.x, b.z).toFixed(2), 'y', b.y.toFixed(2), 'v', Math.hypot(v.x, v.z).toFixed(2));
    }
  }
  times.push(t);
  counts[b.index]++;
  const wait = 0.3 + Math.random() * 4; // 两球之间随机等一会儿（不用带种子的随机数）
  for (let k = 0; k < wait * 120; k++) w.step(1 / 120);
}
times.sort((a, b) => a - b);
const q = (p) => times[Math.min(N - 1, Math.floor(N * p))].toFixed(2);
console.log(`用时 p10 ${q(0.1)} p50 ${q(0.5)} p90 ${q(0.9)} 最长 ${times[N - 1].toFixed(2)}；抖动 ${w.nudges} 强制 ${w.forced}`);
console.log('各格', counts.join(' '));
const e = N / cfg.pockets;
console.log('卡方', counts.reduce((a, o) => a + (o - e) ** 2 / e, 0).toFixed(1), `（自由度 ${cfg.pockets - 1}，95% 临界值约 51）`);
