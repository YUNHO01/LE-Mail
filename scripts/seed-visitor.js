#!/usr/bin/env node
'use strict';

/**
 * LEMail 방문관리 서비스(Console + Desk) 데모 데이터 시드 CLI
 *
 * 사용법:
 *   yarn visitor:seed              # 데모 사업장·구역·정책·약관·방문예약·동의·이력 멱등 적재
 *   yarn visitor:seed:reset        # 기존 데모 데이터 삭제 후 재적재
 *   yarn visitor:seed:clean        # 기존 데모 데이터만 삭제
 *   node scripts/seed-visitor.js --dry-run
 */

const path = require('path');
const crypto = require('crypto');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

const DEMO_SITE_CODES = ['DEMO-HQ', 'DEMO-RND'];
const DEMO_ZONE_CODES = ['DEMO-LOBBY', 'DEMO-OFFICE', 'DEMO-IDC', 'DEMO-LAB'];
const DEMO_RESERVATION_CODES = [
  'VIS-DEMO-0001',
  'VIS-DEMO-0002',
  'VIS-DEMO-0003',
  'VIS-DEMO-0004',
  'VIS-DEMO-0005',
  'VIS-DEMO-0006',
  'VIS-DEMO-0007',
];

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

function parseArgs(argv) {
  const opts = {
    reset: false,
    clean: false,
    dryRun: false,
    tenant: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--reset') opts.reset = true;
    else if (arg === '--clean') opts.clean = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--tenant' && argv[i + 1]) opts.tenant = argv[++i];
  }
  return opts;
}

function showHelp() {
  console.log(`LEMail 방문관리 데모 데이터 시드 CLI
옵션:
  --reset       기존 방문관리 데모 데이터 삭제 후 재적재
  --clean       기존 방문관리 데모 데이터만 삭제
  --dry-run     DB 변경 없이 실행 계획만 출력
  --tenant ID   대상 tenant_id 지정 (기본값: ${DEFAULT_TENANT_ID})
  --help, -h    도움말 출력`);
}

function deterministicUuid(seed) {
  const hash = crypto.createHash('sha256').update(`lemail-visitor-seed:${seed}`).digest('hex');
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    '4' + hash.slice(13, 16),
    ((parseInt(hash.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0') +
      hash.slice(18, 20),
    hash.slice(20, 32),
  ].join('-');
}

function fmtMysqlDt(date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

async function cleanDemoData(conn, tenantId) {
  await conn.query(
    `DELETE FROM visitor_requests WHERE tenant_id = ? AND reservation_code IN (?)`,
    [tenantId, DEMO_RESERVATION_CODES],
  );
  await conn.query(
    `DELETE FROM facilities WHERE tenant_id = ? AND code IN (?)`,
    [tenantId, DEMO_ZONE_CODES],
  );
  await conn.query(
    `DELETE FROM facility_groups WHERE tenant_id = ? AND id IN (?)`,
    [
      tenantId,
      [deterministicUuid(`${tenantId}:site:hq`), deterministicUuid(`${tenantId}:site:rnd`)],
    ],
  );
  await conn.query(
    `DELETE FROM visitor_terms WHERE tenant_id = ? AND version = '1.0-DEMO'`,
    [tenantId],
  );
  await conn.query(
    `DELETE FROM visitor_blacklist WHERE tenant_id = ? AND visitor_email = 'blocked-demo@example.com'`,
    [tenantId],
  );
}

async function seedDemoData(conn, tenantId) {
  const [users] = await conn.query(
    `SELECT id, name, email FROM user WHERE tenant_id = ? AND is_active = TRUE ORDER BY created_at ASC LIMIT 5`,
    [tenantId],
  );
  if (users.length === 0) {
    console.warn('[visitor:seed] 활성 사용자가 없어 방문 예약 시드를 건너뜁니다.');
    return;
  }
  const hostUser = users[0];

  // 1. 방문관리 활성 시설 그룹 (facility_groups.allow_visitor_management = TRUE)
  const sites = [
    { id: deterministicUuid(`${tenantId}:site:hq`), name: '판교 본사', description: '경기도 성남시 분당구 판교역로 100', sortOrder: 10 },
    { id: deterministicUuid(`${tenantId}:site:rnd`), name: '서울 R&D 센터', description: '서울특별시 강남구 테헤란로 200', sortOrder: 11 },
  ];
  for (const s of sites) {
    await conn.query(
      `INSERT INTO facility_groups (id, tenant_id, name, description, icon, color, sort_order, is_active, allow_visitor_management, created_by)
       VALUES (?, ?, ?, ?, 'Building2', '#0071e3', ?, TRUE, TRUE, ?)
       ON DUPLICATE KEY UPDATE description = VALUES(description), allow_visitor_management = TRUE, is_active = TRUE`,
      [s.id, tenantId, s.name, s.description, s.sortOrder, hostUser.id],
    );
    const [grpRows] = await conn.query(
      `SELECT id FROM facility_groups WHERE tenant_id = ? AND name = ? LIMIT 1`,
      [tenantId, s.name],
    );
    if (grpRows.length > 0) {
      s.id = grpRows[0].id;
    }
  }

  // 2. 소속 시설 (facilities)
  const zones = [
    { id: deterministicUuid(`${tenantId}:zone:lobby`), siteId: sites[0].id, name: '1층 로비', code: 'DEMO-LOBBY', sortOrder: 1 },
    { id: deterministicUuid(`${tenantId}:zone:office`), siteId: sites[0].id, name: '5층 오피스', code: 'DEMO-OFFICE', sortOrder: 2 },
    { id: deterministicUuid(`${tenantId}:zone:idc`), siteId: sites[0].id, name: '3층 서버실', code: 'DEMO-IDC', sortOrder: 3 },
    { id: deterministicUuid(`${tenantId}:zone:lab`), siteId: sites[1].id, name: '연구동 랩실', code: 'DEMO-LAB', sortOrder: 1 },
  ];
  for (const z of zones) {
    await conn.query(
      `INSERT INTO facilities (id, tenant_id, group_id, name, code, status, approval_policy, sort_order, created_by)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', 'INSTANT', ?, ?)
       ON DUPLICATE KEY UPDATE group_id = VALUES(group_id), name = VALUES(name), status = 'ACTIVE'`,
      [z.id, tenantId, z.siteId, z.name, z.code, z.sortOrder, hostUser.id],
    );
    const [facRows] = await conn.query(
      `SELECT id FROM facilities WHERE tenant_id = ? AND code = ? LIMIT 1`,
      [tenantId, z.code],
    );
    if (facRows.length > 0) {
      z.id = facRows[0].id;
    }
  }

  // 3. 정책
  const policies = [
    { id: deterministicUuid(`${tenantId}:pol:lobby`), zoneId: zones[0].id, approval: 'AUTO', device: false, vehicle: true, retention: 90 },
    { id: deterministicUuid(`${tenantId}:pol:office`), zoneId: zones[1].id, approval: 'HOST_ONLY', device: false, vehicle: true, retention: 180 },
    { id: deterministicUuid(`${tenantId}:pol:idc`), zoneId: zones[2].id, approval: 'HOST_AND_SECURITY', device: true, vehicle: true, retention: 365 },
  ];
  for (const p of policies) {
    await conn.query(
      `INSERT INTO visitor_policies (id, tenant_id, zone_id, visit_purpose_type, approval_policy, require_device_declaration, allow_vehicle_registration, retention_days, is_active)
       VALUES (?, ?, ?, 'DEFAULT', ?, ?, ?, ?, TRUE)
       ON DUPLICATE KEY UPDATE approval_policy = VALUES(approval_policy), retention_days = VALUES(retention_days)`,
      [p.id, tenantId, p.zoneId, p.approval, p.device, p.vehicle, p.retention],
    );
  }

  // 4. 약관 / NDA
  const terms = [
    {
      id: deterministicUuid(`${tenantId}:term:privacy`),
      type: 'PRIVACY',
      title: '외부 방문객 개인정보 수집·이용 동의서',
      html: '<p>방문 출입 관리 및 보안 유지를 위해 성명, 연락처, 이메일, 차량번호를 수집·이용하며 정책 보관기간 경과 후 자동 파기합니다.</p>',
    },
    {
      id: deterministicUuid(`${tenantId}:term:nda`),
      type: 'NDA',
      title: '방문자 보안서약서 (NDA)',
      html: '<p>당사 방문 중 지득한 기술·영업상 기밀 정보를 외부에 유출하지 않을 것을 서약합니다.</p>',
    },
  ];
  for (const t of terms) {
    await conn.query(
      `INSERT INTO visitor_terms (id, tenant_id, term_type, version, title, content_html, is_required, is_active, published_at, created_by)
       VALUES (?, ?, ?, '1.0-DEMO', ?, ?, TRUE, TRUE, NOW(6), ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), content_html = VALUES(content_html)`,
      [t.id, tenantId, t.type, t.title, t.html, hostUser.id],
    );
  }

  // 5. 블랙리스트 샘플
  await conn.query(
    `INSERT IGNORE INTO visitor_blacklist (id, tenant_id, visitor_name, visitor_email, visitor_phone, reason, is_active, created_by)
     VALUES (?, ?, '출입제한샘플', 'blocked-demo@example.com', '010-9999-0000', '보안 규정 위반(데모 샘플)', TRUE, ?)`,
    [deterministicUuid(`${tenantId}:bl:1`), tenantId, hostUser.id],
  );

  // 6. 상태별 방문 예약 7건
  const now = new Date();
  const addHours = (h) => new Date(now.getTime() + h * 3600 * 1000);
  const reqSamples = [
    { code: 'VIS-DEMO-0001', status: 'REQUESTED', zone: zones[1], policy: 'HOST_ONLY', name: '김방문', company: '알파테크', start: addHours(2), end: addHours(3), reason: null },
    { code: 'VIS-DEMO-0002', status: 'APPROVED', zone: zones[0], policy: 'AUTO', name: '이파트너', company: '베타소프트', start: addHours(1), end: addHours(2), reason: null },
    { code: 'VIS-DEMO-0003', status: 'CHECKED_IN', zone: zones[1], policy: 'HOST_ONLY', name: '박컨설팅', company: '감마파트너스', start: addHours(-1), end: addHours(2), reason: null },
    { code: 'VIS-DEMO-0004', status: 'CHECKED_OUT', zone: zones[2], policy: 'HOST_AND_SECURITY', name: '최엔지니어', company: '델타시스템', start: addHours(-5), end: addHours(-3), reason: null },
    { code: 'VIS-DEMO-0005', status: 'REJECTED', zone: zones[2], policy: 'HOST_AND_SECURITY', name: '정외부', company: '입실론', start: addHours(5), end: addHours(6), reason: '보안구역 사전 반입 승인 미비' },
    { code: 'VIS-DEMO-0006', status: 'CANCELLED', zone: zones[1], policy: 'HOST_ONLY', name: '한고객', company: '제타코퍼레이션', start: addHours(24), end: addHours(25), reason: '방문 일정 연기' },
    { code: 'VIS-DEMO-0007', status: 'NO_SHOW', zone: zones[0], policy: 'AUTO', name: '오미방문', company: '에타랩', start: addHours(-24), end: addHours(-23), reason: null },
  ];

  for (const r of reqSamples) {
    const reqId = deterministicUuid(`${tenantId}:req:${r.code}`);
    await conn.query(
      `INSERT IGNORE INTO visitor_requests (
         id, tenant_id, site_id, zone_id, host_user_id, created_by,
         reservation_code, visit_type, status, approval_policy_snapshot,
         visitor_name, visitor_company, visitor_email, visitor_phone,
         purpose, planned_start_at, planned_end_at, qr_token_id, terminated_reason
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'INVITED', ?, ?, ?, ?, ?, '010-1234-5678', '데모 방문 미팅', ?, ?, ?, ?)`,
      [
        reqId,
        tenantId,
        r.zone.siteId,
        r.zone.id,
        hostUser.id,
        hostUser.id,
        r.code,
        r.status,
        r.policy,
        r.name,
        r.company,
        `${r.code.toLowerCase()}@example.com`,
        fmtMysqlDt(r.start),
        fmtMysqlDt(r.end),
        deterministicUuid(`${tenantId}:jti:${r.code}`).replace(/-/g, ''),
        r.reason,
      ],
    );

    await conn.query(
      `INSERT IGNORE INTO visitor_audit_logs (id, tenant_id, request_id, actor_id, actor_role, action, to_status, reason)
       VALUES (?, ?, ?, ?, 'HOST', 'CREATED', ?, ?)`,
      [deterministicUuid(`${tenantId}:log:${r.code}`), tenantId, reqId, hostUser.id, r.status, r.reason],
    );
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    showHelp();
    return;
  }

  const tenantId = opts.tenant || DEFAULT_TENANT_ID;
  if (opts.dryRun) {
    console.log(`[visitor:seed --dry-run] 대상 tenant_id=${tenantId}`);
    console.log(`  - 방문 시설 그룹 ${DEMO_SITE_CODES.length}건, 방문 시설 ${DEMO_ZONE_CODES.length}건, 정책 3건, 약관/NDA 2건, 블랙리스트 1건, 방문예약 ${DEMO_RESERVATION_CODES.length}건`);
    return;
  }

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USERNAME || process.env.DB_USER || 'lemail',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_DATABASE || process.env.DB_NAME || 'lemaildb',
    allowPublicKeyRetrieval: true,
  });

  try {
    if (opts.clean || opts.reset) {
      await cleanDemoData(conn, tenantId);
      console.log('[visitor:seed] 기존 데모 데이터 정리 완료');
    }
    if (!opts.clean) {
      await seedDemoData(conn, tenantId);
      console.log('[visitor:seed] 방문관리 데모 데이터 적재 완료');
    }
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('[visitor:seed] 오류:', err);
  process.exit(1);
});
