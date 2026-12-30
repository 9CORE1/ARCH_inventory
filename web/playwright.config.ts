import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  // 여러 시험이 함께 AI 판독을 돌리면 한 장에 5초(기본값)를 넘기기도 한다.
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 3,
  reporter: 'line',
  use: {
    baseURL: 'http://127.0.0.1:4179',
    channel: 'chrome',
    viewport: { width: 1360, height: 900 },
    trace: 'retain-on-failure',
  },
  // 사람이 보는 미리보기 서버를 켜 둔 채로도 시험할 수 있게 한다. 포트가 다르고 dist/를 읽기만 한다.
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4179 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:4179',
    timeout: 15_000,
  },
})
