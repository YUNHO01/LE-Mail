#!/usr/bin/env node
'use strict';

/**
 * LEMail Platform 오류 로그 추출 및 보안(해킹 흔적) 분석 스크립트
 *
 * 외부 의존성 없이 Node.js 기본 내장 모듈만 사용하므로 배포 서버에서 즉시 실행 가능합니다.
 *
 * 사용 예시:
 *   node scripts/analyze-platform-logs.js
 *   node scripts/analyze-platform-logs.js --input /root/.pm2/logs
 *   node scripts/analyze-platform-logs.js --input ./lemail-platform-error.log --since 2026-12-01
 *   node scripts/analyze-platform-logs.js --app lemail-web --out-dir ./audit-output
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const readline = require('readline');

// ============================================================================
// 1. CLI 인자 파싱
// ============================================================================
function printHelp() {
  console.log(`
LEMail Platform 오류 로그 추출 및 보안 분석 스크립트

사용법:
  node scripts/analyze-platform-logs.js [옵션]

옵션:
  -i, --input <경로>      분석할 로그 파일 또는 디렉토리 (여러 번 지정 가능)
                          미지정 시 PM2 로그 디렉토리(~/.pm2/logs 또는 $PM2_HOME/logs)에서
                          --app 이름과 일치하는 로그를 자동 탐색합니다.
  -a, --app <이름>        자동 탐색할 PM2 앱 이름 (기본값: lemail-platform)
  -o, --out-dir <경로>    추출 결과 및 리포트 저장 디렉토리
                          (기본값: ./platform-log-analysis-<timestamp>)
      --since <날짜>      시작 일시 필터 (예: 2026-12-01 또는 2026-12-01T00:00:00)
      --until <날짜>      종료 일시 필터 (예: 2026-12-10 또는 2026-12-10T23:59:59)
      --error-only        *-error*.log 파일만 분석 (out 로그 제외)
      --all-errors        해킹 의심 로그뿐 아니라 모든 런타임 에러도 extracted-errors.jsonl에 포함 (기본값: true)
      --suspicious-only   보안 위협 패턴이 탐지된 이벤트만 추출
      --max-samples <N>   리포트에 포함할 최대 샘플 수 (기본값: 20)
  -h, --help              도움말 출력

생성되는 파일:
  - report.md                 종합 보안 분석 리포트 (공격 유형, Top IP, 경로, 대응 가이드)
  - security-suspicious.log   해킹 의심 이벤트 원문 로그 (증거 보존 및 상세 검토용)
  - extracted-errors.jsonl    구조화된 전체 추출 이벤트 (JSON Lines)
  - summary.csv               엑셀/스프레드시트 분석용 요약 CSV
`);
}

function parseArgs(argv) {
  const opts = {
    inputs: [],
    app: 'lemail-platform',
    outDir: null,
    since: null,
    until: null,
    errorOnly: false,
    suspiciousOnly: false,
    maxSamples: 20,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        printHelp();
        process.exit(0);
        break;
      case '-i':
      case '--input':
        if (!argv[i + 1]) throw new Error(`${arg} 옵션에 경로가 필요합니다.`);
        opts.inputs.push(argv[++i]);
        break;
      case '-a':
      case '--app':
        if (!argv[i + 1]) throw new Error(`${arg} 옵션에 앱 이름이 필요합니다.`);
        opts.app = argv[++i];
        break;
      case '-o':
      case '--out-dir':
        if (!argv[i + 1]) throw new Error(`${arg} 옵션에 출력 경로가 필요합니다.`);
        opts.outDir = argv[++i];
        break;
      case '--since':
        if (!argv[i + 1]) throw new Error('--since 옵션에 날짜가 필요합니다.');
        opts.since = new Date(argv[++i]);
        if (Number.isNaN(opts.since.getTime())) throw new Error('유효하지 않은 --since 날짜 형식입니다.');
        break;
      case '--until': {
        if (!argv[i + 1]) throw new Error('--until 옵션에 날짜가 필요합니다.');
        const raw = argv[++i];
        // YYYY-MM-DD 형태면 해당 날짜 끝(23:59:59.999)까지 포함
        opts.until = /^\d{4}-\d{2}-\d{2}$/.test(raw)
          ? new Date(`${raw}T23:59:59.999`)
          : new Date(raw);
        if (Number.isNaN(opts.until.getTime())) throw new Error('유효하지 않은 --until 날짜 형식입니다.');
        break;
      }
      case '--error-only':
        opts.errorOnly = true;
        break;
      case '--suspicious-only':
        opts.suspiciousOnly = true;
        break;
      case '--max-samples':
        opts.maxSamples = Math.max(1, parseInt(argv[++i], 10) || 20);
        break;
      default:
        if (arg.startsWith('-')) {
          throw new Error(`알 수 없는 옵션입니다: ${arg}`);
        }
        opts.inputs.push(arg);
        break;
    }
  }

  return opts;
}

// ============================================================================
// 2. 보안 탐지 룰셋 (Next.js 16 / React 19 / Node.js / Web 특화)
// ============================================================================
const SEVERITY_RANK = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
  INFO: 0,
};

const SECURITY_RULES = [
  {
    id: 'RCE_COMMAND_INJECTION',
    category: 'RCE / 명령어 주입 시도',
    severity: 'CRITICAL',
    description: '원격 코드 실행(RCE), 쉘 명령어 주입, 악성코드 다운로드 또는 리버스 쉘 흔적',
    patterns: [
      /\b(?:wget|curl)\s+(?:https?:\/\/|ftp:\/\/|-[a-zA-Z]*[Oos])/i,
      /\b(?:bash|sh|zsh|dash)\s+-[ci]\b/i,
      /\/bin\/(?:ba)?sh\b/i,
      /\b(?:powershell|pwsh|cmd\.exe)\b/i,
      /\bbase64\s+(?:-d|--decode)\b/i,
      /\b(?:python3?|perl|ruby|php)\s+-[ce]\b/i,
      /\b(?:nc|ncat|netcat)\s+.*-[el]/i,
      /\/dev\/tcp\/\d+\.\d+\.\d+\.\d+\/\d+/i,
      /\b(?:xmrig|minerd|kinsing|kthreadd|masscan|zmap)\b/i,
      /\bchild_process\b|\bexecSync\b|\bspawnSync\b|\bexecFile\b/i,
      /\bprocess\.mainModule\b|\bprocess\.binding\b/i,
      /\bchmod\s+\+x\b|\bnohup\s+/i,
    ],
  },
  {
    id: 'RSC_SERVER_ACTION_EXPLOIT',
    category: 'Next.js Server Action / RSC 악용 시도',
    severity: 'CRITICAL',
    description: 'Next.js Server Action / React Server Components(Flight) 역직렬화 및 프로토타입 오염 시도',
    patterns: [
      /Failed to find Server Action/i,
      /Invalid Server Action/i,
      /x-action|next-action/i,
      /__proto__|constructor\s*\[|constructor\.constructor|\bprototype\b/i,
      /Server Actions must be called/i,
      /NEXT_HTTP_ERROR_FALLBACK|NEXT_REDIRECT.*(?:http|javascript|data):/i,
    ],
  },
  {
    id: 'MIDDLEWARE_AUTH_BYPASS',
    category: 'Next.js 미들웨어/인증 우회 시도',
    severity: 'CRITICAL',
    description: 'x-middleware-subrequest 헤더 변조(CVE-2025-29927 등) 또는 인증 토큰 위변조 시도',
    patterns: [
      /x-middleware-subrequest/i,
      /x-middleware-invoke|x-middleware-next/i,
      /invalid signature|jwt malformed|jwt expired|unauthorized access/i,
    ],
  },
  {
    id: 'PATH_TRAVERSAL_LFI',
    category: '경로 탐색(Path Traversal) / LFI',
    severity: 'HIGH',
    description: '상위 디렉토리 탈출(../) 또는 시스템/설정 민감 파일(.env, /etc/passwd 등) 탈취 시도',
    patterns: [
      /(?:\.\.\/){2,}|(?:\.\.\\){2,}/,
      /%2e%2e(?:%2f|%5c|\/|\\)|%252e%252e/i,
      /\/etc\/(?:passwd|shadow|hosts|issue)/i,
      /\/proc\/self\/(?:environ|cmdline|fd)/i,
      /(?:^|[\s"'\/])\.env(?:\.local|\.prod|\.production|\.bak)?(?:$|[\s"'?&#])/i,
      /(?:^|[\s"'\/])\.git\/(?:config|HEAD|index)/i,
      /(?:win\.ini|boot\.ini|system32)/i,
    ],
  },
  {
    id: 'SSRF_INTERNAL_PROBE',
    category: 'SSRF / 내부망·메타데이터 탐색',
    severity: 'HIGH',
    description: '클라우드 메타데이터(169.254.169.254) 또는 내부망/로컬 포트 스캐닝 시도',
    patterns: [
      /169\.254\.169\.254/,
      /metadata\.google\.internal|100\.100\.100\.200/i,
      /\b(?:gopher|dict|ldap|ldaps|rmi|file):\/\//i,
      /\/_next\/image\?[^ \n]*url=(?:https?:\/\/(?:127\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.|localhost|169\.254\.))/i,
      /\bjndi:(?:ldap|rmi|dns|nis|iiop):/i,
    ],
  },
  {
    id: 'SQLI_XSS_INJECTION',
    category: 'SQL Injection / XSS 시도',
    severity: 'HIGH',
    description: 'SQL 인젝션 구문 또는 스크립트(XSS) 삽입 시도',
    patterns: [
      /\bUNION\s+(?:ALL\s+)?SELECT\b/i,
      /\b(?:SLEEP|BENCHMARK)\s*\(\s*\d+/i,
      /\bWAITFOR\s+DELAY\b/i,
      /(?:'|%27)\s*(?:OR|AND)\s+['"]?\d+['"]?\s*=\s*['"]?\d+/i,
      /<script[\s>]|%3Cscript/i,
      /\bon(?:error|load|mouseover|focus)\s*=/i,
      /\bjavascript:/i,
    ],
  },
  {
    id: 'SCANNER_RECON_PROBE',
    category: '자동화 취약점 스캐너 / 정찰',
    severity: 'MEDIUM',
    description: 'WordPress, PHP, 관리자 페이지, 백도어 등 자동화 봇 스캐닝 흔적',
    patterns: [
      /wp-login\.php|wp-admin|wp-content|xmlrpc\.php/i,
      /phpmyadmin|phpinfo|eval-stdin\.php|phpunit/i,
      /\/(?:cgi-bin|boaform|HNAP1|solr|actuator|manager\/html|hudson|jenkins)\b/i,
      /\b(?:thinkphp|invokefunction|call_user_func_array|pearcmd)\b/i,
      /(?:^|[\s"'\/])[a-zA-Z0-9_-]+\.php(?:$|[\s"'?&#])/i,
      /\b(?:nuclei|sqlmap|nikto|gobuster|dirbuster|ffuf|zgrab|censys|shodan)\b/i,
    ],
  },
  {
    id: 'RUNTIME_CRASH_ERROR',
    category: '애플리케이션 런타임 / 프록시 오류',
    severity: 'LOW',
    description: '공격 또는 장애로 인해 발생한 Node.js/Next.js 런타임 및 백엔드 연결 예외',
    patterns: [
      /\b(?:SyntaxError|TypeError|ReferenceError|RangeError|URIError):/,
      /\b(?:UnhandledRejection|uncaughtException|ERR_HTTP_HEADERS_SENT)\b/,
      /\b(?:ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPIPE|ENOMEM)\b/,
      /heap out of memory|JavaScript heap/i,
      /Application error: a server-side exception/i,
      /\bdigest:\s*['"]?\d+['"]?/i,
      /\bError:\s+/,
    ],
  },
];

// ============================================================================
// 3. 로그 파일 탐색
// ============================================================================
function getDefaultPm2LogDirs() {
  const dirs = [];
  if (process.env.PM2_HOME) {
    dirs.push(path.join(process.env.PM2_HOME, 'logs'));
  }
  dirs.push(path.join(os.homedir(), '.pm2', 'logs'));
  // Linux 루트/일반 서비스 경로 후보
  if (process.platform !== 'win32') {
    dirs.push('/root/.pm2/logs');
    dirs.push('/var/log/pm2');
  }
  return [...new Set(dirs)];
}

function isLogFileName(fileName) {
  return /\.(log|txt)(\.\d+)?(\.gz)?$/i.test(fileName) || /\.log[-_]\d{4}.*(\.gz)?$/i.test(fileName);
}

function discoverLogFiles(opts) {
  const files = [];

  if (opts.inputs.length > 0) {
    for (const inputPath of opts.inputs) {
      const resolved = path.resolve(inputPath);
      if (!fs.existsSync(resolved)) {
        console.warn(`[경고] 경로를 찾을 수 없습니다: ${resolved}`);
        continue;
      }
      const stat = fs.statSync(resolved);
      if (stat.isFile()) {
        files.push(resolved);
      } else if (stat.isDirectory()) {
        walkDir(resolved, (filePath) => {
          const base = path.basename(filePath);
          if (!isLogFileName(base)) return;
          if (opts.errorOnly && !/error|err/i.test(base)) return;
          files.push(filePath);
        });
      }
    }
  } else {
    const candidateDirs = getDefaultPm2LogDirs();
    const appPattern = new RegExp(`^${escapeRegExp(opts.app)}-(?:error|out)(?:[-_.]|$)`, 'i');
    const errorPattern = new RegExp(`^${escapeRegExp(opts.app)}-error(?:[-_.]|$)`, 'i');

    for (const dir of candidateDirs) {
      if (!fs.existsSync(dir)) continue;
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const match = opts.errorOnly ? errorPattern.test(entry.name) : appPattern.test(entry.name);
        if (match && isLogFileName(entry.name)) {
          files.push(path.join(dir, entry.name));
        }
      }
      if (files.length > 0) break;
    }
  }

  return [...new Set(files)].sort();
}

function walkDir(dir, onFile) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkDir(full, onFile);
    } else if (entry.isFile()) {
      onFile(full);
    }
  }
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ============================================================================
// 4. 로그 라인 파싱 & 멀티라인 이벤트 병합
// ============================================================================
// PM2 (time: true) 및 일반 Node.js/Next.js 로그 타임스탬프 접두사
const TIMESTAMP_PREFIX_RE =
  /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s*:?\s*(.*)$/;

function parseTimestampPrefix(line) {
  const m = TIMESTAMP_PREFIX_RE.exec(line);
  if (!m) return null;
  const parsed = new Date(m[1]);
  if (Number.isNaN(parsed.getTime())) return null;
  return {
    rawTimestamp: m[1],
    date: parsed,
    rest: m[2],
  };
}

function isContinuationLine(line, currentBlock) {
  if (!currentBlock) return false;
  // 스택 트레이스 / 에러 원인 / JSON 들여쓰기 / 빈 줄
  if (/^\s+at\s+/.test(line)) return true;
  if (/^\s+(?:caused by|digest:|statusCode:|errno:|code:|syscall:|address:|port:)/i.test(line)) return true;
  if (/^\s*[\{\}\[\]]/.test(line) || /^\s+"[^"]+":/.test(line)) return true;
  if (/^(?:Cause|Caused by|Stack|Request|Headers|Body|Digest):/i.test(line)) return true;
  if (line.trim() === '') return true;
  return false;
}

// ============================================================================
// 5. 이벤트 분석 및 메타데이터 추출
// ============================================================================
const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|1?\d\d?)\b/g;
const URL_PATH_RE = /(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/[^\s"'`<>]*)|(?:url|path|pathname|uri)["']?\s*[:=]\s*["']?(\/[^\s"'`<>]*)/gi;
const STATUS_CODE_RE = /\b(?:status(?:Code)?\s*[:=]\s*|HTTP\/\d(?:\.\d)?["']?\s+)([45]\d{2})\b/i;

function normalizeIp(ip) {
  if (!ip) return null;
  return ip.replace(/^::ffff:/i, '');
}

function isInternalOrNoiseIp(ip) {
  if (!ip) return true;
  if (ip === '127.0.0.1' || ip === '0.0.0.0' || ip === '255.255.255.255') return true;
  // Node.js 버전이나 모듈 버전 문자열 오탐 방지 (예: 16.4.6 은 3자리라 IPv4 아님)
  return false;
}

function extractMetadata(text) {
  // IP 추출
  const ips = [];
  const ipMatches = text.match(IPV4_RE) || [];
  for (const rawIp of ipMatches) {
    const ip = normalizeIp(rawIp);
    if (!isInternalOrNoiseIp(ip) && !ips.includes(ip)) {
      ips.push(ip);
    }
  }

  // URL 경로 추출
  const paths = [];
  let m;
  URL_PATH_RE.lastIndex = 0;
  while ((m = URL_PATH_RE.exec(text)) !== null) {
    const p = m[1] || m[2];
    if (p && !paths.includes(p)) {
      paths.push(p.slice(0, 200));
    }
  }

  // HTTP 상태 코드 추출
  const statusMatch = STATUS_CODE_RE.exec(text);
  const statusCode = statusMatch ? statusMatch[1] : null;

  return { ips, paths, statusCode };
}

function analyzeBlock(block) {
  const fullText = block.lines.join('\n');
  const matchedRules = [];
  let highestSeverity = 'INFO';

  for (const rule of SECURITY_RULES) {
    const matchedPatterns = [];
    for (const pat of rule.patterns) {
      const m = pat.exec(fullText);
      if (m) {
        matchedPatterns.push(m[0].slice(0, 100));
      }
    }
    if (matchedPatterns.length > 0) {
      matchedRules.push({
        id: rule.id,
        category: rule.category,
        severity: rule.severity,
        matchedSnippets: matchedPatterns,
      });
      if (SEVERITY_RANK[rule.severity] > SEVERITY_RANK[highestSeverity]) {
        highestSeverity = rule.severity;
      }
    }
  }

  // 보안 규칙에 걸리지 않았더라도 error 로그 파일이거나 error 키워드가 있는 경우
  const isErrorFile = /error|err/i.test(path.basename(block.sourceFile));
  const hasGenericError = /\b(?:error|exception|failed|fatal|panic|ENOENT|EACCES)\b/i.test(fullText);

  if (matchedRules.length === 0 && !isErrorFile && !hasGenericError) {
    return null;
  }

  const isSuspicious = matchedRules.some((r) => r.id !== 'RUNTIME_CRASH_ERROR');
  if (matchedRules.length === 0 && (isErrorFile || hasGenericError)) {
    highestSeverity = 'LOW';
  }

  const meta = extractMetadata(fullText);
  const firstLine = (block.firstMessageLine || block.lines[0] || '').trim();
  const summary = firstLine.slice(0, 220);

  return {
    timestamp: block.date ? block.date.toISOString() : null,
    rawTimestamp: block.rawTimestamp || '',
    sourceFile: block.sourceFile,
    startLine: block.startLine,
    lineCount: block.lines.length,
    severity: highestSeverity,
    isSuspicious,
    categories: matchedRules.map((r) => r.category),
    ruleIds: matchedRules.map((r) => r.id),
    matchedSnippets: matchedRules.flatMap((r) => r.matchedSnippets).slice(0, 10),
    ips: meta.ips,
    paths: meta.paths,
    statusCode: meta.statusCode,
    summary,
    rawText: fullText,
  };
}

// ============================================================================
// 6. 스트리밍 파일 처리
// ============================================================================
async function processLogFile(filePath, opts, onEvent) {
  const isGz = filePath.endsWith('.gz');
  const fileStream = fs.createReadStream(filePath);
  const inputStream = isGz ? fileStream.pipe(zlib.createGunzip()) : fileStream;

  const rl = readline.createInterface({
    input: inputStream,
    crlfDelay: Infinity,
  });

  let lineNumber = 0;
  let currentBlock = null;
  const MAX_BLOCK_LINES = 80;

  function flushBlock() {
    if (!currentBlock) return;
    if (opts.since && currentBlock.date && currentBlock.date < opts.since) {
      currentBlock = null;
      return;
    }
    if (opts.until && currentBlock.date && currentBlock.date > opts.until) {
      currentBlock = null;
      return;
    }
    const event = analyzeBlock(currentBlock);
    if (event) {
      if (!opts.suspiciousOnly || event.isSuspicious) {
        onEvent(event);
      }
    }
    currentBlock = null;
  }

  for await (const line of rl) {
    lineNumber++;
    const tsInfo = parseTimestampPrefix(line);

    if (tsInfo) {
      // PM2 타임스탬프가 있는 경우: 같은 타임스탬프 내 스택 트레이스 연속인지 확인
      if (
        currentBlock &&
        currentBlock.lines.length < MAX_BLOCK_LINES &&
        isContinuationLine(tsInfo.rest, currentBlock)
      ) {
        currentBlock.lines.push(line);
        continue;
      }

      flushBlock();
      currentBlock = {
        sourceFile: filePath,
        startLine: lineNumber,
        rawTimestamp: tsInfo.rawTimestamp,
        date: tsInfo.date,
        firstMessageLine: tsInfo.rest,
        lines: [line],
      };
    } else if (currentBlock && currentBlock.lines.length < MAX_BLOCK_LINES && isContinuationLine(line, currentBlock)) {
      currentBlock.lines.push(line);
    } else {
      flushBlock();
      if (line.trim() !== '') {
        currentBlock = {
          sourceFile: filePath,
          startLine: lineNumber,
          rawTimestamp: '',
          date: null,
          firstMessageLine: line,
          lines: [line],
        };
      }
    }
  }

  flushBlock();
}

// ============================================================================
// 7. 리포트 및 산출물 생성
// ============================================================================
function csvEscape(value) {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function incrementMap(map, key, amount = 1) {
  if (!key) return;
  map.set(key, (map.get(key) || 0) + amount);
}

function topN(map, n = 15) {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

function generateMarkdownReport(stats, samples, opts, files) {
  const lines = [];
  lines.push('# LEMail Platform 오류 로그 및 보안 분석 리포트');
  lines.push('');
  lines.push(`- **생성 일시**: ${new Date().toISOString()}`);
  lines.push(`- **대상 앱**: \`${opts.app}\``);
  lines.push(`- **분석 파일 수**: ${files.length}개`);
  if (opts.since) lines.push(`- **시작 필터**: ${opts.since.toISOString()}`);
  if (opts.until) lines.push(`- **종료 필터**: ${opts.until.toISOString()}`);
  lines.push('');

  lines.push('## 1. 요약 통계');
  lines.push('');
  lines.push('| 항목 | 건수 |');
  lines.push('| --- | ---: |');
  lines.push(`| 전체 추출 이벤트 (오류 + 보안 의심) | ${stats.totalEvents} |`);
  lines.push(`| **해킹/공격 의심 이벤트** | **${stats.suspiciousEvents}** |`);
  lines.push(`| CRITICAL 심각도 | ${stats.bySeverity.CRITICAL || 0} |`);
  lines.push(`| HIGH 심각도 | ${stats.bySeverity.HIGH || 0} |`);
  lines.push(`| MEDIUM 심각도 | ${stats.bySeverity.MEDIUM || 0} |`);
  lines.push(`| LOW 심각도 | ${stats.bySeverity.LOW || 0} |`);
  lines.push('');

  lines.push('## 2. 탐지 카테고리별 분포');
  lines.push('');
  const catTop = topN(stats.byCategory, 20);
  if (catTop.length === 0) {
    lines.push('- 탐지된 보안 카테고리 이벤트가 없습니다.');
  } else {
    lines.push('| 탐지 카테고리 | 건수 |');
    lines.push('| --- | ---: |');
    for (const [cat, cnt] of catTop) {
      lines.push(`| ${cat} | ${cnt} |`);
    }
  }
  lines.push('');

  lines.push('## 3. 의심 IP Top 15');
  lines.push('');
  const ipTop = topN(stats.byIp, 15);
  if (ipTop.length === 0) {
    lines.push('- 로그 원문에서 추출된 외부 IPv4 주소가 없습니다. (Nginx 등 리버스 프록시 Access/Error 로그를 `--input`으로 함께 지정하면 IP 추적이 정확해집니다.)');
  } else {
    lines.push('| IP 주소 | 탐지 횟수 |');
    lines.push('| --- | ---: |');
    for (const [ip, cnt] of ipTop) {
      lines.push(`| \`${ip}\` | ${cnt} |`);
    }
  }
  lines.push('');

  lines.push('## 4. 공격/오류 발생 경로 Top 15');
  lines.push('');
  const pathTop = topN(stats.byPath, 15);
  if (pathTop.length === 0) {
    lines.push('- 추출된 URL 경로가 없습니다.');
  } else {
    lines.push('| 요청 경로 | 횟수 |');
    lines.push('| --- | ---: |');
    for (const [p, cnt] of pathTop) {
      lines.push(`| \`${p.replace(/\|/g, '\\|')}\` | ${cnt} |`);
    }
  }
  lines.push('');

  lines.push('## 5. 시간대별(시간 단위) 발생 추이 Top 20');
  lines.push('');
  const hourTop = [...stats.byHour.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-24);
  if (hourTop.length === 0) {
    lines.push('- 타임스탬프가 포함된 이벤트가 없습니다.');
  } else {
    lines.push('| 시간대 (UTC 기준) | 전체 건수 | 보안 의심 건수 |');
    lines.push('| --- | ---: | ---: |');
    for (const [hour, counts] of hourTop) {
      lines.push(`| \`${hour}\` | ${counts.total} | ${counts.suspicious} |`);
    }
  }
  lines.push('');

  lines.push('## 6. 주요 고위험(CRITICAL/HIGH) 탐지 샘플');
  lines.push('');
  if (samples.length === 0) {
    lines.push('- 고위험 탐지 샘플이 없습니다.');
  } else {
    samples.forEach((ev, idx) => {
      lines.push(`### 샘플 #${idx + 1} [${ev.severity}] ${ev.categories.join(', ') || '일반 오류'}`);
      lines.push(`- **일시**: ${ev.timestamp || ev.rawTimestamp || 'N/A'}`);
      lines.push(`- **파일**: \`${ev.sourceFile}:${ev.startLine}\``);
      if (ev.ips.length > 0) lines.push(`- **IP**: ${ev.ips.map((x) => `\`${x}\``).join(', ')}`);
      if (ev.paths.length > 0) lines.push(`- **경로**: ${ev.paths.map((x) => `\`${x}\``).join(', ')}`);
      if (ev.matchedSnippets.length > 0) {
        lines.push(`- **탐지 패턴**: ${ev.matchedSnippets.map((x) => `\`${x.replace(/`/g, "'")}\``).join(', ')}`);
      }
      lines.push('');
      lines.push('```text');
      lines.push(ev.rawText.slice(0, 1500));
      lines.push('```');
      lines.push('');
    });
  }

  lines.push('## 7. 점검 및 대응 권고사항');
  lines.push('');
  lines.push('1. **Next.js / React 버전 보안 패치 확인**: `apps/platform`에서 `RSC_SERVER_ACTION_EXPLOIT` 또는 `MIDDLEWARE_AUTH_BYPASS` 패턴이 다수 탐지된 경우, Next.js 및 React 최신 보안 패치 여부를 점검하세요.');
  lines.push('2. **RCE / 악성 프로세스 점검**: `RCE_COMMAND_INJECTION`이 탐지된 경우, 서버에서 `ps aux`, `crontab -l`, `/tmp`, `ss -tulpn` 등을 통해 비인가 프로세스/크론잡/외부 아웃바운드 연결 여부를 즉시 확인하세요.');
  lines.push('3. **리버스 프록시(Nginx/WAF) 연계 분석**: PM2 로그에는 클라이언트 IP가 남지 않는 경우가 많으므로, Nginx access/error 로그를 `--input /var/log/nginx` 형태로 함께 지정해 재분석하고 공격 IP를 방화벽/WAF에서 차단하세요.');
  lines.push('4. **방화벽 및 포트 노출 점검**: `lemail-platform`(기본 9400)은 리버스 프록시 뒤에서만 접근되도록 바인딩하고, 외부에서 직접 9400 포트로 접근할 수 없도록 제한하세요.');
  lines.push('');

  lines.push('## 8. 분석 대상 파일 목록');
  lines.push('');
  for (const f of files) {
    lines.push(`- \`${f}\``);
  }

  return lines.join('\n');
}

// ============================================================================
// 8. 메인 실행 흐름
// ============================================================================
async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[오류] ${err.message}`);
    console.error('도움말을 보려면 --help 옵션을 사용하세요.');
    process.exit(1);
  }

  const files = discoverLogFiles(opts);
  if (files.length === 0) {
    console.error('[오류] 분석할 로그 파일을 찾지 못했습니다.');
    console.error(`- 탐색한 앱 이름: ${opts.app}`);
    console.error('- --input <로그_파일_또는_폴더> 옵션을 지정해 실행해 주세요.');
    process.exit(1);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = path.resolve(opts.outDir || path.join(process.cwd(), `platform-log-analysis-${stamp}`));
  fs.mkdirSync(outDir, { recursive: true });

  const jsonlPath = path.join(outDir, 'extracted-errors.jsonl');
  const suspiciousLogPath = path.join(outDir, 'security-suspicious.log');
  const csvPath = path.join(outDir, 'summary.csv');
  const reportPath = path.join(outDir, 'report.md');

  const jsonlStream = fs.createWriteStream(jsonlPath, { encoding: 'utf8' });
  const suspiciousStream = fs.createWriteStream(suspiciousLogPath, { encoding: 'utf8' });
  const csvStream = fs.createWriteStream(csvPath, { encoding: 'utf8' });

  // UTF-8 BOM 추가 (Windows Excel 호환)
  csvStream.write('\uFEFFTimestamp,Severity,Suspicious,Categories,IPs,Paths,StatusCode,SourceFile,StartLine,Summary\n');

  const stats = {
    totalEvents: 0,
    suspiciousEvents: 0,
    bySeverity: { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, INFO: 0 },
    byCategory: new Map(),
    byIp: new Map(),
    byPath: new Map(),
    byHour: new Map(),
  };

  const highRiskSamples = [];

  console.log('======================================================================');
  console.log(`🔍 [LEMail Platform 로그 분석 시작] 대상 파일: ${files.length}개`);
  console.log(`📁 출력 디렉토리: ${outDir}`);
  console.log('======================================================================');

  for (const file of files) {
    console.log(`  -> 처리 중: ${file}`);
    await processLogFile(file, opts, (ev) => {
      stats.totalEvents++;
      if (ev.isSuspicious) stats.suspiciousEvents++;
      stats.bySeverity[ev.severity] = (stats.bySeverity[ev.severity] || 0) + 1;

      for (const cat of ev.categories) {
        incrementMap(stats.byCategory, cat);
      }
      for (const ip of ev.ips) {
        incrementMap(stats.byIp, ip);
      }
      for (const p of ev.paths) {
        incrementMap(stats.byPath, p);
      }
      if (ev.timestamp) {
        const hourKey = ev.timestamp.slice(0, 13) + ':00Z';
        const cur = stats.byHour.get(hourKey) || { total: 0, suspicious: 0 };
        cur.total++;
        if (ev.isSuspicious) cur.suspicious++;
        stats.byHour.set(hourKey, cur);
      }

      if (
        (ev.severity === 'CRITICAL' || ev.severity === 'HIGH') &&
        highRiskSamples.length < opts.maxSamples
      ) {
        highRiskSamples.push(ev);
      }

      jsonlStream.write(JSON.stringify(ev) + '\n');

      if (ev.isSuspicious) {
        suspiciousStream.write(
          `=== [${ev.severity}] ${ev.categories.join(' | ')} @ ${ev.timestamp || ev.rawTimestamp || 'N/A'} (${ev.sourceFile}:${ev.startLine}) ===\n`
        );
        suspiciousStream.write(ev.rawText + '\n\n');
      }

      csvStream.write(
        [
          csvEscape(ev.timestamp || ev.rawTimestamp),
          csvEscape(ev.severity),
          csvEscape(ev.isSuspicious ? 'Y' : 'N'),
          csvEscape(ev.categories.join('; ')),
          csvEscape(ev.ips.join('; ')),
          csvEscape(ev.paths.join('; ')),
          csvEscape(ev.statusCode || ''),
          csvEscape(path.basename(ev.sourceFile)),
          csvEscape(ev.startLine),
          csvEscape(ev.summary),
        ].join(',') + '\n'
      );
    });
  }

  await Promise.all([
    new Promise((resolve) => jsonlStream.end(resolve)),
    new Promise((resolve) => suspiciousStream.end(resolve)),
    new Promise((resolve) => csvStream.end(resolve)),
  ]);

  const reportMd = generateMarkdownReport(stats, highRiskSamples, opts, files);
  fs.writeFileSync(reportPath, reportMd, 'utf8');

  console.log('');
  console.log('======================================================================');
  console.log('✅ 분석 완료!');
  console.log(`  - 전체 추출 이벤트 : ${stats.totalEvents}건`);
  console.log(`  - 보안 의심 이벤트 : ${stats.suspiciousEvents}건 (CRITICAL: ${stats.bySeverity.CRITICAL}, HIGH: ${stats.bySeverity.HIGH}, MEDIUM: ${stats.bySeverity.MEDIUM})`);
  console.log(`  - 리포트           : ${reportPath}`);
  console.log(`  - 의심 로그 원문   : ${suspiciousLogPath}`);
  console.log(`  - JSONL 데이터     : ${jsonlPath}`);
  console.log(`  - CSV 요약         : ${csvPath}`);
  console.log('======================================================================');
}

main().catch((err) => {
  console.error('[치명적 오류]', err);
  process.exit(1);
});
