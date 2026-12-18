/**
 * LEMail 엔터프라이즈 메일 플랫폼 PM2 프로세스 설정 파일
 * 
 * 실행 방법:
 *   - 전체 서비스 시작: pm2 start ecosystem.config.js
 *   - 서비스 재시작:    pm2 restart ecosystem.config.js
 *   - 무중단 리로드:    pm2 reload ecosystem.config.js
 *   - 서비스 중지:      pm2 stop ecosystem.config.js
 *   - 프로세스 삭제:    pm2 delete ecosystem.config.js
 *   - 상태 확인:        pm2 status
 *   - 실시간 로그:      pm2 logs
 *   - 부팅 시 자동실행: pm2 startup && pm2 save
 */

const apiBinName =
  process.platform === 'win32' ? 'lemail-api.exe' : 'lemail-api';
const imapBinName =
  process.platform === 'win32' ? 'lemail-imap.exe' : 'lemail-imap';

module.exports = {
  apps: [
    {
      name: 'lemail-api',
      cwd: './apps/api',
      script: `target/release/${apiBinName}`,
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '1G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9200,
        RUST_LOG: 'info',
      },
    },
    {
      name: 'lemail-web',
      cwd: './apps/web',
      script: 'scripts/start.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9000,
      },
    },
    {
      name: 'lemail-console',
      cwd: './apps/console',
      script: 'scripts/start.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9100,
      },
    },
    {
      name: 'lemail-mobile',
      cwd: './apps/mobile',
      script: 'scripts/start.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9300,
      },
    },
    {
      name: 'lemail-platform',
      cwd: './apps/platform',
      script: '../../node_modules/next/dist/bin/next',
      args: 'start -p 9400',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9400,
      },
    },
    {
      name: 'lemail-desk',
      cwd: './apps/desk',
      script: '../../node_modules/next/dist/bin/next',
      args: 'start -p 9500',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9500,
      },
    },
    {
      name: 'lemail-drive',
      cwd: './apps/drive',
      script: '../../node_modules/next/dist/bin/next',
      args: 'start -p 9600',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
        PORT: 9600,
      },
    },
    {
      name: 'lemail-imap',
      cwd: './services/imap',
      script: `target/release/${imapBinName}`,
      interpreter: 'none',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '512M',
      time: true,
      env: {
        RUST_LOG: 'info',
      },
    },
    {
      name: 'lemail-haraka',
      cwd: './services/haraka',
      script: 'index.js',
      instances: 1,
      exec_mode: 'fork',
      node_args: '--max-old-space-size=2048',
      autorestart: true,
      max_restarts: 10,
      restart_delay: 5000,
      watch: false,
      max_memory_restart: '2G',
      time: true,
      env: {
        NODE_ENV: 'production',
      },
    },
  ],
};
