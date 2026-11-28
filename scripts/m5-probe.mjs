// 第五关：看雪炮各角度打出去的币第一次落坡的位置、出沟口的位置和速度（调冰沟起伏用）
//   P=-10,0,10,20,30 Y=0,-22 node scripts/m5-probe.mjs
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import level from '../src/levels/level5.js';
await RAPIER.init();
const pitches = (process.env.P ?? '-10,0,10,20,30').split(',').map(Number);
const yaws = (process.env.Y ?? '0').split(',').map(Number);
const N = Number(process.env.N ?? 4);
if (process.env.GEO) {
  // 只打印几何：金库、雪炮、冰沟碰撞体数
  const sim = new Sim(RAPIER, level, Math.random);
  const v = sim.vault;
  const f = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
  console.log('金库', JSON.stringify(v.geo), '闸门下', v.captureY.toFixed(2), '出币点', f(v.dropPos), '提升管终点', f(v.riserPts.at(-1)));
  console.log('冰沟凸包', sim.ext.slope.hulls, '雪炮转轴', f(sim.ext.cannon.pivot), '沟顶', sim.ext.slope.L.topY.toFixed(2));
  process.exit(0);
}
for (const yaw of yaws) {
  for (const pitch of pitches) {
    let s0 = 1;
    const rng = () => {
      s0 = (s0 * 1664525 + 1013904223) >>> 0;
      return s0 / 4294967296;
    };
    const sim = new Sim(RAPIER, level, rng);
    const cn = sim.ext.cannon;
    if (cn.swing) cn.swing.amp = 0;
    cn.setAim(pitch, yaw);
    const L = sim.ext.slope.L;
    console.log(`pitch ${pitch} yaw ${yaw}  炮口 (${cn.exitPos().x.toFixed(2)}, ${cn.exitPos().y.toFixed(2)}, ${cn.exitPos().z.toFixed(2)}) 沟顶 y=${L.topY.toFixed(2)}`);
    for (let k = 0; k < N; k++) {
      const r = sim.dropCoin();
      let land = null;
      let lip = null;
      let t = 0;
      let maxY = 0;
      let air = 0;
      let tLip = 0;
      while (t < 8) {
        sim.step();
        sim.events.length = 0;
        t += sim.dt;
        if (!r.coin) continue;
        const p = r.coin.body.translation();
        if (p.z < L.wallZ) {
          const h = L.heightAt(p.x, p.z);
          const d = p.y - h;
          if (land && d > maxY) maxY = d;
          if (land && d > 0.3) air++;
          if (!land && d < 0.15) land = { s: L.wallZ - p.z, x: p.x };
        }
        if (!lip && p.z > L.wallZ) {
          const v = r.coin.body.linvel();
          lip = { x: p.x, v: Math.hypot(v.x, v.y, v.z) };
          tLip = t;
        }
        if (lip && (p.y < 1.25 || t - tLip > 0.7)) {
          lip.z = p.z;
          lip.x2 = p.x;
          break;
        }
      }
      console.log(
        `   落坡 s=${land ? land.s.toFixed(2) : '-'} x=${land ? land.x.toFixed(2) : '-'}  出沟口 x=${lip ? lip.x.toFixed(2) : '-'} v=${lip ? lip.v.toFixed(1) : '-'} 用时 ${tLip.toFixed(2)}  落点 (${lip ? lip.x2.toFixed(2) : '-'}, ${lip ? lip.z.toFixed(2) : '-'})  腾空步数 ${air} 最高离坡 ${maxY.toFixed(2)}`,
      );
      for (let i = 0; i < 30; i++) {
        sim.step();
        sim.events.length = 0;
      }
    }
  }
}
