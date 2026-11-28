// 第六关：峡谷剖面、淘金炮各俯角不计风的落点（调几何用）。node scripts/m6-probe.mjs
import { buildCanyon } from '../src/machines/m6/canyon.js';
import { GoldCannon } from '../src/machines/m6/cannon.js';
import lv from '../src/levels/level6.js';

const L = buildCanyon(lv);
for (let s = 0; s <= lv.canyon.len + 1e-6; s += 1) {
  console.log(`s=${s} z=${(L.wallZ - s).toFixed(1)} 谷底=${L.floorY(s).toFixed(2)} 半宽=${L.floorW(s).toFixed(2)} 坡顶 左=${(L.floorY(s) + L.riseAt(-1, s)).toFixed(2)} 右=${(L.floorY(s) + L.riseAt(1, s)).toFixed(2)} 崖脚外沿 左=${L.rimY(-1, s).toFixed(2)} 右=${L.rimY(1, s).toFixed(2)}`);
}
if (process.env.H) lv.cannon.height = Number(process.env.H);
if (process.env.V) lv.cannon.speed = Number(process.env.V);
const fake = { gravity: lv.physics.gravity, cfg: lv, coins: [] };
const c = new GoldCannon(fake, lv.cannon, { L });
console.log('炮轴', c.pivot);
for (const yaw of [0, 30]) {
  for (let p = lv.cannon.pitchRange[0]; p <= lv.cannon.pitchRange[1]; p += 5) {
    c.setAim(p, yaw);
    const pts = [];
    const r = c.predict(pts, 0.005);
    const bz = L.wallZ - lv.canyon.bridge.s;
    const at = pts.find((q) => q.z >= bz);
    console.log(`俯角 ${p} 朝向 ${yaw}：落点 x=${r.x.toFixed(2)} s=${(L.wallZ - r.z).toFixed(2)} y=${r.y.toFixed(2)} 飞 ${(r.n * 0.005).toFixed(2)}s；过桥处 y=${at ? at.y.toFixed(2) : '-'}（桥面 ${lv.canyon.bridge.deckY}）`);
  }
}
