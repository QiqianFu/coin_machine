// 终极大奖的画面总管（五关共用，核心 view.js 在关卡画面扩展建好之后创建它）：
//   玻璃金库 + 提升管 / 出币管（vaultView.js）、旋转飘台（floatDeck.js）、金库老虎机（finaleSlotView.js），
//   以及「熄灯」：什么时候压暗全场、聚光哪些东西（调核心的 view.setSpotlight）。
// 摆放全部读关卡的 finale 段（levelN.js）：vault / lift / pour 的几何在物理那边（sim.vault），deck / slot 只有画面。
//
// 熄灯的时机：
//   终极大奖 intro / spin / result   压暗 0.9，聚光老虎机 + 飘台
//   终极大奖 pour                    压暗 0.4（台面要看得见硬币落下来），聚光金库（连同出币管）+ 老虎机
//   终极大奖 outro                   灯光恢复
//   各关自己的超级阶段（rules.superBlend > 0.5）  压暗 0.45，聚光这一关的抽奖装置（画面扩展的 spotFocus，
//                                    第一关是显示器、第二关是转盘塔）；没有给 spotFocus 的关卡不压暗
import * as THREE from 'three';
import { buildVaultView } from './vaultView.js';
import { buildFloatDeck } from './floatDeck.js';
import { buildFinaleSlot } from './finaleSlotView.js';
import { finaleRulesCfg } from '../../finale.js';
import { finaleSkin } from './skin.js';

const hex = (c) => '#' + new THREE.Color(c).getHexString();

export class FinaleView {
  constructor(view) {
    this.view = view;
    const cfg = view.cfg;
    const fin = cfg.finale;
    const scene = view.scene;
    this.rulesCfg = finaleRulesCfg(cfg);
    const face = fin.vault.face ?? ((cfg.camera && cfg.camera.yaw) || 0);
    this.vault = buildVaultView({ scene, vault: view.sim.vault, view, face, fin });
    // 飘台上三个球的颜色：跟着小球的皮肤走（第四关的蓝球是黑球）
    const skin = view.wheelCfg.ballSkin || {};
    const colors = {
      red: (skin.red && skin.red.color) ?? 0xe8182c,
      blue: (skin.blue && skin.blue.color) ?? 0x1c6cf0,
      gold: (skin.gold && skin.gold.color) ?? 0xffb81c,
    };
    // 黑球太暗：飘台上用亮一点的灰蓝描出来
    if (new THREE.Color(colors.blue).getHSL({}).l < 0.12) colors.blue = 0x8a93a8;
    this.colors = colors;
    const fskin = finaleSkin(fin); // 机身换皮（skin.js）
    this.deck = fin.deck ? buildFloatDeck({ scene, cfg: fin.deck, colors, view, skin: fskin }) : null;
    this.slot = buildFinaleSlot({ scene, cfg: fin.slot, rulesCfg: this.rulesCfg, view, skin: fskin });
    this.framePoints = [...this.vault.framePoints, ...(this.deck ? this.deck.framePoints : [])];
    this.time = 0;
    this._lotteryFocus = null;
    void hex;
  }

  // 这一关的抽奖装置（普通超级阶段聚光用）：画面扩展的 spotFocus，没有就用核心认识的（显示器 / 转盘塔）
  _lottery() {
    if (this._lotteryFocus) return this._lotteryFocus;
    const v = this.view;
    let list = null;
    if (v.ext && v.ext.spotFocus) list = typeof v.ext.spotFocus === 'function' ? v.ext.spotFocus() : v.ext.spotFocus;
    else if (v.tower) list = [v.tower.group];
    else if (v.sim.layout.hasBoard && v.screen) list = [v.screen.group];
    this._lotteryFocus = (list || []).filter(Boolean);
    return this._lotteryFocus;
  }

  onEvent(e) {
    const v = this.view;
    const g = v.sim.vault.geo;
    switch (e.type) {
      case 'vaultArrive':
        this.vault.kick();
        v.burst(e.x, e.y - 0.2, e.z, 4, 0xffd060, 1.5);
        break;
      case 'vaultSpawn':
        if (Math.random() < 0.5) v.burst(e.x, e.y, e.z, 5, 0xffd060, 2.5);
        break;
      case 'gate':
        if (e.open) v.burst(g.x, g.gateY - 0.4, g.z, 50, 0xffd060, 5);
        break;
      case 'finale': {
        const s = this.view.cfg.finale.slot;
        if (e.phase === 'result') v.burst(s.x, s.y + 1.5, s.z + 1, e.key === 'none' ? 40 : 120, 0xffd060, 8);
        else if (e.phase === 'reach') v.burst(s.x, s.y + 2.6, s.z + 0.6, 40, 0xff4060, 5);
        break;
      }
    }
  }

  update(dt, rules) {
    this.time += dt;
    const t = this.time;
    const fin = rules && rules.finale;
    const ph = fin ? fin.phase : '';
    this.vault.update(dt, t, ph === 'pour' || ph === 'result');
    if (this.deck) this.deck.update(dt, t, fin ? fin.shownLamps : null, !!(fin && fin.celebrating));
    this.slot.update(dt, t, fin);

    // 熄灯
    const view = this.view;
    if (ph === 'intro' || ph === 'spin' || ph === 'result') {
      view.setSpotlight(0.9, this.deck ? [this.slot.group, this.deck.group] : [this.slot.group]);
    } else if (ph === 'pour') {
      // 开闸倒币时不再压暗：金库的币是从各关自己的出币口（火山口、滑梯、雪炮……）出来、顺着地形滑下去的，
      // 压暗全场会把它们一起压暗，最好看的那一段反而看不清
      view.setSpotlight(0);
    } else if (ph === 'outro') {
      view.setSpotlight(0);
    } else if (rules && rules.superBlend > 0.5 && this._lottery().length) {
      view.setSpotlight(0.45, this._lottery());
    } else {
      view.setSpotlight(0);
    }
  }
}
