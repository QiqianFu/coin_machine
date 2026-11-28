// Vite 配置。base 用相对路径：打包出来的 dist/ 放在任何子路径下都能打开
// （GitHub Pages 的网址是 https://qiqianfu.github.io/coin_machine/，不在根路径）
import { defineConfig } from 'vite';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// 主菜单预览图的接收端（只在开发服务器里有，打包不受影响）：
// 截图模式（?level=N&capture=1，见 src/capture.js）把画面 POST 到 /__capture?level=N，这里写进 src/menu/previews/levelN.webp
const PREVIEW_DIR = fileURLToPath(new URL('./src/menu/previews/', import.meta.url));
const MAX_BYTES = 2 * 1024 * 1024;

function capturePreviews() {
  return {
    name: 'menu-preview-capture',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__capture', (req, res) => {
        const fail = (code, msg) => {
          res.statusCode = code;
          res.end(msg);
        };
        if (req.method !== 'POST') return fail(405, '只收 POST');
        const level = Number(new URL(req.url, 'http://x').searchParams.get('level'));
        if (!Number.isInteger(level) || level < 1 || level > 99) return fail(400, 'level 不对');
        const chunks = [];
        let size = 0;
        req.on('data', (c) => {
          size += c.length;
          if (size <= MAX_BYTES) chunks.push(c);
        });
        req.on('end', () => {
          if (size > MAX_BYTES) return fail(413, '图太大');
          const buf = Buffer.concat(chunks);
          // webp 文件头：RIFF....WEBP
          if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
            return fail(400, '不是 webp');
          }
          mkdirSync(PREVIEW_DIR, { recursive: true });
          const file = `level${level}.webp`;
          writeFileSync(PREVIEW_DIR + file, buf);
          server.config.logger.info(`[截图] 写入 src/menu/previews/${file}（${Math.round(buf.length / 1024)} KB）`);
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ file: `src/menu/previews/${file}`, bytes: buf.length }));
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [capturePreviews()],
  // 截图写进 previews/ 时不要触发热更新：主菜单的 glob 引用着这个文件夹，否则截图页会被整页刷新、同一关重复截
  server: { watch: { ignored: ['**/src/menu/previews/**'] } },
});
