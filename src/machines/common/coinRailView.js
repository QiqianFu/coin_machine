// 进币轨的画面（物理在 coinRail.js）：两片半高的金属片夹着硬币，下面一条托底的轨条，
// 上端一个进币盒（硬币从它里面出来，盖住硬币凭空出现的那一瞬间），外加几个把金属片锁在一起的铆钉和支架。
// 轨上滚着的硬币直接用核心的硬币网格和材质来画（和台面上的硬币一模一样）。
//
// 用法（在关卡的画面扩展里）：
//   this.railView = new CoinRailView({ scene, view, mats, rail, box: true });
//   update(dt) { this.railView.update(dt); }
//   this.railView.group 是整套零件的组（跟着 rail.offset 平移），想加支架、灯之类可以往里 add
import * as THREE from 'three';

const MAX = 12;

export class CoinRailView {
  // rail: CoinRail 实例；box: 上端要不要画进币盒；plateColor: 金属片的颜色（默认用镀铬）
  constructor({ scene, view, mats, rail, box = true, plateMat = null, accent = 0xffc23a }) {
    this.rail = rail;
    const coin = view.cfg.coin;
    const R = coin.radius;
    const T = coin.thickness;
    const len = rail.len;
    const g = (this.group = new THREE.Group());
    scene.add(g);

    // 局部坐标：+z 沿轨道往下（from → to），+y 垂直轨道朝上，x 是硬币的厚度方向。原点在轨道上端的硬币中心
    const frame = (this.frame = new THREE.Group());
    const d = new THREE.Vector3(rail.dir.x, rail.dir.y, rail.dir.z);
    const ax = new THREE.Vector3(rail.axis.x, 0, rail.axis.z);
    const up = new THREE.Vector3().crossVectors(d, ax).normalize();
    if (up.y < 0) {
      up.negate();
      ax.negate();
    }
    frame.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax, up, d));
    g.add(frame);
    this._ver = rail.ver ?? 0; // 轨道运行中改了朝向（rail.setEnds）就重新摆 frame，见 update()

    const metal = plateMat || new THREE.MeshStandardMaterial({ color: 0xdfe5ee, roughness: 0.22, metalness: 1.0, envMapIntensity: 1.3 });
    const edge = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.3, metalness: 1.0 });
    const plateH = R; // 半高：只夹住硬币的下半截，上半截露在外面
    const plateT = 0.035;
    const gap = T + 0.03; // 两片之间的缝正好一枚硬币厚（留一点余量）
    for (const s of [-1, 1]) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(plateT, plateH, len + R * 0.6), metal);
      plate.position.set(s * (gap / 2 + plateT / 2), -R + plateH / 2, len / 2);
      plate.castShadow = true;
      plate.receiveShadow = true;
      // 上沿一条金色的包边
      const trim = new THREE.Mesh(new THREE.BoxGeometry(plateT + 0.012, 0.03, len + R * 0.6), edge);
      trim.position.set(s * (gap / 2 + plateT / 2), -R + plateH + 0.015, len / 2);
      frame.add(plate, trim);
    }
    // 托底的轨条（硬币的下沿压在它上面滚）
    const floor = new THREE.Mesh(new THREE.BoxGeometry(gap + plateT * 2, 0.04, len + R * 0.6), metal);
    floor.position.set(0, -R - 0.02, len / 2);
    floor.receiveShadow = true;
    frame.add(floor);
    // 把两片金属片锁在一起的铆钉 / 横销
    const pinGeo = new THREE.CylinderGeometry(0.035, 0.035, gap + plateT * 2 + 0.06, 10);
    pinGeo.rotateZ(Math.PI / 2);
    const n = Math.max(2, Math.round(len / 0.9));
    for (let i = 0; i < n; i++) {
      const pin = new THREE.Mesh(pinGeo, edge);
      pin.position.set(0, -R + 0.07, (len * (i + 0.5)) / n);
      frame.add(pin);
    }
    // 上端的进币盒：硬币从它里面出来
    if (box) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.5, R * 2 + 0.36, R * 2 + 0.5), mats.wall);
      b.position.set(0, 0.04, -R * 0.45);
      b.castShadow = true;
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, R * 2 + 0.52), edge);
      slot.position.set(0, R + 0.2, -R * 0.45);
      frame.add(b, slot);
    }

    // 轨上的硬币：借用核心硬币网格的几何体和材质
    this.coins = new THREE.InstancedMesh(view.coinMesh.geometry, view.coinMesh.material, MAX);
    this.coins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coins.castShadow = true;
    this.coins.frustumCulled = false;
    this.coins.count = 0;
    scene.add(this.coins);

    this._m4 = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._q0 = new THREE.Quaternion(rail.rot.x, rail.rot.y, rail.rot.z, rail.rot.w);
    this._qs = new THREE.Quaternion();
    this._s = new THREE.Vector3(1, 1, 1);
    this._yAxis = new THREE.Vector3(0, 1, 0);
    this.update(0);
  }

  // 轨道朝向变了（rail.setEnds）：重新摆 frame 和轨上硬币立着的姿态。只转不伸缩（零件是按建的时候的长度做的）
  _reorient() {
    const rail = this.rail;
    const d = this._p.set(rail.dir.x, rail.dir.y, rail.dir.z);
    const ax = new THREE.Vector3(rail.axis.x, 0, rail.axis.z);
    const up = new THREE.Vector3().crossVectors(d, ax).normalize();
    if (up.y < 0) {
      up.negate();
      ax.negate();
    }
    this.frame.quaternion.setFromRotationMatrix(this._m4.makeBasis(ax, up, d));
    this._q0.set(rail.rot.x, rail.rot.y, rail.rot.z, rail.rot.w);
  }

  update() {
    const rail = this.rail;
    if ((rail.ver ?? 0) !== this._ver) {
      this._ver = rail.ver;
      this._reorient();
    }
    this.group.position.set(rail.from.x + rail.offset.x, rail.from.y + rail.offset.y, rail.from.z + rail.offset.z);
    let n = 0;
    for (const r of rail.riders) {
      if (n >= MAX) break;
      // 立着的姿态 × 绕自己的轴滚过的角度
      this._qs.setFromAxisAngle(this._yAxis, -r.spin);
      this._q.copy(this._q0).multiply(this._qs);
      this._m4.compose(this._p.set(r.x, r.y, r.z), this._q, this._s);
      this.coins.setMatrixAt(n++, this._m4);
    }
    this.coins.count = n;
    this.coins.instanceMatrix.needsUpdate = true;
  }
}
