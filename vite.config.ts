/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API_PORT = Number(process.env.API_PORT || 1101);

/** 배포 주소 경로 (예: its.itket.com/pagefy/). 개발 서버는 localhost:4000/ 에서 그대로 연다 (2026-11-30 사용자: 1100 → 4000) */
export const BASE_PATH = '/pagefy/';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? BASE_PATH : '/',
  plugins: [react()],
  server: {
    port: 4000,
    strictPort: true,
    // Claude API 호출은 API 키가 있는 서버(server/index.ts)에서만 한다 → /api 는 서버로 넘긴다
    proxy: { '/api': { target: `http://127.0.0.1:${API_PORT}`, changeOrigin: true } },
  },
  worker: { format: 'es' },
  // its-ui 1.1.0 부터 컴포넌트를 불러오면 style.css 도 함께 불러온다 → 테스트(Node)는 node_modules 의 .css 를 못 읽어
  // 그 컴포넌트를 쓰는 테스트 파일이 통째로 실패한다. its-ui 는 vitest 가 변환하게 해 CSS 를 처리시킨다 (2026-12-01)
  test: { server: { deps: { inline: ['@its-mkt/its-ui'] } } },
  build: {
    rolldownOptions: {
      output: {
        // 라이브러리는 화면 코드와 따로 묶는다 — 화면만 고쳐 배포해도 라이브러리 파일은 브라우저 캐시를 그대로 쓴다 (2026-12-01 속도 개선)
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'supabase', test: /node_modules[\\/]@supabase[\\/]/, priority: 20 },
            { name: 'ui', test: /node_modules[\\/](radix-ui|@radix-ui|lucide-react|@floating-ui|@its-mkt)[\\/]/, priority: 10 },
            { name: 'vendor', test: /node_modules[\\/]/, priority: 0 },
          ],
        },
      },
    },
  },
}));
