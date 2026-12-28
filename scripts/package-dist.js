const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const archiver = require('archiver');
const JavaScriptObfuscator = require('javascript-obfuscator');

// 1. 루트 경로 및 설정
const rootDir = path.resolve(__dirname, '..');
const binDir = path.join(rootDir, 'bin');
const packageJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

const version = packageJson.version || '1.0.0';

// 날짜 포맷 (YYYYMMDD)
const now = new Date();
const year = now.getFullYear();
const month = String(now.getMonth() + 1).padStart(2, '0');
const day = String(now.getDate()).padStart(2, '0');
const dateStr = `${year}${month}${day}`;

const baseName = `lemail_v${version}_${dateStr}`;
const archiveName = `${baseName}.zip`;
const deployScriptName = `deploy_${baseName}.sh`;
const stagingDir = path.join(binDir, baseName);
const zipFilePath = path.join(binDir, archiveName);
const deployScriptPath = path.join(binDir, deployScriptName);

const cliArgs = new Set(process.argv.slice(2));
const includeWindows =
  cliArgs.has('--windows') || cliArgs.has('--win') || cliArgs.has('--with-windows');

if (cliArgs.has('--help') || cliArgs.has('-h')) {
  console.log('사용법: node scripts/package-dist.js [옵션]');
  console.log('  --windows, --win, --with-windows  apps/api, services/imap의 Windows 릴리즈 바이너리도 함께 빌드·포함');
  process.exit(0);
}

console.log('======================================================================');
console.log(
  `📦 [LEMail 패키징 배포] 버전: v${version} | 빌드일자: ${dateStr} | Rust 타겟: ${
    includeWindows ? 'Linux + Windows' : 'Linux (Windows 제외)'
  }`
);
console.log('======================================================================');

// 디렉터리 재귀 복사 헬퍼 함수
function copyDirSync(src, dest, ignoreList = []) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });

  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (ignoreList.includes(entry.name)) {
      continue;
    }

    let stat;
    try {
      stat = fs.statSync(srcPath);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      copyDirSync(srcPath, destPath, ignoreList);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function getAllFiles(dir) {
  let results = [];
  if (!fs.existsSync(dir)) return results;
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat && stat.isDirectory()) {
      results = results.concat(getAllFiles(fullPath));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

// Haraka JS 안전 난독화 옵션
const obfuscatorOptions = {
  compact: true,
  controlFlowFlattening: false,
  deadCodeInjection: false,
  debugProtection: false,
  disableConsoleOutput: false,
  identifierNamesGenerator: 'mangled',
  log: false,
  numbersToExpressions: false,
  renameGlobals: false,
  renameProperties: false,
  rotateStringArray: true,
  selfDefending: false,
  simplify: true,
  splitStrings: false,
  stringArray: true,
  stringArrayEncoding: ['base64'],
  stringArrayThreshold: 0.8,
  transformObjectKeys: false,
  unicodeEscapeSequence: false,
  target: 'node',
};

function buildRustBinaries(serviceRelPath, { includeWindows: withWindows = false } = {}) {
  const serviceDir = path.join(rootDir, serviceRelPath);
  const runCargoPath = `${serviceRelPath}/scripts/run-cargo.js`;
  const hasLinuxDockerfile = fs.existsSync(path.join(serviceDir, 'Dockerfile.linux-build'));

  if (process.platform === 'win32') {
    if (withWindows) {
      console.log(`  -> ${serviceRelPath} Windows 릴리즈 바이너리 빌드 (cargo build --release)...`);
      execSync(`node ${runCargoPath} build`, { stdio: 'inherit', cwd: rootDir });
    } else {
      console.log(`  -> ${serviceRelPath} Windows 릴리즈 바이너리 빌드 생략 (--windows 옵션 미지정)`);
    }

    if (hasLinuxDockerfile) {
      console.log(`  -> ${serviceRelPath} Linux(x86_64) 릴리즈 바이너리 빌드 (Docker Dockerfile.linux-build)...`);
      execSync(
        `docker build -f ${serviceRelPath}/Dockerfile.linux-build --output type=local,dest=${serviceRelPath}/dist-linux ${serviceRelPath}`,
        { stdio: 'inherit', cwd: rootDir }
      );
    }
  } else if (process.platform === 'linux') {
    console.log(`  -> ${serviceRelPath} Linux 릴리즈 바이너리 빌드 (cargo build --release)...`);
    execSync(`node ${runCargoPath} build`, { stdio: 'inherit', cwd: rootDir });

    if (withWindows) {
      console.log(`  -> ${serviceRelPath} Windows(x86_64-pc-windows-gnu) 크로스 빌드 시도...`);
      try {
        execSync(`node ${runCargoPath} build --target x86_64-pc-windows-gnu`, {
          stdio: 'inherit',
          cwd: rootDir,
        });
      } catch {
        console.warn(`⚠️ ${serviceRelPath} Windows 크로스 빌드 타겟(x86_64-pc-windows-gnu)이 없어 Linux 바이너리만 포함됩니다.`);
      }
    }
  } else {
    if (hasLinuxDockerfile) {
      console.log(`  -> ${serviceRelPath} Linux(x86_64) 릴리즈 바이너리 빌드 (Docker Dockerfile.linux-build)...`);
      execSync(
        `docker build -f ${serviceRelPath}/Dockerfile.linux-build --output type=local,dest=${serviceRelPath}/dist-linux ${serviceRelPath}`,
        { stdio: 'inherit', cwd: serviceDir }
      );
    }
    if (withWindows) {
      console.warn(`⚠️ 현재 OS(${process.platform})에서는 ${serviceRelPath} Windows 바이너리 빌드를 지원하지 않아 생략됩니다.`);
    }
  }
}

function copyRustBinaries({
  serviceRelPath,
  destDir,
  pkgName,
  binBaseName,
  includeWindows: withWindows = false,
}) {
  console.log(
    `  -> ${serviceRelPath} Rust 릴리즈 바이너리 복사 (${withWindows ? 'Windows + Linux' : 'Linux'})`
  );
  const binDestDir = path.join(destDir, 'bin');
  fs.mkdirSync(binDestDir, { recursive: true });

  const winExe = `${binBaseName}.exe`;
  const winCandidates = [
    path.join(rootDir, serviceRelPath, 'target', 'release', winExe),
    path.join(rootDir, serviceRelPath, 'target', 'x86_64-pc-windows-gnu', 'release', winExe),
  ];
  const linuxCandidates = [
    path.join(rootDir, serviceRelPath, 'dist-linux', binBaseName),
    path.join(rootDir, serviceRelPath, 'target', 'release', binBaseName),
  ];

  const srcWinBin = withWindows ? winCandidates.find((p) => fs.existsSync(p)) : null;
  const srcLinuxBin = linuxCandidates.find((p) => fs.existsSync(p));

  if (!srcWinBin && !srcLinuxBin) {
    console.error(
      `❌ ${serviceRelPath} 릴리즈 바이너리(${withWindows ? 'Windows/Linux' : 'Linux'})를 찾을 수 없습니다.`
    );
    process.exit(1);
  }

  if (withWindows) {
    if (srcWinBin) {
      fs.copyFileSync(srcWinBin, path.join(binDestDir, winExe));
      console.log(`    -> Windows 바이너리 포함: ${path.relative(rootDir, srcWinBin)}`);
    } else {
      console.warn(`⚠️ Windows 바이너리(${winExe})를 찾지 못해 생략되었습니다.`);
    }
  }

  if (srcLinuxBin) {
    const destLinuxBin = path.join(binDestDir, binBaseName);
    fs.copyFileSync(srcLinuxBin, destLinuxBin);
    try {
      fs.chmodSync(destLinuxBin, 0o755);
    } catch {
      // ignore on Windows
    }
    console.log(`    -> Linux 바이너리 포함: ${path.relative(rootDir, srcLinuxBin)}`);
  } else {
    console.warn(`⚠️ Linux 바이너리(${binBaseName})를 찾지 못해 생략되었습니다.`);
  }

  const srcPkgPath = path.join(rootDir, serviceRelPath, 'package.json');
  let srcDependencies;
  if (fs.existsSync(srcPkgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(srcPkgPath, 'utf8'));
      if (parsed.dependencies && Object.keys(parsed.dependencies).length > 0) {
        srcDependencies = parsed.dependencies;
      }
    } catch {
      // ignore parse error
    }
  }

  const startCmd =
    `node -e "const {spawnSync}=require('child_process'),p=process.platform==='win32'?'bin\\\\${winExe}':'./bin/${binBaseName}';process.exit(spawnSync(p,{stdio:'inherit'}).status??1)"`;
  const prodPkg = {
    name: pkgName,
    version: version,
    private: true,
    scripts: {
      start: startCmd,
      'start:prod': startCmd,
    },
    ...(srcDependencies ? { dependencies: srcDependencies } : {}),
  };
  fs.writeFileSync(path.join(destDir, 'package.json'), JSON.stringify(prodPkg, null, 2), 'utf8');
}

async function runPackaging() {
  // 3. 빌드 실행 확인/진행
  console.log('\n[1/5] 🛠️ 빌드 산출물 확인 및 생성...');

  console.log('  -> 공유 타입 패키지 빌드 (yarn --cwd packages/shared-types build)...');
  execSync('yarn --cwd packages/shared-types build', { stdio: 'inherit', cwd: rootDir });

  console.log('  -> Antigravity Desk 스킬 동기화 (node scripts/sync-desk-skill.js)...');
  execSync('node scripts/sync-desk-skill.js', { stdio: 'inherit', cwd: rootDir });

  console.log(`  -> apps/api Rust 릴리즈 빌드 (${includeWindows ? 'Windows + Linux' : 'Linux'})...`);
  buildRustBinaries('apps/api', { includeWindows });

  console.log(`  -> services/imap Rust 릴리즈 빌드 (${includeWindows ? 'Windows + Linux' : 'Linux'})...`);
  buildRustBinaries('services/imap', { includeWindows });

  console.log('  -> apps/web 프로덕션 빌드 (yarn --cwd apps/web build)...');
  execSync('yarn --cwd apps/web build', { stdio: 'inherit', cwd: rootDir });

  console.log('  -> apps/console 프로덕션 빌드 (yarn --cwd apps/console build)...');
  execSync('yarn --cwd apps/console build', { stdio: 'inherit', cwd: rootDir });

  console.log('  -> apps/mobile 프로덕션 빌드 (yarn --cwd apps/mobile build)...');
  execSync('yarn --cwd apps/mobile build', { stdio: 'inherit', cwd: rootDir });

  console.log('  -> apps/platform 프로덕션 빌드 (yarn --cwd apps/platform build)...');
  execSync('yarn --cwd apps/platform build', { stdio: 'inherit', cwd: rootDir });

  console.log('  -> apps/desk 프로덕션 빌드 (yarn --cwd apps/desk build)...');
  execSync('yarn --cwd apps/desk build', { stdio: 'inherit', cwd: rootDir });

  console.log('  -> apps/drive 프로덕션 빌드 (yarn --cwd apps/drive build)...');
  execSync('yarn --cwd apps/drive build', { stdio: 'inherit', cwd: rootDir });

  // 4. bin 디렉터리 준비
  console.log('\n[2/5] 📁 bin 스테이징 디렉터리 초기화...');
  if (!fs.existsSync(binDir)) {
    fs.mkdirSync(binDir, { recursive: true });
  }

  if (fs.existsSync(stagingDir)) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
  fs.mkdirSync(stagingDir, { recursive: true });

  // 5. 고객사 전달 배포 패키지 파일 복사
  console.log('\n[3/5] 🚚 배포 패키지 구성요소 복사 중...');

  // (1) 루트 설정 파일 (운영 전용 경량화 package.json)
  console.log('  -> 루트 운영 전용 package.json, yarn.lock 복사');
  const prodRootPkg = {
    name: packageJson.name || 'lemail-monorepo',
    version: version,
    private: true,
    workspaces: [
      'apps/*',
      'packages/*',
      'services/*'
    ],
    scripts: {
      "start": "yarn start:all",
      "start:all": "concurrently \"yarn start:api\" \"yarn start:web\" \"yarn start:console\" \"yarn start:mobile\" \"yarn start:platform\" \"yarn start:desk\" \"yarn start:drive\" \"yarn start:imap\" \"yarn start:haraka\"",
      "start:api": "yarn --cwd apps/api start:prod",
      "start:web": "yarn --cwd apps/web start",
      "start:console": "yarn --cwd apps/console start",
      "start:mobile": "yarn --cwd apps/mobile start",
      "start:platform": "yarn --cwd apps/platform start",
      "start:desk": "yarn --cwd apps/desk start",
      "start:drive": "yarn --cwd apps/drive start",
      "start:imap": "yarn --cwd services/imap start",
      "start:haraka": "yarn --cwd services/haraka start",
      "pm2:start": "pm2 start ecosystem.config.js",
      "pm2:stop": "pm2 stop ecosystem.config.js",
      "pm2:restart": "pm2 restart ecosystem.config.js",
      "pm2:reload": "pm2 reload ecosystem.config.js",
      "pm2:delete": "pm2 delete ecosystem.config.js",
      "pm2:status": "pm2 status",
      "pm2:logs": "pm2 logs",
      "desk:seed": "node scripts/seed-kanban.js",
      "desk:seed:reset": "node scripts/seed-kanban.js --reset",
      "desk:seed:clean": "node scripts/seed-kanban.js --clean",
      "board:seed": "node scripts/seed-board.js",
      "board:seed:reset": "node scripts/seed-board.js --reset",
      "board:seed:clean": "node scripts/seed-board.js --clean",
      "facility:seed": "node scripts/seed-facility.js",
      "facility:seed:reset": "node scripts/seed-facility.js --reset",
      "facility:seed:clean": "node scripts/seed-facility.js --clean",
      "mail:seed": "node scripts/seed-mail.js",
      "mail:seed:reset": "node scripts/seed-mail.js --reset",
      "mail:seed:clean": "node scripts/seed-mail.js --clean",
      "visitor:seed": "node scripts/seed-visitor.js",
      "visitor:seed:reset": "node scripts/seed-visitor.js --reset",
      "visitor:seed:clean": "node scripts/seed-visitor.js --clean"
    },
    dependencies: {
      "concurrently": packageJson.devDependencies?.concurrently || "^10.0.5",
      "dotenv": packageJson.devDependencies?.dotenv || "^18.0.10",
      "mysql2": packageJson.devDependencies?.mysql2 || "^3.26.1"
    },
    resolutions: {
      "modern-syslog": "file:./scripts/stubs/modern-syslog"
    },
    packageManager: "yarn@1.22.22"
  };
  fs.writeFileSync(path.join(stagingDir, 'package.json'), JSON.stringify(prodRootPkg, null, 2), 'utf8');

  if (fs.existsSync(path.join(rootDir, 'yarn.lock'))) {
    fs.copyFileSync(path.join(rootDir, 'yarn.lock'), path.join(stagingDir, 'yarn.lock'));
  }

  // (2) packages/shared-types 복사
  console.log('  -> packages/shared-types 복사');
  copyDirSync(
    path.join(rootDir, 'packages', 'shared-types'),
    path.join(stagingDir, 'packages', 'shared-types'),
    ['node_modules', '.turbo', 'src']
  );

  // (3) apps/api (Rust 릴리즈 바이너리, swagger.json, scripts, license, 운영 전용 package.json)
  const apiDest = path.join(stagingDir, 'apps', 'api');
  fs.mkdirSync(apiDest, { recursive: true });
  copyRustBinaries({
    serviceRelPath: 'apps/api',
    destDir: apiDest,
    pkgName: '@lemail/api',
    binBaseName: 'lemail-api',
    includeWindows,
  });

  if (fs.existsSync(path.join(rootDir, 'apps', 'api', 'swagger.json'))) {
    fs.copyFileSync(path.join(rootDir, 'apps', 'api', 'swagger.json'), path.join(apiDest, 'swagger.json'));
  }
  if (fs.existsSync(path.join(rootDir, 'apps', 'api', 'scripts'))) {
    copyDirSync(path.join(rootDir, 'apps', 'api', 'scripts'), path.join(apiDest, 'scripts'), ['run-cargo.js']);
  }
  if (fs.existsSync(path.join(rootDir, 'apps', 'api', 'license'))) {
    copyDirSync(path.join(rootDir, 'apps', 'api', 'license'), path.join(apiDest, 'license'));
  }

  // (4) apps/web (.next, public, scripts, next.config.mjs, 운영 전용 package.json)
  console.log('  -> apps/web 프론트엔드 산출물 및 운영 전용 package.json 복사');
  const webDest = path.join(stagingDir, 'apps', 'web');
  fs.mkdirSync(webDest, { recursive: true });

  copyDirSync(path.join(rootDir, 'apps', 'web', '.next'), path.join(webDest, '.next'), ['cache']);
  copyDirSync(path.join(rootDir, 'apps', 'web', 'public'), path.join(webDest, 'public'));
  copyDirSync(path.join(rootDir, 'apps', 'web', 'scripts'), path.join(webDest, 'scripts'));

  const originalWebPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'apps', 'web', 'package.json'), 'utf8'));
  const prodWebPkg = {
    name: originalWebPkg.name,
    version: originalWebPkg.version,
    private: true,
    scripts: {
      "start": "node scripts/start.js"
    },
    dependencies: originalWebPkg.dependencies
  };
  fs.writeFileSync(path.join(webDest, 'package.json'), JSON.stringify(prodWebPkg, null, 2), 'utf8');
  if (fs.existsSync(path.join(rootDir, 'apps', 'web', 'next.config.mjs'))) {
    fs.copyFileSync(path.join(rootDir, 'apps', 'web', 'next.config.mjs'), path.join(webDest, 'next.config.mjs'));
  }

  // (4-2) apps/mobile (.next, public, scripts, next.config.mjs, 운영 전용 package.json)
  console.log('  -> apps/mobile 프론트엔드 산출물 및 운영 전용 package.json 복사');
  const mobileDest = path.join(stagingDir, 'apps', 'mobile');
  fs.mkdirSync(mobileDest, { recursive: true });

  copyDirSync(path.join(rootDir, 'apps', 'mobile', '.next'), path.join(mobileDest, '.next'), ['cache']);
  copyDirSync(path.join(rootDir, 'apps', 'mobile', 'public'), path.join(mobileDest, 'public'));
  copyDirSync(path.join(rootDir, 'apps', 'mobile', 'scripts'), path.join(mobileDest, 'scripts'));

  const originalMobilePkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'apps', 'mobile', 'package.json'), 'utf8'));
  const prodMobilePkg = {
    name: originalMobilePkg.name,
    version: originalMobilePkg.version,
    private: true,
    scripts: {
      "start": "node scripts/start.js"
    },
    dependencies: originalMobilePkg.dependencies
  };
  fs.writeFileSync(path.join(mobileDest, 'package.json'), JSON.stringify(prodMobilePkg, null, 2), 'utf8');
  if (fs.existsSync(path.join(rootDir, 'apps', 'mobile', 'next.config.mjs'))) {
    fs.copyFileSync(path.join(rootDir, 'apps', 'mobile', 'next.config.mjs'), path.join(mobileDest, 'next.config.mjs'));
  }

  // (4-3) apps/console (.next, public, scripts, next.config.mjs, 운영 전용 package.json)
  console.log('  -> apps/console 관리자 콘솔 산출물 및 운영 전용 package.json 복사');
  const consoleDest = path.join(stagingDir, 'apps', 'console');
  fs.mkdirSync(consoleDest, { recursive: true });

  copyDirSync(path.join(rootDir, 'apps', 'console', '.next'), path.join(consoleDest, '.next'), ['cache']);
  copyDirSync(path.join(rootDir, 'apps', 'console', 'public'), path.join(consoleDest, 'public'));
  copyDirSync(path.join(rootDir, 'apps', 'console', 'scripts'), path.join(consoleDest, 'scripts'));

  const originalConsolePkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'apps', 'console', 'package.json'), 'utf8'));
  const prodConsolePkg = {
    name: originalConsolePkg.name,
    version: originalConsolePkg.version,
    private: true,
    scripts: {
      "start": "node scripts/start.js"
    },
    dependencies: originalConsolePkg.dependencies
  };
  fs.writeFileSync(path.join(consoleDest, 'package.json'), JSON.stringify(prodConsolePkg, null, 2), 'utf8');
  if (fs.existsSync(path.join(rootDir, 'apps', 'console', 'next.config.mjs'))) {
    fs.copyFileSync(path.join(rootDir, 'apps', 'console', 'next.config.mjs'), path.join(consoleDest, 'next.config.mjs'));
  }

  // (4-4) apps/platform (.next, public, next.config.mjs, 운영 전용 package.json)
  console.log('  -> apps/platform 플랫폼 콘솔 산출물 및 운영 전용 package.json 복사');
  const platformDest = path.join(stagingDir, 'apps', 'platform');
  fs.mkdirSync(platformDest, { recursive: true });

  copyDirSync(path.join(rootDir, 'apps', 'platform', '.next'), path.join(platformDest, '.next'), ['cache']);
  if (fs.existsSync(path.join(rootDir, 'apps', 'platform', 'public'))) {
    copyDirSync(path.join(rootDir, 'apps', 'platform', 'public'), path.join(platformDest, 'public'));
  }
  if (fs.existsSync(path.join(rootDir, 'apps', 'platform', 'scripts'))) {
    copyDirSync(path.join(rootDir, 'apps', 'platform', 'scripts'), path.join(platformDest, 'scripts'));
  }

  const originalPlatformPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'apps', 'platform', 'package.json'), 'utf8'));
  const prodPlatformPkg = {
    name: originalPlatformPkg.name,
    version: originalPlatformPkg.version,
    private: true,
    scripts: {
      "start": "next start -p 9400"
    },
    dependencies: originalPlatformPkg.dependencies
  };
  fs.writeFileSync(path.join(platformDest, 'package.json'), JSON.stringify(prodPlatformPkg, null, 2), 'utf8');
  if (fs.existsSync(path.join(rootDir, 'apps', 'platform', 'next.config.mjs'))) {
    fs.copyFileSync(path.join(rootDir, 'apps', 'platform', 'next.config.mjs'), path.join(platformDest, 'next.config.mjs'));
  }

  // (4-5) apps/desk (.next, public, next.config.mjs, 운영 전용 package.json)
  console.log('  -> apps/desk 업무 데스크 산출물 및 운영 전용 package.json 복사');
  const deskDest = path.join(stagingDir, 'apps', 'desk');
  fs.mkdirSync(deskDest, { recursive: true });

  copyDirSync(path.join(rootDir, 'apps', 'desk', '.next'), path.join(deskDest, '.next'), ['cache']);
  if (fs.existsSync(path.join(rootDir, 'apps', 'desk', 'public'))) {
    copyDirSync(path.join(rootDir, 'apps', 'desk', 'public'), path.join(deskDest, 'public'));
  }
  if (fs.existsSync(path.join(rootDir, 'apps', 'desk', 'scripts'))) {
    copyDirSync(path.join(rootDir, 'apps', 'desk', 'scripts'), path.join(deskDest, 'scripts'));
  }

  const originalDeskPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'apps', 'desk', 'package.json'), 'utf8'));
  const prodDeskPkg = {
    name: originalDeskPkg.name,
    version: originalDeskPkg.version,
    private: true,
    scripts: {
      "start": "next start -p 9500"
    },
    dependencies: originalDeskPkg.dependencies
  };
  fs.writeFileSync(path.join(deskDest, 'package.json'), JSON.stringify(prodDeskPkg, null, 2), 'utf8');
  if (fs.existsSync(path.join(rootDir, 'apps', 'desk', 'next.config.mjs'))) {
    fs.copyFileSync(path.join(rootDir, 'apps', 'desk', 'next.config.mjs'), path.join(deskDest, 'next.config.mjs'));
  }

  // (4-6) apps/drive (.next, public, next.config.mjs, 운영 전용 package.json)
  console.log('  -> apps/drive 드라이브 산출물 및 운영 전용 package.json 복사');
  const driveDest = path.join(stagingDir, 'apps', 'drive');
  fs.mkdirSync(driveDest, { recursive: true });

  copyDirSync(path.join(rootDir, 'apps', 'drive', '.next'), path.join(driveDest, '.next'), ['cache']);
  if (fs.existsSync(path.join(rootDir, 'apps', 'drive', 'public'))) {
    copyDirSync(path.join(rootDir, 'apps', 'drive', 'public'), path.join(driveDest, 'public'));
  }

  const originalDrivePkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'apps', 'drive', 'package.json'), 'utf8'));
  const prodDrivePkg = {
    name: originalDrivePkg.name,
    version: originalDrivePkg.version,
    private: true,
    scripts: {
      "start": "next start -p 9600"
    },
    dependencies: originalDrivePkg.dependencies
  };
  fs.writeFileSync(path.join(driveDest, 'package.json'), JSON.stringify(prodDrivePkg, null, 2), 'utf8');
  if (fs.existsSync(path.join(rootDir, 'apps', 'drive', 'next.config.mjs'))) {
    fs.copyFileSync(path.join(rootDir, 'apps', 'drive', 'next.config.mjs'), path.join(driveDest, 'next.config.mjs'));
  }

  // (5) services/imap 복사 (Rust Windows+Linux 바이너리)
  const imapDest = path.join(stagingDir, 'services', 'imap');
  fs.mkdirSync(imapDest, { recursive: true });
  copyRustBinaries({
    serviceRelPath: 'services/imap',
    destDir: imapDest,
    pkgName: '@lemail/imap',
    binBaseName: 'lemail-imap',
    includeWindows,
  });
  if (fs.existsSync(path.join(rootDir, 'services', 'imap', 'keys'))) {
    copyDirSync(path.join(rootDir, 'services', 'imap', 'keys'), path.join(imapDest, 'keys'));
  }

  // (6) services/haraka 복사 및 항상 난독화 처리
  console.log('  -> services/haraka 복사 및 JS 난독화 적용 중...');
  const harakaDest = path.join(stagingDir, 'services', 'haraka');
  fs.mkdirSync(harakaDest, { recursive: true });

  copyDirSync(
    path.join(rootDir, 'services', 'haraka'),
    harakaDest,
    ['node_modules', '.turbo', 'docs', 'README', '.env.example', '.env']
  );

  const harakaFiles = getAllFiles(harakaDest).filter((f) => f.endsWith('.js'));
  for (const jsFile of harakaFiles) {
    try {
      const srcCode = fs.readFileSync(jsFile, 'utf8');
      const obfuscated = JavaScriptObfuscator.obfuscate(srcCode, obfuscatorOptions);
      fs.writeFileSync(jsFile, obfuscated.getObfuscatedCode(), 'utf8');
    } catch (err) {
      console.error(`❌ haraka 파일 난독화 실패 [${path.relative(harakaDest, jsFile)}]:`, err);
      process.exit(1);
    }
  }

  // (7) 루트 배포 파일 복사
  if (fs.existsSync(path.join(rootDir, '.env.example'))) {
    fs.copyFileSync(path.join(rootDir, '.env.example'), path.join(stagingDir, '.env.example'));
  }
  if (fs.existsSync(path.join(rootDir, 'license_dev.lic'))) {
    fs.copyFileSync(path.join(rootDir, 'license_dev.lic'), path.join(stagingDir, 'license_dev.lic'));
  }
  if (fs.existsSync(path.join(rootDir, 'swagger.json'))) {
    fs.copyFileSync(path.join(rootDir, 'swagger.json'), path.join(stagingDir, 'swagger.json'));
  }
  if (fs.existsSync(path.join(rootDir, 'ecosystem.config.js'))) {
    const ecoContent = fs
      .readFileSync(path.join(rootDir, 'ecosystem.config.js'), 'utf8')
      .replace(/target\/release\//g, 'bin/');
    fs.writeFileSync(path.join(stagingDir, 'ecosystem.config.js'), ecoContent, 'utf8');
  }

  // (8) 데모 데이터 시드 스크립트 복사 (칸반보드 / 사내 게시판 / 시설예약 / 웹메일 / 방문관리)
  console.log('  -> 데모 데이터 시드 스크립트 복사 (seed-kanban.js, seed-board.js, seed-facility.js, seed-mail.js, seed-visitor.js, scripts/data)...');
  const scriptsDest = path.join(stagingDir, 'scripts');
  fs.mkdirSync(scriptsDest, { recursive: true });
  for (const seedScript of ['seed-kanban.js', 'seed-board.js', 'seed-facility.js', 'seed-mail.js', 'seed-visitor.js']) {
    const srcScript = path.join(rootDir, 'scripts', seedScript);
    if (fs.existsSync(srcScript)) {
      fs.copyFileSync(srcScript, path.join(scriptsDest, seedScript));
    }
  }
  const seedDataSrc = path.join(rootDir, 'scripts', 'data');
  if (fs.existsSync(seedDataSrc)) {
    copyDirSync(seedDataSrc, path.join(scriptsDest, 'data'));
  }

  // (8-2) Linux 배포 시 make/g++ 없이도 yarn install --production 이 통과되도록 modern-syslog 네이티브 빌드 스텁 생성
  const syslogStubDir = path.join(scriptsDest, 'stubs', 'modern-syslog');
  fs.mkdirSync(syslogStubDir, { recursive: true });
  fs.writeFileSync(
    path.join(syslogStubDir, 'package.json'),
    JSON.stringify(
      {
        name: 'modern-syslog',
        version: '1.2.0',
        description: 'No-op stub for Linux deployment without native build tools',
        main: 'index.js',
      },
      null,
      2
    ),
    'utf8'
  );
  fs.writeFileSync(
    path.join(syslogStubDir, 'index.js'),
    [
      "'use strict';",
      '// No-op stub: haraka-plugin-syslog is not enabled in LEMail Haraka config',
      'const noop = () => {};',
      'module.exports = {',
      '  open: noop,',
      '  close: noop,',
      '  log: noop,',
      '  upto: noop,',
      '  curmask: noop,',
      '  setmask: noop,',
      '  init: noop,',
      '  LOG_EMERG: 0,',
      '  LOG_ALERT: 1,',
      '  LOG_CRIT: 2,',
      '  LOG_ERR: 3,',
      '  LOG_WARNING: 4,',
      '  LOG_NOTICE: 5,',
      '  LOG_INFO: 6,',
      '  LOG_DEBUG: 7,',
      '};',
      '',
    ].join('\n'),
    'utf8'
  );

  // (9) docs 가이드 복사 (존재하는 경우)
  const docsSrc = path.join(rootDir, 'docs');
  if (fs.existsSync(docsSrc)) {
    console.log('  -> docs 가이드 복사...');
    copyDirSync(docsSrc, path.join(stagingDir, 'docs'));
  }

  // (9) Antigravity Desk 스킬 배포본 포함 (.agent/rules 등 내부 규칙 제외)
  const deskSkillNames = ['desk-product-dev', 'desk-ops-project', 'desk-ops-meeting'];
  const agyDest = path.join(stagingDir, 'integrations', 'antigravity');
  let copiedAnySkill = false;
  for (const skillName of deskSkillNames) {
    const deskSkillSrc = path.join(rootDir, '.agent', 'skills', skillName);
    if (fs.existsSync(deskSkillSrc)) {
      console.log(`  -> integrations/antigravity/skills/${skillName} 복사...`);
      copyDirSync(deskSkillSrc, path.join(agyDest, 'skills', skillName));
      copiedAnySkill = true;
    }
  }
  if (copiedAnySkill) {
    const agyReadme = [
      '# Antigravity / Antigravity CLI 연동 스킬 (LEMail Desk)',
      '',
      '이 폴더의 스킬을 설치하면 Antigravity IDE 및 Antigravity CLI에서 LEMail Desk 연동 워크플로우를 사용할 수 있습니다.',
      '- `skills/desk-product-dev/SKILL.md`: 제품 개발 기획·자동 등록 및 `구현대기` 레인 순차 자동 구현',
      '- `skills/desk-ops-project/SKILL.md`: 일반 기업·비개발 프로젝트(기획·행사·TF·경영지원) WBS 등록 및 `초안대기` 레인 순차 처리',
      '- `skills/desk-ops-meeting/SKILL.md`: 회의록·녹취록 분석, 액션아이템 누적 등록 및 `후속대기` 레인 팔로업 메일 초안 자동 작성',
      '',
      '## 설치 방법',
      '- **글로벌 설치 (권장, 모든 프로젝트 자동 인식)**:',
      '  `skills/<스킬명>/SKILL.md`를 `~/.gemini/config/skills/<스킬명>/SKILL.md`로 복사',
      '  또는 `npx @lineedge/lemail-mcp-server install-skill` 실행 (특정 스킬만: `--skill desk-ops-project`)',
      '- **특정 워크스페이스 설치 (Git 팀 공유)**:',
      '  대상 프로젝트의 `.agent/skills/<스킬명>/SKILL.md`로 복사',
      '  또는 `npx @lineedge/lemail-mcp-server install-skill --workspace` 실행',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(agyDest, 'README.md'), agyReadme, 'utf8');
  }

  // 6. ZIP 압축 생성
  console.log(`\n[4/5] 🗜️ ZIP 파일 생성 중: ${archiveName}...`);
  if (fs.existsSync(zipFilePath)) {
    fs.unlinkSync(zipFilePath);
  }

  await new Promise((resolve, reject) => {
    const output = fs.createWriteStream(zipFilePath);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', () => {
      const sizeMB = (archive.pointer() / (1024 * 1024)).toFixed(2);
      console.log(`  -> 압축 완료! 총 파일 크기: ${sizeMB} MB (${archive.pointer()} bytes)`);
      resolve();
    });

    archive.on('error', (err) => reject(err));

    archive.pipe(output);
    archive.directory(stagingDir, false, (entry) => {
      if (
        entry.name === 'apps/api/bin/lemail-api' ||
        entry.name === 'services/imap/bin/lemail-imap'
      ) {
        entry.mode = 0o755;
      }
      return entry;
    });
    archive.finalize();
  });

  const deployScriptContent = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    '',
    'SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"',
    `DEFAULT_ZIP="\${SCRIPT_DIR}/${archiveName}"`,
    '',
    'usage() {',
    '  echo "사용법: $0 [배포_설치_경로] [ZIP_파일_경로]"',
    '  echo "  배포_설치_경로 : 기본값 현재 디렉터리 (.)"',
    `  echo "  ZIP_파일_경로  : 기본값 \${DEFAULT_ZIP}"`,
    '}',
    '',
    'if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then',
    '  usage',
    '  exit 0',
    'fi',
    '',
    'TARGET_DIR="${1:-.}"',
    'ZIP_FILE="${2:-${DEFAULT_ZIP}}"',
    '',
    'if [[ ! -f "${ZIP_FILE}" ]]; then',
    '  echo "❌ 압축 파일을 찾을 수 없습니다: ${ZIP_FILE}" >&2',
    '  exit 1',
    'fi',
    '',
    'if ! command -v unzip >/dev/null 2>&1; then',
    '  echo "❌ unzip 명령이 설치되어 있지 않습니다. 먼저 unzip 패키지를 설치해 주세요." >&2',
    '  exit 1',
    'fi',
    '',
    'mkdir -p "${TARGET_DIR}"',
    'TARGET_DIR="$(cd "${TARGET_DIR}" && pwd)"',
    '',
    'echo "======================================================================"',
    'echo "🚀 LEMail 배포 압축 해제 시작"',
    'echo "  - 대상 경로: ${TARGET_DIR}"',
    'echo "  - 압축 파일: ${ZIP_FILE}"',
    'echo "======================================================================"',
    '',
    'NEXT_MODULES=(',
    '  "apps/web"',
    '  "apps/mobile"',
    '  "apps/console"',
    '  "apps/platform"',
    '  "apps/desk"',
    '  "apps/drive"',
    ')',
    '',
    'echo "[1/3] 🧹 기존 .next 빌드 캐시 삭제 중..."',
    'for mod in "${NEXT_MODULES[@]}"; do',
    '  NEXT_PATH="${TARGET_DIR}/${mod}/.next"',
    '  if [[ -d "${NEXT_PATH}" ]]; then',
    '    echo "  -> 삭제: ${NEXT_PATH}"',
    '    rm -rf "${NEXT_PATH}"',
    '  fi',
    'done',
    '',
    'echo "[2/3] 📦 압축 파일 해제 중..."',
    'unzip -o -q "${ZIP_FILE}" -d "${TARGET_DIR}"',
    '',
    'echo "[3/3] 🔐 실행 권한 점검..."',
    'for bin_rel in "apps/api/bin/lemail-api" "services/imap/bin/lemail-imap"; do',
    '  BIN_PATH="${TARGET_DIR}/${bin_rel}"',
    '  if [[ -f "${BIN_PATH}" ]]; then',
    '    chmod +x "${BIN_PATH}"',
    '  fi',
    'done',
    '',
    'echo "✅ 배포 파일 반영 완료!"',
    'echo "다음 명령으로 의존성 동기화 및 서비스를 재시작하세요:"',
    'echo "  cd ${TARGET_DIR} && yarn install --production && pm2 restart ecosystem.config.js"',
    '',
  ].join('\n');

  fs.writeFileSync(deployScriptPath, deployScriptContent, 'utf8');
  try {
    fs.chmodSync(deployScriptPath, 0o755);
  } catch {
    // ignore on Windows
  }

  console.log('\n[5/5] ✅ 패키징 배포 산출물 생성 완료!');
  console.log(`📂 복사 디렉터리: ${stagingDir}`);
  console.log(`🎁 압축 배포 파일: ${zipFilePath}`);
  console.log(`📜 배포 해제 스크립트: ${deployScriptPath}`);
  console.log('======================================================================\n');
}

runPackaging().catch((err) => {
  console.error('❌ 패키징 배포 중 오류 발생:', err);
  process.exit(1);
});
