#!/usr/bin/env node
'use strict';

/**
 * LEMail 웹메일 데모 데이터 시드 CLI
 *
 * 지정한 이메일 사용자의 받은편지함(INBOX)과 개인편지함 하위 '업무' 폴더에
 * 약 40건(기본: 받은편지함 25건 + 개인편지함/업무 15건)의 데모 메일과 EML 파일을 적재합니다.
 *
 * 사용법:
 *   yarn mail:seed --email user@example.com
 *   node scripts/seed-mail.js user@example.com
 *   yarn mail:seed:reset --email user@example.com   # 기존 데모 메일 삭제 후 재적재
 *   yarn mail:seed:clean --email user@example.com   # 기존 데모 메일만 삭제
 *   node scripts/seed-mail.js --email user@example.com --dry-run
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const DEMO_MESSAGE_ID_PATTERN = '<demo-mail-%@lemail.demo>';

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

function parseArgs(argv) {
  const opts = {
    email: null,
    count: 40,
    reset: false,
    clean: false,
    dryRun: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--reset') opts.reset = true;
    else if (arg === '--clean') opts.clean = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--email' || arg === '-e') opts.email = argv[++i];
    else if (arg.startsWith('--email=')) opts.email = arg.slice('--email='.length);
    else if (arg === '--count' || arg === '-c') opts.count = Number(argv[++i]) || 40;
    else if (arg.startsWith('--count=')) opts.count = Number(arg.slice('--count='.length)) || 40;
    else if (!arg.startsWith('-') && !opts.email && arg.includes('@')) {
      opts.email = arg;
    }
  }
  return opts;
}

function printHelp() {
  console.log(`
LEMail 웹메일 데모 데이터 시드 CLI

사용법:
  node scripts/seed-mail.js [옵션] [이메일주소]
  yarn mail:seed --email <이메일주소>

옵션:
  -e, --email <주소>   데모 메일을 생성할 대상 사용자 이메일 주소 (미지정 시 대화형 입력)
  -c, --count <개수>   생성할 총 메일 수 (기본값: 40, 받은편지함 ~62.5% / 업무 ~37.5%)
      --reset          해당 사용자의 기존 데모 메일을 삭제한 후 다시 적재
      --clean          해당 사용자의 기존 데모 메일만 삭제
      --dry-run        DB 및 파일 변경 없이 시뮬레이션만 실행
  -h, --help           도움말 출력
`);
}

function promptEmail() {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question('데모 메일을 생성할 이메일 주소를 입력하세요: ', (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function uuid() {
  return crypto.randomUUID();
}

function mysqlDateTime(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  );
}

function encodeRfc2047(text) {
  if (!text) return '';
  if (/^[\x20-\x7E]*$/.test(text)) return text;
  return `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
}

function formatMailbox(name, email) {
  if (!name) return email;
  return `${encodeRfc2047(name)} <${email}>`;
}

function wrapBase64(str) {
  const b64 = Buffer.from(str, 'utf8').toString('base64');
  return b64.replace(/.{1,76}/g, '$&\r\n').trimEnd();
}

function buildEml({ messageIdHeader, fromName, fromEmail, toName, toEmail, ccList, subject, textBody, htmlBody, date }) {
  const boundary = `----=_LEMailDemo_${crypto.randomBytes(12).toString('hex')}`;
  const rfcDate = date.toUTCString();
  const lines = [
    `Date: ${rfcDate}`,
    `Message-ID: ${messageIdHeader}`,
    `From: ${formatMailbox(fromName, fromEmail)}`,
    `To: ${formatMailbox(toName, toEmail)}`,
  ];

  if (ccList && ccList.length > 0) {
    lines.push(`Cc: ${ccList.map((c) => formatMailbox(c.name, c.email)).join(', ')}`);
  }

  lines.push(
    `Subject: ${encodeRfc2047(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(textBody),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(htmlBody),
    '',
    `--${boundary}--`,
    ''
  );

  return lines.join('\r\n');
}

async function createConnection() {
  return mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || process.env.DB_USER || 'lemail',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_DATABASE || process.env.DB_NAME || 'lemaildb',
    charset: 'utf8mb4',
    multipleStatements: false,
  });
}

async function resolveStorageBasePath(conn, tenantId) {
  let rawBasePath =
    process.env.STORAGE_BASE_PATH ||
    process.env.MAIL_ARCHIVE_DIR ||
    process.env.ARCHIVE_DIR ||
    './mail-archive';

  try {
    const [rows] = await conn.execute(
      `SELECT \`key\`, \`value\` FROM \`system_settings\`
       WHERE \`tenant_id\` IN (?, ?) AND \`category\` = 'STORAGE' AND \`key\` = 'STORAGE_BASE_PATH'
       ORDER BY CASE WHEN \`tenant_id\` = ? THEN 0 ELSE 1 END LIMIT 1`,
      [tenantId, DEFAULT_TENANT_ID, tenantId]
    );
    if (rows.length > 0 && rows[0].value && String(rows[0].value).trim()) {
      rawBasePath = String(rows[0].value).trim();
    }
  } catch {
    // system_settings 조회 실패 시 env 폴백 사용
  }

  if (path.isAbsolute(rawBasePath)) {
    return rawBasePath;
  }

  const apiDir = path.join(ROOT_DIR, 'apps', 'api');
  if (fs.existsSync(apiDir)) {
    return path.resolve(apiDir, rawBasePath);
  }
  return path.resolve(ROOT_DIR, rawBasePath);
}

async function ensureSystemFolders(conn, userId, tenantId) {
  const systemFolders = [
    ['받은편지함', 'INBOX', 1],
    ['보낸편지함', 'SENT', 2],
    ['임시보관함', 'DRAFTS', 3],
    ['스팸메일함', 'SPAM', 4],
    ['휴지통', 'TRASH', 5],
    ['개인편지함', 'CUSTOM', 6],
  ];

  const [existingRows] = await conn.execute(
    'SELECT `id`, `type`, `name` FROM `mail_folder` WHERE `user_id` = ? AND `is_system` = TRUE',
    [userId]
  );

  const byType = new Map();
  for (const row of existingRows) {
    if (!byType.has(row.type)) {
      byType.set(row.type, row.id);
    }
  }

  const uidvalidity = Math.floor(Date.now() / 1000);
  for (const [name, ftype, sortOrder] of systemFolders) {
    if (byType.has(ftype)) continue;
    const fid = uuid();
    await conn.execute(
      `INSERT INTO \`mail_folder\` (\`id\`, \`tenant_id\`, \`user_id\`, \`parent_id\`, \`name\`, \`type\`, \`sort_order\`, \`is_system\`, \`uidvalidity\`, \`uidnext\`)
       VALUES (?, ?, ?, NULL, ?, ?, ?, TRUE, ?, 1)`,
      [fid, tenantId, userId, name, ftype, sortOrder, uidvalidity]
    );
    byType.set(ftype, fid);
  }

  return {
    inboxId: byType.get('INBOX'),
    customRootId: byType.get('CUSTOM'),
  };
}

async function ensureWorkSubfolder(conn, userId, tenantId, customRootId) {
  const [rows] = await conn.execute(
    "SELECT `id` FROM `mail_folder` WHERE `user_id` = ? AND `parent_id` = ? AND `name` = '업무' LIMIT 1",
    [userId, customRootId]
  );
  if (rows.length > 0) {
    return rows[0].id;
  }

  const workId = uuid();
  const uidvalidity = Math.floor(Date.now() / 1000);
  await conn.execute(
    `INSERT INTO \`mail_folder\` (\`id\`, \`tenant_id\`, \`user_id\`, \`parent_id\`, \`name\`, \`type\`, \`sort_order\`, \`is_system\`, \`uidvalidity\`, \`uidnext\`)
     VALUES (?, ?, ?, ?, '업무', 'CUSTOM', 1, FALSE, ?, 1)`,
    [workId, tenantId, userId, customRootId, uidvalidity]
  );
  return workId;
}

async function getNextFolderUid(conn, folderId) {
  const [maxRows] = await conn.execute(
    'SELECT COALESCE(MAX(`uid`), 0) AS max_uid FROM `user_mail` WHERE `folder_id` = ?',
    [folderId]
  );
  const [folderRows] = await conn.execute(
    'SELECT `uidnext` FROM `mail_folder` WHERE `id` = ?',
    [folderId]
  );
  const maxUid = Number(maxRows[0]?.max_uid || 0);
  const uidnext = Number(folderRows[0]?.uidnext || 1);
  return Math.max(maxUid + 1, uidnext);
}

// 받은편지함 데모 메일 25건 템플릿
const INBOX_TEMPLATES = [
  {
    senderName: '김민수 팀장',
    senderEmail: 'minsu.kim@partner-tech.co.kr',
    subject: '[긴급] 12월 2주차 주간 업무보고 및 프로젝트 마일스톤 확인 요청',
    body: '안녕하세요.\n\n이번 주 금요일 오후 3시 경영진 주간 보고에 앞서 각 파트별 진행 현황과 다음 주 마일스톤을 오늘 오후 4시까지 공유 부탁드립니다.\n특히 신규 메일 시스템 전환 일정과 보안 점검 체크리스트 회신 바랍니다.\n\n감사합니다.',
    unread: true,
    starred: true,
    important: true,
    hoursAgo: 1,
  },
  {
    senderName: '이서연 대리',
    senderEmail: 'seoyeon.lee@lineedge.co.kr',
    subject: '2026년 4분기 사내 보안 교육 이수 안내 (마감: 이번 주 금요일)',
    body: '안녕하세요, 정보보안팀 이서연입니다.\n\n전 임직원 대상 2026년 4분기 정보보안 및 개인정보보호 온라인 교육 이수 마감일이 이번 주 금요일까지입니다.\n사내 포털 > 교육센터에서 30분 분량 강의를 수강하신 후 간단 퀴즈를 완료해 주세요.\n\n감사합니다.',
    unread: true,
    starred: false,
    important: true,
    hoursAgo: 3,
  },
  {
    senderName: '박준영 부장',
    senderEmail: 'junyoung.park@cloudbiz.kr',
    subject: 'Re: 클라우드 스토리지 비용 최적화 및 S3 아카이빙 검토 미팅',
    body: '말씀하신 콜드 데이터 S3 티어링 전환 시 월간 스토리지 비용이 약 38% 절감되는 것으로 시뮬레이션되었습니다.\n첨부된 견적 기준표를 검토해 보시고, 내일 오전 10시 30분 화상 미팅에서 세부 일정 확정하겠습니다.\n\n좋은 하루 보내세요.',
    unread: true,
    starred: true,
    important: false,
    hoursAgo: 5,
  },
  {
    senderName: '인사총무팀',
    senderEmail: 'hr@lineedge.co.kr',
    subject: '[공지] 연말정산 사전 안내 및 증빙 서류 제출 일정 공고',
    body: '임직원 여러분 안녕하세요.\n\n2026년 귀속 연말정산 일정 및 간소화 서비스 이용 방법을 안내드립니다.\n- 간소화 자료 조회: 1월 15일(목)부터\n- 서류 제출 기간: 1월 19일(월) ~ 1월 26일(월)\n\n문의사항은 인사총무팀으로 연락 부탁드립니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 8,
  },
  {
    senderName: '최유진 매니저',
    senderEmail: 'yujin.choi@designlab.io',
    subject: '웹메일 모바일 PWA 다크모드 시안 피드백 전달드립니다',
    body: '안녕하세요!\n\n요청하신 모바일 메일 뷰어 다크모드 및 스와이프 액션 시안 v2.3 전달드립니다.\n상단 툴바 명도 대비를 개선했고, 첨부파일 미리보기 카드 여백을 조정했습니다.\n확인 후 코멘트 남겨주시면 반영하겠습니다.',
    unread: true,
    starred: false,
    important: false,
    hoursAgo: 12,
  },
  {
    senderName: 'LEMail 보안알림',
    senderEmail: 'security-noreply@lineedge.co.kr',
    subject: '[보안알림] 새로운 환경에서 웹메일 로그인이 감지되었습니다',
    body: '회원님의 계정으로 새로운 브라우저 세션 로그인이 확인되었습니다.\n- 일시: 오늘 오전 09:12 (KST)\n- 환경: Windows 11 / Chrome 131\n\n본인이 로그인한 것이 맞다면 별도 조치가 필요하지 않습니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 16,
  },
  {
    senderName: '정현우 수석',
    senderEmail: 'hyunwoo.jung@infralab.kr',
    subject: 'SMTP/IMAP TLS 인증서 자동 갱신 테스트 완료 보고',
    body: '안녕하세요.\n\n운영 서버 2대(mail-01, mail-02)에 대해 Let\'s Encrypt 기반 TLS 인증서 자동 갱신 및 무중단 리로드 테스트를 완료했습니다.\nIMAP 993 포트와 SMTP 2525 포트 모두 정상 동작 확인되었습니다.',
    unread: false,
    starred: true,
    important: false,
    hoursAgo: 20,
  },
  {
    senderName: '강다은 사원',
    senderEmail: 'daeun.kang@lineedge.co.kr',
    subject: '금주 목요일 팀 회식 장소 투표 결과 공유드립니다',
    body: '안녕하세요 팀원분들!\n\n금주 목요일 저녁 6시 30분 팀 회식 장소 투표 결과 1위로 선정된 "청담 한우 다이닝(역삼점)"으로 10명 예약 완료했습니다.\n참석 여부 변동 있으시면 오늘 오후까지 알려주세요!',
    unread: true,
    starred: false,
    important: false,
    hoursAgo: 24,
  },
  {
    senderName: '오세훈 대표',
    senderEmail: 'sehoon.oh@apexventures.co.kr',
    subject: '내년도 전략 파트너십 MOU 체결 일정 조율 건',
    body: '안녕하세요.\n\n지난주 논의했던 엔터프라이즈 메일 솔루션 공동 영업 MOU와 관련하여 법무팀 검토가 마무리되었습니다.\n다음 주 화요일 또는 수요일 오후 2시 귀사 방문 미팅 가능하실지 회신 부탁드립니다.',
    unread: false,
    starred: true,
    important: true,
    hoursAgo: 30,
  },
  {
    senderName: '한지민 과장',
    senderEmail: 'jimin.han@lineedge.co.kr',
    subject: '법인카드 11월 사용 내역 영수증 마감 리마인드',
    body: '안녕하세요, 재무회계팀 한지민입니다.\n\n11월 법인카드 사용분 경비 처리 마감이 내일 오후 5시입니다.\n미처리 건이 있으신 분들은 그룹웨어 지출결의서에 영수증을 첨부해 주세요.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 36,
  },
  {
    senderName: '윤태호 엔지니어',
    senderEmail: 'taeho.yoon@devstudio.kr',
    subject: 'API v1.7 부하 테스트 결과 (동시접속 2,000명 기준)',
    body: '안녕하세요.\n\n신규 Rust 기반 메일 API 서버에 대한 k6 부하 테스트 결과 공유드립니다.\n- 평균 응답시간: 14.2ms (p99: 42.8ms)\n- 에러율: 0.00%\n세부 리포트는 사내 위키 성능 페이지에 업로드했습니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 42,
  },
  {
    senderName: '송혜교 차장',
    senderEmail: 'hyekyo.song@mkt-agency.kr',
    subject: '[견적서] 2027 상반기 제품 소개 브로슈어 및 랜딩 리뉴얼',
    body: '안녕하세요.\n\n요청하신 제품 소개서 PDF 제작 및 웹 랜딩페이지 리뉴얼 견적서 송부드립니다.\n초안 시안 2종 포함하여 검토 후 편하신 시간에 유선으로 말씀 나누면 좋겠습니다.',
    unread: true,
    starred: false,
    important: false,
    hoursAgo: 48,
  },
  {
    senderName: '시설관리팀',
    senderEmail: 'facility@lineedge.co.kr',
    subject: '[안내] 이번 주말 사옥 전기안전점검 및 냉난방 일시 중단',
    body: '임직원 여러분께 안내드립니다.\n\n이번 주 토요일 오전 09:00 ~ 13:00 동안 사옥 수변전실 정기 안전점검이 진행됩니다.\n해당 시간대 엘리베이터 1호기 및 공조기 가동이 일시 중단되오니 주말 출근 시 참고 바랍니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 56,
  },
  {
    senderName: '임도현 팀장',
    senderEmail: 'dohyun.lim@lineedge.co.kr',
    subject: '신입사원 온보딩 멘토링 배정 안내',
    body: '안녕하세요.\n\n다음 주 월요일 입사 예정인 플랫폼개발팀 신입사원 2명의 온보딩 멘토링 일정을 공유드립니다.\n첫 주 점심 식사 및 개발 환경 세팅 지원 부탁드립니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 64,
  },
  {
    senderName: '백승호 실장',
    senderEmail: 'seungho.baek@secuwatch.co.kr',
    subject: 'SPF/DKIM/DMARC 인증 정책 강화 권고 리포트',
    body: '귀사 도메인의 최근 30일간 발송 메일 인증 통계입니다.\nDKIM 통과율 99.8%, DMARC 정책 p=quarantine 적용 이후 스푸핑 시도가 94% 감소했습니다.\n다음 분기 p=reject 전환을 권장드립니다.',
    unread: false,
    starred: true,
    important: false,
    hoursAgo: 72,
  },
  {
    senderName: '노은지 사원',
    senderEmail: 'eunji.noh@lineedge.co.kr',
    subject: '대회의실 A 프로젝터 램프 교체 및 예약 확인',
    body: '안녕하세요.\n\n지난주 화질 저하가 있었던 5층 대회의실 A 프로젝터 램프 교체를 완료했습니다.\n내일 오후 2시 고객사 시연 미팅은 정상적으로 진행 가능합니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 80,
  },
  {
    senderName: '조성진 연구원',
    senderEmail: 'sungjin.cho@ailab.kr',
    subject: 'AI 메일 요약 및 답장 초안 품질 개선 모델 평가 결과',
    body: '한국어 비즈니스 메일 요약 정확도 벤치마크에서 신규 프롬프트 템플릿이 기존 대비 18% 향상된 점수를 기록했습니다.\n다음 스프린트에 바로 반영 가능하도록 PR 올려두었습니다.',
    unread: true,
    starred: false,
    important: false,
    hoursAgo: 90,
  },
  {
    senderName: '배수지 매니저',
    senderEmail: 'suji.bae@globalhr.com',
    subject: '2026 연말 건강검진 미수검자 예약 마감 안내',
    body: '안녕하세요.\n\n아직 올해 종합건강검진을 예약하지 않으신 임직원분들께서는 12월 20일까지 제휴 병원 예약을 완료해 주시기 바랍니다.\n연말에는 예약이 조기 마감될 수 있습니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 100,
  },
  {
    senderName: '서강준 과장',
    senderEmail: 'kangjoon.seo@logistics.kr',
    subject: 'Re: 서버 랙 증설 장비 납품 일정 확정 안내',
    body: '주문하신 스토리지 노드 4대 및 10GbE 스위치 장비가 다음 주 월요일 오전 10시 IDC 입고 확정되었습니다.\n현장 담당자 연락처 함께 전달드립니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 112,
  },
  {
    senderName: '문채원 대리',
    senderEmail: 'chaewon.moon@lineedge.co.kr',
    subject: '사내 동호회(러닝크루) 12월 정기 모임 신청 안내',
    body: '안녕하세요 러닝크루 회원님들!\n\n12월 18일(목) 퇴근 후 한강 반포지구 5km 야간 러닝 및 따뜻한 어묵 타임 진행합니다.\n참여 원하시는 분은 댓글이나 메일로 회신 주세요!',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 124,
  },
  {
    senderName: '권혁수 변호사',
    senderEmail: 'hyuksoo.kwon@lawfirm-k.co.kr',
    subject: 'SaaS 이용약관 및 개인정보 처리방침 개정안 법률 검토 의견',
    body: '요청하신 엔터프라이즈 고객사용 DPA(데이터 처리 협약) 및 이용약관 개정 초안 검토 완료했습니다.\n제14조 손해배상 한도 조항에 대한 수정 의견을 코멘트로 달아두었습니다.',
    unread: false,
    starred: true,
    important: true,
    hoursAgo: 140,
  },
  {
    senderName: '장원영 주임',
    senderEmail: 'wonyoung.jang@lineedge.co.kr',
    subject: '신규 명함 디자인 시안 및 직함 표기 확인 요청',
    body: '안녕하세요.\n\n연말 조직개편 반영된 신규 명함 인쇄 전 최종 시안 확인 부탁드립니다.\n영문 성함과 내선번호 오탈자 없는지 확인 후 오늘 중 회신 주세요.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 160,
  },
  {
    senderName: 'CloudWatch Monitor',
    senderEmail: 'alerts@monitoring.lineedge.co.kr',
    subject: '[정상복구] DB Replica 지연 임계치 복구 알림',
    body: '모니터링 알림: db-read-01 복제 지연이 150ms 미만으로 정상 복구되었습니다.\n- 발생 시각: 2일 전 03:14\n- 복구 시각: 2일 전 03:17',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 180,
  },
  {
    senderName: '유재석 본부장',
    senderEmail: 'jaeseok.yu@lineedge.co.kr',
    subject: '2027년 1분기 OKR 워크숍 사전 과제 안내',
    body: '각 팀장 및 파트 리드분들께,\n\n다음 주 수요일 오후에 진행되는 2027 Q1 OKR 수립 워크숍 전까지 팀별 핵심 목표(Objective) 3가지 초안을 작성해 주세요.\n작성 양식은 공유 드라이브에 있습니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 210,
  },
  {
    senderName: '고객지원센터',
    senderEmail: 'support@lineedge.co.kr',
    subject: '11월 VIP 고객사 VOC 요약 및 기능 개선 요청 리스트',
    body: '안녕하세요.\n\n11월 한 달간 접수된 주요 고객사 VOC 중 웹메일 검색 필터 고도화 및 대용량 첨부 만료일 연장 요청이 가장 많았습니다.\n제품 로드맵 회의 시 참고 부탁드립니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 240,
  },
];

// 개인편지함 > 업무 폴더 데모 메일 15건 템플릿
const WORK_TEMPLATES = [
  {
    senderName: '김민수 팀장',
    senderEmail: 'minsu.kim@partner-tech.co.kr',
    subject: '[업무/기획] 차세대 그룹웨어 연동 API 스펙 v2.1 확정본',
    body: '안녕하세요.\n\n오늘 아키텍처 리뷰 회의에서 확정된 그룹웨어-웹메일 SSO 및 조직도 동기화 API v2.1 스펙 문서 전달드립니다.\n웹훅 서명 검증 헤더(X-LEMail-Signature) 규격이 추가되었으니 개발 시 반영 부탁드립니다.',
    unread: true,
    starred: true,
    important: true,
    hoursAgo: 2,
  },
  {
    senderName: '정현우 수석',
    senderEmail: 'hyunwoo.jung@infralab.kr',
    subject: '[업무/인프라] 운영 DB 백업 리허설 및 복구 시간(RTO) 측정 결과',
    body: '금주 새벽에 진행한 MariaDB 증분 백업 복구 리허설에서 전체 120GB 복구에 18분 소요되어 목표 RTO(30분)를 충족했습니다.\n체크리스트 결과표 공유드립니다.',
    unread: true,
    starred: false,
    important: false,
    hoursAgo: 7,
  },
  {
    senderName: '최유진 매니저',
    senderEmail: 'yujin.choi@designlab.io',
    subject: '[업무/UI] 메일함 드래그앤드롭 및 단축키 가이드 정리',
    body: '웹메일 생산성 향상을 위한 키보드 단축키(c: 쓰기, r: 답장, e: 보관, /: 검색) 및 폴더 드래그앤드롭 인터랙션 가이드 정리본입니다.\n도움말 페이지 반영 전 검토 부탁드립니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 15,
  },
  {
    senderName: '박준영 부장',
    senderEmail: 'junyoung.park@cloudbiz.kr',
    subject: '[업무/계약] 2027년 클라우드 인프라 연간 약정 갱신 조건표',
    body: '내년도 클라우드 컴퓨팅 및 오브젝트 스토리지 1년 약정 할인율(24% 적용) 최종 조건표입니다.\n품의서 상신 시 첨부 자료로 활용하시기 바랍니다.',
    unread: true,
    starred: true,
    important: true,
    hoursAgo: 22,
  },
  {
    senderName: '조성진 연구원',
    senderEmail: 'sungjin.cho@ailab.kr',
    subject: '[업무/개발] 스팸 필터 베이지안 학습 파이프라인 튜닝 노트',
    body: '한국어 스팸 메일 오탐(False Positive) 비율을 0.3% 이하로 낮추기 위해 토큰 가중치와 화이트리스트 도메인 예외 규칙을 보완했습니다.\n테스트셋 검증 로그 첨부합니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 34,
  },
  {
    senderName: '한지민 과장',
    senderEmail: 'jimin.han@lineedge.co.kr',
    subject: '[업무/예산] 2027 Q1 부서 운영비 및 SW 라이선스 예산안',
    body: '내년 1분기 부서별 소프트웨어 구독 라이선스 및 외주 용역비 예산 초안입니다.\n추가 증액이 필요한 항목이 있으면 이번 주 내로 회신 부탁드립니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 46,
  },
  {
    senderName: '윤태호 엔지니어',
    senderEmail: 'taeho.yoon@devstudio.kr',
    subject: '[업무/QA] v1.7.4 릴리즈 후보 빌드 통합 테스트 체크리스트',
    body: '릴리즈 후보 빌드에 대한 E2E 테스트 48개 시나리오 전체 통과(Pass) 확인했습니다.\n남은 마이너 이슈 2건은 다음 마일스톤으로 이관 처리했습니다.',
    unread: false,
    starred: true,
    important: false,
    hoursAgo: 58,
  },
  {
    senderName: '이서연 대리',
    senderEmail: 'seoyeon.lee@lineedge.co.kr',
    subject: '[업무/보안] ISMS-P 사후심사 대비 메일서버 증적 자료 목록',
    body: '다음 달 예정된 ISMS-P 사후심사 대비하여 메일 암호화 저장, 접근통제 로그, 관리자 권한 변경 이력 증적 취합 요청드립니다.\n담당 파트별 마감일은 다음 주 수요일입니다.',
    unread: false,
    starred: false,
    important: true,
    hoursAgo: 74,
  },
  {
    senderName: '임도현 팀장',
    senderEmail: 'dohyun.lim@lineedge.co.kr',
    subject: '[업무/회의록] 12월 월간 제품 로드맵 회의록 및 액션아이템',
    body: '어제 진행된 월간 제품 로드맵 회의록 공유드립니다.\n1. 대시보드 통합 알림 센터 고도화\n2. 모바일 푸시 알림 미리보기 옵션 추가\n3. 전자결재-메일 첨부 연동\n각 담당자별 일정 확인 부탁드립니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 92,
  },
  {
    senderName: '백승호 실장',
    senderEmail: 'seungho.baek@secuwatch.co.kr',
    subject: '[업무/모의훈련] 하반기 악성메일 모의훈련 결과 보고서',
    body: '전사 임직원 대상으로 진행한 하반기 스피어피싱 모의훈련 결과입니다.\n열람률은 상반기 대비 6.4%p 감소한 4.1%를 기록했으며, 신고율은 88%로 크게 개선되었습니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 110,
  },
  {
    senderName: '서강준 과장',
    senderEmail: 'kangjoon.seo@logistics.kr',
    subject: '[업무/구매] 개발팀 신규 워크스테이션 5대 발주 승인 완료',
    body: '요청하신 개발팀 신규 노트북 및 4K 모니터 5세트 구매 품의가 최종 승인되어 발주 진행했습니다.\n예상 수령일은 다음 주 목요일입니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 132,
  },
  {
    senderName: '권혁수 변호사',
    senderEmail: 'hyuksoo.kwon@lawfirm-k.co.kr',
    subject: '[업무/법무] 오픈소스 라이선스 컴플라이언스 검수 완료 확인서',
    body: 'LEMail v1.7 배포 패키지에 포함된 서드파티 라이브러리(MIT, Apache-2.0, BSD-3-Clause) 라이선스 고지 문구 검수 완료했습니다.\n상용 배포에 문제없습니다.',
    unread: false,
    starred: true,
    important: false,
    hoursAgo: 156,
  },
  {
    senderName: '유재석 본부장',
    senderEmail: 'jaeseok.yu@lineedge.co.kr',
    subject: '[업무/보고] 4분기 주요 성과 요약 및 연말 타운홀 발표 자료 요청',
    body: '연말 타운홀 미팅에서 공유할 4분기 팀별 핵심 성과 슬라이드 3장 분량을 다음 주 월요일 오전까지 공유 폴더에 업로드 부탁드립니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 185,
  },
  {
    senderName: '고객지원센터',
    senderEmail: 'support@lineedge.co.kr',
    subject: '[업무/CS] A사 메일 마이그레이션 1차 이관(5만건) 완료 보고',
    body: '신규 도입 고객사 A사의 기존 IMAP 서버로부터 1차 메일 데이터 52,400건 무손실 이관을 완료했습니다.\n잔여 2차 이관은 이번 주말 야간에 진행 예정입니다.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 215,
  },
  {
    senderName: '노은지 사원',
    senderEmail: 'eunji.noh@lineedge.co.kr',
    subject: '[업무/운영] 사내 문서 템플릿 표준 폰트 및 양식 업데이트 안내',
    body: '대외 발송용 공문서 및 제안서 PPT 표준 양식이 2027년 브랜드 가이드에 맞춰 업데이트되었습니다.\n기존 양식 대신 신규 템플릿을 사용해 주세요.',
    unread: false,
    starred: false,
    important: false,
    hoursAgo: 250,
  },
];

function buildMailBatch(totalCount) {
  const inboxTarget = Math.max(1, Math.round(totalCount * 0.625)); // 40 -> 25
  const workTarget = Math.max(1, totalCount - inboxTarget); // 40 -> 15

  const items = [];
  for (let i = 0; i < inboxTarget; i++) {
    const tpl = INBOX_TEMPLATES[i % INBOX_TEMPLATES.length];
    const suffix = i >= INBOX_TEMPLATES.length ? ` (#${i + 1})` : '';
    items.push({
      folderKey: 'INBOX',
      ...tpl,
      subject: `${tpl.subject}${suffix}`,
      hoursAgo: tpl.hoursAgo + Math.floor(i / INBOX_TEMPLATES.length) * 240,
    });
  }
  for (let i = 0; i < workTarget; i++) {
    const tpl = WORK_TEMPLATES[i % WORK_TEMPLATES.length];
    const suffix = i >= WORK_TEMPLATES.length ? ` (#${i + 1})` : '';
    items.push({
      folderKey: 'WORK',
      ...tpl,
      subject: `${tpl.subject}${suffix}`,
      hoursAgo: tpl.hoursAgo + Math.floor(i / WORK_TEMPLATES.length) * 240,
    });
  }
  return items;
}

async function cleanDemoMails(conn, userId, storageBasePath, dryRun) {
  const [rows] = await conn.execute(
    `SELECT DISTINCT mm.\`id\`, mm.\`raw_file_path\`
     FROM \`mail_message\` mm
     INNER JOIN \`user_mail\` um ON um.\`message_id\` = mm.\`id\`
     WHERE um.\`user_id\` = ? AND mm.\`message_id\` LIKE ?`,
    [userId, DEMO_MESSAGE_ID_PATTERN]
  );

  if (rows.length === 0) {
    return 0;
  }

  if (dryRun) {
    return rows.length;
  }

  for (const row of rows) {
    if (row.raw_file_path) {
      const fullPath = path.isAbsolute(row.raw_file_path)
        ? row.raw_file_path
        : path.join(storageBasePath, row.raw_file_path);
      if (fs.existsSync(fullPath)) {
        try {
          fs.unlinkSync(fullPath);
        } catch {
          // 파일 삭제 실패는 무시
        }
      }
    }
    await conn.execute('DELETE FROM `mail_message` WHERE `id` = ?', [row.id]);
  }

  return rows.length;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  let targetEmail = opts.email ? opts.email.trim() : '';
  if (!targetEmail) {
    targetEmail = await promptEmail();
  }

  if (!targetEmail || !targetEmail.includes('@')) {
    console.error('❌ 유효한 이메일 주소를 입력해 주세요. (예: --email user@company.com)');
    process.exit(1);
  }

  const conn = await createConnection();
  try {
    const [userRows] = await conn.execute(
      'SELECT `id`, `tenant_id`, `email`, `name` FROM `user` WHERE LOWER(`email`) = LOWER(?) LIMIT 1',
      [targetEmail]
    );
    if (userRows.length === 0) {
      console.error(`❌ 해당 이메일 사용자를 찾을 수 없습니다: ${targetEmail}`);
      process.exit(1);
    }

    const user = userRows[0];
    const tenantId = user.tenant_id || DEFAULT_TENANT_ID;
    const storageBasePath = await resolveStorageBasePath(conn, tenantId);

    console.log(`📧 대상 계정: ${user.name} <${user.email}> (tenant: ${tenantId})`);
    console.log(`📁 EML 저장 경로: ${storageBasePath}`);
    if (opts.dryRun) {
      console.log('🧪 [DRY-RUN] 실제 DB 및 파일 변경 없이 시뮬레이션합니다.');
    }

    if (opts.clean || opts.reset) {
      const removed = await cleanDemoMails(conn, user.id, storageBasePath, opts.dryRun);
      console.log(`🧹 기존 데모 메일 ${removed}건 ${opts.dryRun ? '삭제 예정' : '삭제 완료'}.`);
      if (opts.clean) {
        return;
      }
    } else {
      const [existingDemo] = await conn.execute(
        `SELECT COUNT(DISTINCT mm.\`id\`) AS cnt
         FROM \`mail_message\` mm
         INNER JOIN \`user_mail\` um ON um.\`message_id\` = mm.\`id\`
         WHERE um.\`user_id\` = ? AND mm.\`message_id\` LIKE ?`,
        [user.id, DEMO_MESSAGE_ID_PATTERN]
      );
      const cnt = Number(existingDemo[0]?.cnt || 0);
      if (cnt > 0) {
        console.log(`ℹ️  이미 ${cnt}건의 데모 메일이 존재합니다. 재생성하려면 --reset 옵션을 사용하세요.`);
        return;
      }
    }

    const batch = buildMailBatch(opts.count);
    const inboxItems = batch.filter((b) => b.folderKey === 'INBOX');
    const workItems = batch.filter((b) => b.folderKey === 'WORK');

    if (opts.dryRun) {
      console.log(`✅ [DRY-RUN] 받은편지함 ${inboxItems.length}건, 개인편지함 > 업무 ${workItems.length}건 (총 ${batch.length}건) 생성 예정`);
      return;
    }

    const { inboxId, customRootId } = await ensureSystemFolders(conn, user.id, tenantId);
    const workFolderId = await ensureWorkSubfolder(conn, user.id, tenantId, customRootId);

    let inboxUid = await getNextFolderUid(conn, inboxId);
    let workUid = await getNextFolderUid(conn, workFolderId);

    const now = new Date();
    const yyyy = String(now.getUTCFullYear());
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    const userTag = user.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);

    let createdInbox = 0;
    let createdWork = 0;

    for (let idx = 0; idx < batch.length; idx++) {
      const item = batch[idx];
      const msgUuid = uuid();
      const userMailUuid = uuid();
      const createdDate = new Date(now.getTime() - item.hoursAgo * 3600 * 1000);
      const createdAtStr = mysqlDateTime(createdDate);
      const messageIdHeader = `<demo-mail-${userTag}-${String(idx + 1).padStart(3, '0')}-${Date.now()}@lemail.demo>`;
      const emlKey = `tenants/${tenantId}/eml/${yyyy}/${mm}/${msgUuid}.eml`;
      const fullEmlPath = path.join(storageBasePath, emlKey);

      const htmlBody = [
        '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Apple SD Gothic Neo\', \'Malgun Gothic\', sans-serif; font-size: 14px; line-height: 1.7; color: #1d1d1f;">',
        item.body
          .split('\n')
          .map((line) => (line.trim() ? `<p style="margin: 0 0 10px 0;">${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>` : '<br/>'))
          .join(''),
        '</div>',
      ].join('');

      const emlContent = buildEml({
        messageIdHeader,
        fromName: item.senderName,
        fromEmail: item.senderEmail,
        toName: user.name,
        toEmail: user.email,
        ccList: [],
        subject: item.subject,
        textBody: item.body,
        htmlBody,
        date: createdDate,
      });

      fs.mkdirSync(path.dirname(fullEmlPath), { recursive: true });
      fs.writeFileSync(fullEmlPath, emlContent, 'utf8');

      await conn.execute(
        `INSERT INTO \`mail_message\`
         (\`id\`, \`direction\`, \`message_id\`, \`sender\`, \`subject\`, \`raw_file_path\`, \`spf_result\`, \`dkim_result\`, \`dmarc_result\`, \`status\`, \`is_secure\`, \`is_important\`, \`created_at\`)
         VALUES (?, 'INBOUND', ?, ?, ?, ?, 'PASS', 'PASS', 'PASS', 'PROCESSED', FALSE, ?, ?)`,
        [
          msgUuid,
          messageIdHeader,
          `${item.senderName} <${item.senderEmail}>`,
          item.subject,
          emlKey,
          item.important ? 1 : 0,
          createdAtStr,
        ]
      );

      await conn.execute(
        "INSERT INTO `mail_recipient` (`message_id`, `type`, `address`) VALUES (?, 'TO', ?)",
        [msgUuid, `${user.name} <${user.email}>`]
      );

      const isInbox = item.folderKey === 'INBOX';
      const targetFolderId = isInbox ? inboxId : workFolderId;
      const uid = isInbox ? inboxUid++ : workUid++;

      await conn.execute(
        `INSERT INTO \`user_mail\`
         (\`id\`, \`user_id\`, \`folder_id\`, \`message_id\`, \`uid\`, \`is_read\`, \`is_seen\`, \`is_starred\`, \`is_deleted\`, \`is_answered\`, \`is_forwarded\`, \`is_draft\`, \`created_at\`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, FALSE, FALSE, FALSE, FALSE, ?)`,
        [
          userMailUuid,
          user.id,
          targetFolderId,
          msgUuid,
          uid,
          item.unread ? 0 : 1,
          item.unread ? 0 : 1,
          item.starred ? 1 : 0,
          createdAtStr,
        ]
      );

      if (isInbox) createdInbox++;
      else createdWork++;
    }

    await conn.execute('UPDATE `mail_folder` SET `uidnext` = ? WHERE `id` = ?', [inboxUid, inboxId]);
    await conn.execute('UPDATE `mail_folder` SET `uidnext` = ? WHERE `id` = ?', [workUid, workFolderId]);

    console.log('');
    console.log('✅ 웹메일 데모 데이터 적재 완료!');
    console.log(`   - 대상 계정: ${user.email}`);
    console.log(`   - 받은편지함: ${createdInbox}건`);
    console.log(`   - 개인편지함 > 업무: ${createdWork}건`);
    console.log(`   - 총 생성: ${createdInbox + createdWork}건`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('❌ 메일 시드 실행 실패:', err.message || err);
  process.exit(1);
});
