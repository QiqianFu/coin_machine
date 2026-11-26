// 转盘塔（第二关机器左边那座两层的实体转盘）的画面。只读 sim.roulette 的状态，不参与物理。
// 几何全部来自 roulette.layout（和物理共用同一份，见 roulette.js 的 buildRouletteLayout）。
//
// 对外接口（view.js / main.js 只用这几个）：
//   new TowerView({ scene, roulette, cfg, wheelCfg, mats })
//   update(dt, rules)        每帧：同步两层盘的转角和所有球的位置；rules 是规则对象（读 theme / superBlend）
//   flash(tier, index)       第 tier 层第 index 个洞出结果了，高亮一下
//   framePoints              THREE.Vector3[]，塔的外轮廓上的几个点，给相机取景用
//   shadowBounds             { x0, x1 } 塔在 x 方向上的范围，给主光源的阴影相机用
import * as THREE from 'three';

const MAX_BALLS = 24;

export class TowerView {
  constructor({ scene, roulette, cfg, wheelCfg, mats }) {
    this.scene = scene;
    this.roulette = roulette;
    this.cfg = cfg;
    this.wheelCfg = wheelCfg;
    this.mats = mats;
    this.time = 0;
    const L = roulette.layout;
    const { x: cx, z: cz } = L.center;
    this.group = new THREE.Group();
    scene.add(this.group);

    const meshOf = ({ vertices, indices }, mat) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      return m;
    };

    // 两层盘：固定的碗 + 会转的盘（带洞）+ 轴帽
    this.discs = [];
    L.tiers.forEach((t) => {
      const bowlMat = new THREE.MeshStandardMaterial({ color: 0x2a2f3c, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide });
      this.group.add(meshOf(t.bowl, bowlMat));
      const discMat = new THREE.MeshStandardMaterial({ color: 0xc9a23a, roughness: 0.35, metalness: 0.9, side: THREE.DoubleSide });
      const disc = new THREE.Group();
      disc.position.set(cx, t.y, cz);
      disc.add(meshOf(t.disc, discMat));
      const hub = new THREE.Mesh(new THREE.ConeGeometry(t.hub.r, t.hub.h, 32), mats.chrome);
      hub.position.y = t.hub.baseY + t.hub.h / 2;
      disc.add(hub);
      this.group.add(disc);
      this.discs.push(disc);
    });

    // 球
    const ballMat = new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.12, metalness: 1.0 });
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(L.ballR, 24, 16), ballMat, MAX_BALLS);
    this.balls.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.balls.castShadow = true;
    this.balls.frustumCulled = false;
    this.balls.count = 0;
    this.group.add(this.balls);

    const R = L.outerR + 0.3;
    this.framePoints = [];
    for (const y of [L.topY + 0.6, L.bottomY]) {
      for (const dz of [-R, R]) this.framePoints.push(new THREE.Vector3(cx - R, y, cz + dz));
    }
    this.shadowBounds = { x0: cx - R, x1: cx + R };

    this._m4 = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3(1, 1, 1);
  }

  flash(tier, index) {
    // TODO: 洞口高亮
  }

  update(dt, rules) {
    this.time += dt;
    const rt = this.roulette;
    rt.discs.forEach((d, i) => (this.discs[i].rotation.y = d.angle));
    let n = 0;
    for (const b of rt.balls) {
      if (n >= MAX_BALLS) break;
      this._m4.compose(this._p.set(b.x, b.y, b.z), this._q.set(b.qx, b.qy, b.qz, b.qw), this._s);
      this.balls.setMatrixAt(n++, this._m4);
    }
    this.balls.count = n;
    this.balls.instanceMatrix.needsUpdate = true;
  }
}
