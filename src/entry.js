// 页面入口（index.html 只加载这一个）：
//   带 ?level=N  → 直接进那一关（动态 import main.js：three、Rapier、关卡配置都在它那一包里）
//   不带          → 主菜单（src/menu/，只有一点 DOM + CSS + 六张预览图，不加载游戏），点「开始游戏」再 import main.js
// index.html 头里的一小段内联脚本已经按同样的规则设好了 <html data-mode="menu | game">，CSS 靠它决定先显示哪个，不闪加载画面。
import { showMenu } from './menu/menu.js';

const params = new URLSearchParams(location.search);

// 菜单进关用的是 pushState（地址变成 ?level=N 但没有重新加载）。按浏览器的返回 / 前进时整页重新加载，按新地址决定显示什么
window.addEventListener('popstate', () => location.reload());

if (params.has('level')) {
  document.documentElement.dataset.mode = 'game';
  import('./main.js');
} else {
  document.documentElement.dataset.mode = 'menu';
  showMenu();
}
