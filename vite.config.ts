import { defineConfig } from 'vite';

// GitHub Pages のプロジェクトページは /nyan-tsunagi/ 配下。本番ビルドだけベースパスを付ける。
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/nyan-tsunagi/' : '/',
}));
