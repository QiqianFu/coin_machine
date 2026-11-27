// Vite 配置。base 用相对路径：打包出来的 dist/ 放在任何子路径下都能打开
// （GitHub Pages 的网址是 https://qiqianfu.github.io/coin_machine/，不在根路径）
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
});
