#!/usr/bin/env node
'use strict';

/**
 * LEMail 시설예약 서비스(Console + Desk) 데모 데이터 시드 CLI
 *
 * 사용법:
 *   yarn facility:seed              # 데모 시설 그룹·시설·담당자·예약·감사 이력 멱등 적재
 *   yarn facility:seed:reset        # 기존 데모 데이터 삭제 후 재적재
 *   yarn facility:seed:clean        # 기존 데모 데이터만 삭제
 *   node scripts/seed-facility.js --dry-run
 */

const path = require('path');
const crypto = require('crypto');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

const DEMO_GROUP_NAMES = ['회의실', '법인 차량', '공용 장비'];
const DEMO_FACILITY_CODES = [
  'DEMO-ROOM-A',
  'DEMO-ROOM-B',
  'DEMO-ROOM-EXEC',
  'DEMO-CAR-1',
  'DEMO-CAR-2',
  'DEMO-GEAR-CAM',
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
    else if (arg === '--tenant' || arg === '-t') opts.tenant = argv[++i];
    else if (arg.startsWith('--tenant=')) opts.tenant = arg.slice('--tenant='.length);
  }
  return opts;
}

function uuid() {
  return crypto.randomUUID();
}

/**
 * 오늘(로컬) 기준 dayOffset일 후의 특정 시각(HH:MM)을 MySQL DATETIME(6) UTC 문자열로 변환
 */
function localSlotToMysqlUtc(dayOffset, hour, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hour, minute, 0, 0);
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}.000000`
  );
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

// API 서버 재시작 전에도 단독 실행될 수 있도록 멱등 DDL 보장
const FACILITY_DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS \`facility_groups\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`name\` VARCHAR(100) NOT NULL,
    \`description\` TEXT NULL,
    \`icon\` VARCHAR(64) NOT NULL DEFAULT 'building-2',
    \`color\` VARCHAR(32) NOT NULL DEFAULT '#0071e3',
    \`sort_order\` INT NOT NULL DEFAULT 0,
    \`is_active\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`created_by\` VARCHAR(36) NULL,
    \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX \`uq_fg_tenant_name\` (\`tenant_id\`, \`name\`),
    INDEX \`idx_fg_tenant_sort\` (\`tenant_id\`, \`is_active\`, \`sort_order\`),
    CONSTRAINT \`fk_fg_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_fg_creator\` FOREIGN KEY (\`created_by\`) REFERENCES \`user\`(\`id\`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`facilities\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`group_id\` VARCHAR(36) NULL,
    \`name\` VARCHAR(120) NOT NULL,
    \`code\` VARCHAR(60) NULL,
    \`location\` VARCHAR(255) NULL,
    \`capacity\` INT UNSIGNED NULL,
    \`description\` TEXT NULL,
    \`amenities_json\` TEXT NULL,
    \`image_url\` VARCHAR(512) NULL,
    \`status\` ENUM('ACTIVE', 'MAINTENANCE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    \`approval_policy\` ENUM('INSTANT', 'APPROVAL') NOT NULL DEFAULT 'INSTANT',
    \`max_advance_days\` INT UNSIGNED NOT NULL DEFAULT 30,
    \`max_duration_minutes\` INT UNSIGNED NOT NULL DEFAULT 240,
    \`allow_recurring\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`operating_start_time\` CHAR(5) NULL,
    \`operating_end_time\` CHAR(5) NULL,
    \`sort_order\` INT NOT NULL DEFAULT 0,
    \`created_by\` VARCHAR(36) NULL,
    \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    UNIQUE INDEX \`uq_fac_tenant_code\` (\`tenant_id\`, \`code\`),
    INDEX \`idx_fac_tenant_group_status\` (\`tenant_id\`, \`group_id\`, \`status\`, \`sort_order\`),
    INDEX \`idx_fac_tenant_status\` (\`tenant_id\`, \`status\`, \`sort_order\`),
    CONSTRAINT \`fk_fac_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_fac_group\` FOREIGN KEY (\`group_id\`) REFERENCES \`facility_groups\`(\`id\`) ON DELETE SET NULL,
    CONSTRAINT \`fk_fac_creator\` FOREIGN KEY (\`created_by\`) REFERENCES \`user\`(\`id\`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`facility_managers\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`facility_id\` VARCHAR(36) NOT NULL,
    \`user_id\` VARCHAR(36) NOT NULL,
    \`receive_notifications\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`created_by\` VARCHAR(36) NULL,
    \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    UNIQUE INDEX \`uq_fm_facility_user\` (\`tenant_id\`, \`facility_id\`, \`user_id\`),
    INDEX \`idx_fm_tenant_user\` (\`tenant_id\`, \`user_id\`),
    INDEX \`idx_fm_facility\` (\`facility_id\`),
    CONSTRAINT \`fk_fm_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_fm_facility\` FOREIGN KEY (\`facility_id\`) REFERENCES \`facilities\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_fm_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_fm_creator\` FOREIGN KEY (\`created_by\`) REFERENCES \`user\`(\`id\`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`facility_bookings\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`facility_id\` VARCHAR(36) NOT NULL,
    \`requester_id\` VARCHAR(36) NOT NULL,
    \`title\` VARCHAR(200) NOT NULL,
    \`purpose\` TEXT NULL,
    \`attendee_count\` INT UNSIGNED NULL,
    \`start_at\` DATETIME(6) NOT NULL,
    \`end_at\` DATETIME(6) NOT NULL,
    \`timezone\` VARCHAR(50) NOT NULL DEFAULT 'Asia/Seoul',
    \`status\` ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    \`recurrence_group_id\` VARCHAR(36) NULL,
    \`recurrence_rule\` VARCHAR(255) NULL,
    \`approved_by\` VARCHAR(36) NULL,
    \`approved_at\` DATETIME(6) NULL,
    \`rejected_by\` VARCHAR(36) NULL,
    \`rejected_at\` DATETIME(6) NULL,
    \`reject_reason\` VARCHAR(500) NULL,
    \`cancelled_by\` VARCHAR(36) NULL,
    \`cancelled_at\` DATETIME(6) NULL,
    \`cancel_reason\` VARCHAR(500) NULL,
    \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    \`updated_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
    INDEX \`idx_fb_conflict_check\` (\`tenant_id\`, \`facility_id\`, \`start_at\`, \`end_at\`, \`status\`),
    INDEX \`idx_fb_facility_status_start\` (\`tenant_id\`, \`facility_id\`, \`status\`, \`start_at\`),
    INDEX \`idx_fb_requester_range\` (\`tenant_id\`, \`requester_id\`, \`start_at\`, \`status\`),
    INDEX \`idx_fb_recurrence\` (\`tenant_id\`, \`recurrence_group_id\`),
    CONSTRAINT \`fk_fb_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_fb_facility\` FOREIGN KEY (\`facility_id\`) REFERENCES \`facilities\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_fb_requester\` FOREIGN KEY (\`requester_id\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_fb_approved_by\` FOREIGN KEY (\`approved_by\`) REFERENCES \`user\`(\`id\`) ON DELETE SET NULL,
    CONSTRAINT \`fk_fb_rejected_by\` FOREIGN KEY (\`rejected_by\`) REFERENCES \`user\`(\`id\`) ON DELETE SET NULL,
    CONSTRAINT \`fk_fb_cancelled_by\` FOREIGN KEY (\`cancelled_by\`) REFERENCES \`user\`(\`id\`) ON DELETE SET NULL,
    CONSTRAINT \`chk_fb_time_range\` CHECK (\`end_at\` > \`start_at\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`facility_booking_histories\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`booking_id\` VARCHAR(36) NOT NULL,
    \`actor_id\` VARCHAR(36) NULL,
    \`actor_role\` ENUM('REQUESTER', 'FACILITY_MANAGER', 'ADMIN', 'SYSTEM') NOT NULL,
    \`action\` ENUM('CREATED', 'APPROVED', 'REJECTED', 'CANCELLED', 'UPDATED') NOT NULL,
    \`from_status\` ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NULL,
    \`to_status\` ENUM('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') NOT NULL,
    \`reason\` VARCHAR(500) NULL,
    \`metadata_json\` TEXT NULL,
    \`created_at\` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    INDEX \`idx_fbh_booking_time\` (\`tenant_id\`, \`booking_id\`, \`created_at\`),
    INDEX \`idx_fbh_actor\` (\`tenant_id\`, \`actor_id\`, \`created_at\`),
    CONSTRAINT \`fk_fbh_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_fbh_booking\` FOREIGN KEY (\`booking_id\`) REFERENCES \`facility_bookings\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_fbh_actor\` FOREIGN KEY (\`actor_id\`) REFERENCES \`user\`(\`id\`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
];

async function ensureFacilityTables(conn) {
  for (const ddl of FACILITY_DDL_STATEMENTS) {
    await conn.execute(ddl);
  }
}

async function cleanDemoFacilities(conn, tenantId, dryRun) {
  const codePlaceholders = DEMO_FACILITY_CODES.map(() => '?').join(', ');
  const [facRows] = await conn.execute(
    `SELECT id, name, code FROM facilities WHERE tenant_id = ? AND code IN (${codePlaceholders})`,
    [tenantId, ...DEMO_FACILITY_CODES],
  );

  if (facRows.length === 0) {
    console.log('  [-] 정리할 기존 데모 시설이 없습니다.');
  } else {
    for (const f of facRows) {
      console.log(`  [-] 데모 시설 ${dryRun ? '삭제 예정' : '삭제'}: ${f.name} (${f.code})`);
      if (!dryRun) {
        // CASCADE로 facility_managers, facility_bookings, facility_booking_histories 함께 삭제됨
        await conn.execute('DELETE FROM facilities WHERE id = ? AND tenant_id = ?', [f.id, tenantId]);
      }
    }
  }

  // 소속 시설이 없는 데모 시설 그룹만 정리
  const groupPlaceholders = DEMO_GROUP_NAMES.map(() => '?').join(', ');
  const [grpRows] = await conn.execute(
    `SELECT fg.id, fg.name
     FROM facility_groups fg
     WHERE fg.tenant_id = ? AND fg.name IN (${groupPlaceholders})
       AND NOT EXISTS (SELECT 1 FROM facilities f WHERE f.group_id = fg.id AND f.tenant_id = fg.tenant_id)`,
    [tenantId, ...DEMO_GROUP_NAMES],
  );

  for (const g of grpRows) {
    console.log(`  [-] 빈 데모 시설 그룹 ${dryRun ? '삭제 예정' : '삭제'}: ${g.name}`);
    if (!dryRun) {
      await conn.execute('DELETE FROM facility_groups WHERE id = ? AND tenant_id = ?', [g.id, tenantId]);
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('사용법: node scripts/seed-facility.js [--reset] [--clean] [--dry-run] [--tenant <id>]');
    return;
  }

  const conn = await createConnection();
  try {
    await ensureFacilityTables(conn);

    // 테넌트 조회
    let tenantId = opts.tenant || DEFAULT_TENANT_ID;
    const [tenantRows] = await conn.execute('SELECT id, name FROM tenants WHERE id = ? LIMIT 1', [tenantId]);
    if (tenantRows.length === 0) {
      const [firstTenants] = await conn.execute('SELECT id, name FROM tenants ORDER BY created_at ASC LIMIT 1');
      if (firstTenants.length === 0) {
        throw new Error('등록된 테넌트가 없습니다. API 서버를 먼저 기동하여 기본 테넌트를 생성하세요.');
      }
      tenantId = firstTenants[0].id;
    }

    console.log(`[seed-facility] 대상 테넌트: ${tenantId}`);

    if (opts.clean || opts.reset) {
      await cleanDemoFacilities(conn, tenantId, opts.dryRun);
      if (opts.clean) {
        console.log('✅ 데모 시설 데이터 정리 완료');
        return;
      }
    }

    // 기존 데모 시설 존재 여부 확인 (멱등성)
    const codePlaceholders = DEMO_FACILITY_CODES.map(() => '?').join(', ');
    const [existingFacs] = await conn.execute(
      `SELECT code FROM facilities WHERE tenant_id = ? AND code IN (${codePlaceholders})`,
      [tenantId, ...DEMO_FACILITY_CODES],
    );
    if (existingFacs.length > 0 && !opts.reset) {
      console.log(
        `ℹ️ 이미 데모 시설(${existingFacs.map((r) => r.code).join(', ')})이 존재합니다. 재적재하려면 yarn facility:seed:reset 을 실행하세요.`,
      );
      return;
    }

    // 활성 사용자 조회 (관리자 1명 + 일반 사용자들)
    const [users] = await conn.execute(
      `SELECT id, name, email, role FROM user
       WHERE tenant_id = ? AND is_active = TRUE
       ORDER BY FIELD(role, 'SYSTEM_ADMIN', 'TENANT_ADMIN', 'PLATFORM_ADMIN', 'USER'), created_at ASC`,
      [tenantId],
    );
    if (users.length === 0) {
      throw new Error('테넌트에 활성 사용자가 없습니다. 사용자를 먼저 생성해 주세요.');
    }

    const adminUser = users.find((u) => ['SYSTEM_ADMIN', 'TENANT_ADMIN', 'PLATFORM_ADMIN'].includes(u.role)) || users[0];
    const member1 = users.find((u) => u.id !== adminUser.id) || adminUser;
    const member2 = users.find((u) => u.id !== adminUser.id && u.id !== member1.id) || member1;

    if (opts.dryRun) {
      console.log(
        `[dry-run] 관리자(${adminUser.email}), 구성원(${member1.email}, ${member2.email}) 기준으로 데모 그룹 3개, 시설 6개, 예약 8건을 생성할 예정입니다.`,
      );
      return;
    }

    // 1. 시설 그룹 3개 생성 (동일 이름이 이미 있으면 재사용)
    const groupsSeed = [
      {
        name: '회의실',
        description: '본관 각 층별 대·소회의실 및 임원 회의실',
        icon: 'building-2',
        color: '#0071e3',
        sortOrder: 1,
      },
      {
        name: '법인 차량',
        description: '외근·출장용 공용 법인 차량',
        icon: 'car',
        color: '#10b981',
        sortOrder: 2,
      },
      {
        name: '공용 장비',
        description: '촬영·발표·행사용 공용 장비 대여',
        icon: 'monitor',
        color: '#8b5cf6',
        sortOrder: 3,
      },
    ];

    const groupIds = {};
    for (const g of groupsSeed) {
      const [found] = await conn.execute(
        'SELECT id FROM facility_groups WHERE tenant_id = ? AND name = ? LIMIT 1',
        [tenantId, g.name],
      );
      if (found.length > 0) {
        groupIds[g.name] = found[0].id;
      } else {
        const gid = uuid();
        await conn.execute(
          `INSERT INTO facility_groups
           (id, tenant_id, name, description, icon, color, sort_order, is_active, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, ?)`,
          [gid, tenantId, g.name, g.description, g.icon, g.color, g.sortOrder, adminUser.id],
        );
        groupIds[g.name] = gid;
      }
    }

    // 2. 시설 6개 생성
    const facilitiesSeed = [
      {
        groupName: '회의실',
        name: '대회의실 A (비전홀)',
        code: 'DEMO-ROOM-A',
        location: '본관 3층 301호',
        capacity: 20,
        description: '대형 듀얼 스크린 및 화상회의 시스템이 구비된 전사 공용 대회의실입니다. 사용 후 좌석 정돈을 부탁드립니다.',
        amenities: ['화상회의', '빔프로젝터', '화이트보드', '무선마이크'],
        status: 'ACTIVE',
        approvalPolicy: 'INSTANT',
        maxAdvanceDays: 30,
        maxDurationMinutes: 240,
        allowRecurring: true,
        operatingStart: '08:30',
        operatingEnd: '20:00',
        sortOrder: 1,
        managers: [adminUser.id],
      },
      {
        groupName: '회의실',
        name: '소회의실 B (스파크)',
        code: 'DEMO-ROOM-B',
        location: '본관 3층 304호',
        capacity: 6,
        description: '팀 단위 스크럼 및 빠른 협의를 위한 소회의실입니다.',
        amenities: ['4K 모니터', '무선 미러링', '화이트보드'],
        status: 'ACTIVE',
        approvalPolicy: 'INSTANT',
        maxAdvanceDays: 14,
        maxDurationMinutes: 180,
        allowRecurring: false,
        operatingStart: '08:30',
        operatingEnd: '20:00',
        sortOrder: 2,
        managers: [],
      },
      {
        groupName: '회의실',
        name: '임원 회의실 (이그제큐티브)',
        code: 'DEMO-ROOM-EXEC',
        location: '본관 5층 501호',
        capacity: 12,
        description: '주요 고객사 미팅 및 경영진 회의를 위한 승인제 전용 회의실입니다. 다과 세팅이 필요하면 목적란에 기재해 주세요.',
        amenities: ['화상회의', '전자칠판', '커피머신', '방음설비'],
        status: 'ACTIVE',
        approvalPolicy: 'APPROVAL',
        maxAdvanceDays: 60,
        maxDurationMinutes: 240,
        allowRecurring: true,
        operatingStart: '09:00',
        operatingEnd: '18:00',
        sortOrder: 3,
        managers: [adminUser.id, member1.id],
      },
      {
        groupName: '법인 차량',
        name: '법인 차량 1호 (제네시스 G80)',
        code: 'DEMO-CAR-1',
        location: '지하 1층 B12 구역',
        capacity: 5,
        description: '임직원 외부 미팅 및 출장용 세단입니다. 반납 시 주유 상태와 키 보관함 반납을 확인해 주세요.',
        amenities: ['하이패스', '내비게이션', '블랙박스', '법인카드'],
        status: 'ACTIVE',
        approvalPolicy: 'APPROVAL',
        maxAdvanceDays: 30,
        maxDurationMinutes: 600,
        allowRecurring: false,
        operatingStart: '08:00',
        operatingEnd: '20:00',
        sortOrder: 4,
        managers: [adminUser.id],
      },
      {
        groupName: '법인 차량',
        name: '법인 차량 2호 (카니발 하이리무진)',
        code: 'DEMO-CAR-2',
        location: '지하 1층 B15 구역',
        capacity: 9,
        description: '단체 외근 및 행사 지원용 승합차입니다. (정기 타이어·엔진오일 점검 중)',
        amenities: ['하이패스', '9인승', '대형트렁크'],
        status: 'MAINTENANCE',
        approvalPolicy: 'APPROVAL',
        maxAdvanceDays: 30,
        maxDurationMinutes: 600,
        allowRecurring: false,
        operatingStart: '08:00',
        operatingEnd: '20:00',
        sortOrder: 5,
        managers: [adminUser.id],
      },
      {
        groupName: '공용 장비',
        name: '4K 컨퍼런스 캠코더 세트',
        code: 'DEMO-GEAR-CAM',
        location: '4층 IT지원실 캐비닛 2번',
        capacity: 1,
        description: '세미나·타운홀 녹화용 4K 캠코더 + 삼각대 + 핀마이크 2채널 세트입니다.',
        amenities: ['4K 캠코더', '삼각대', '무선 핀마이크', 'SD카드 128GB'],
        status: 'ACTIVE',
        approvalPolicy: 'INSTANT',
        maxAdvanceDays: 14,
        maxDurationMinutes: 480,
        allowRecurring: false,
        operatingStart: '09:00',
        operatingEnd: '18:00',
        sortOrder: 6,
        managers: [],
      },
    ];

    const facilityIds = {};
    for (const f of facilitiesSeed) {
      const fid = uuid();
      await conn.execute(
        `INSERT INTO facilities
         (id, tenant_id, group_id, name, code, location, capacity, description, amenities_json,
          image_url, status, approval_policy, max_advance_days, max_duration_minutes, allow_recurring,
          operating_start_time, operating_end_time, sort_order, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          fid,
          tenantId,
          groupIds[f.groupName],
          f.name,
          f.code,
          f.location,
          f.capacity,
          f.description,
          JSON.stringify(f.amenities),
          f.status,
          f.approvalPolicy,
          f.maxAdvanceDays,
          f.maxDurationMinutes,
          f.allowRecurring ? 1 : 0,
          f.operatingStart,
          f.operatingEnd,
          f.sortOrder,
          adminUser.id,
        ],
      );
      facilityIds[f.code] = fid;

      const uniqueManagers = [...new Set(f.managers)];
      for (const mgrId of uniqueManagers) {
        await conn.execute(
          `INSERT INTO facility_managers (id, tenant_id, facility_id, user_id, receive_notifications, created_by)
           VALUES (?, ?, ?, ?, TRUE, ?)`,
          [uuid(), tenantId, fid, mgrId, adminUser.id],
        );
      }
    }

    // 3. 예약 및 감사 이력 시드 (어제/오늘/내일 시간대 배치)
    async function insertBooking(b) {
      const bid = uuid();
      const fid = facilityIds[b.facilityCode];
      const startAt = localSlotToMysqlUtc(b.dayOffset, b.startHour, b.startMin || 0);
      const endAt = localSlotToMysqlUtc(b.dayOffset, b.endHour, b.endMin || 0);

      await conn.execute(
        `INSERT INTO facility_bookings
         (id, tenant_id, facility_id, requester_id, title, purpose, attendee_count, start_at, end_at, timezone,
          status, approved_by, approved_at, rejected_by, rejected_at, reject_reason, cancelled_by, cancelled_at, cancel_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Asia/Seoul', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          bid,
          tenantId,
          fid,
          b.requesterId,
          b.title,
          b.purpose,
          b.attendeeCount,
          startAt,
          endAt,
          b.status,
          b.approvedBy || null,
          b.approvedAt || null,
          b.rejectedBy || null,
          b.rejectedAt || null,
          b.rejectReason || null,
          b.cancelledBy || null,
          b.cancelledAt || null,
          b.cancelReason || null,
        ],
      );

      for (const h of b.histories) {
        await conn.execute(
          `INSERT INTO facility_booking_histories
           (id, tenant_id, booking_id, actor_id, actor_role, action, from_status, to_status, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            uuid(),
            tenantId,
            bid,
            h.actorId,
            h.actorRole,
            h.action,
            h.fromStatus || null,
            h.toStatus,
            h.reason || null,
          ],
        );
      }
      return bid;
    }

    const nowUtc = localSlotToMysqlUtc(0, new Date().getHours(), new Date().getMinutes());

    // 오늘: 즉시 선점 확정 (내 예약 / 관리자)
    await insertBooking({
      facilityCode: 'DEMO-ROOM-A',
      requesterId: adminUser.id,
      title: '주간 제품 전략 및 시설예약 릴리즈 점검',
      purpose: 'Console·Desk 시설예약 기능 배포 전 최종 체크리스트 리뷰',
      attendeeCount: 8,
      dayOffset: 0,
      startHour: 10,
      endHour: 11,
      endMin: 30,
      status: 'APPROVED',
      approvedBy: adminUser.id,
      approvedAt: nowUtc,
      histories: [
        {
          actorId: adminUser.id,
          actorRole: 'REQUESTER',
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'APPROVED',
          reason: '즉시 선점 예약 확정',
        },
      ],
    });

    // 오늘: 즉시 선점 확정 (타인/구성원 예약)
    await insertBooking({
      facilityCode: 'DEMO-ROOM-B',
      requesterId: member1.id,
      title: '신규 온보딩 UX 디자인 리뷰',
      purpose: '피그마 시안 검토 및 컴포넌트 스펙 확정',
      attendeeCount: 4,
      dayOffset: 0,
      startHour: 13,
      startMin: 30,
      endHour: 15,
      status: 'APPROVED',
      approvedBy: member1.id,
      approvedAt: nowUtc,
      histories: [
        {
          actorId: member1.id,
          actorRole: 'REQUESTER',
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'APPROVED',
          reason: '즉시 선점 예약 확정',
        },
      ],
    });

    // 오늘: 승인제 대기 (PENDING) — 담당자 승인 대기 목록에서 바로 테스트 가능
    await insertBooking({
      facilityCode: 'DEMO-ROOM-EXEC',
      requesterId: member2.id,
      title: 'Q4 엔터프라이즈 고객사 임원 미팅',
      purpose: '도입 계약 협의 및 보안 아키텍처 브리핑 (다과 5인분 요청)',
      attendeeCount: 6,
      dayOffset: 0,
      startHour: 14,
      endHour: 16,
      status: 'PENDING',
      histories: [
        {
          actorId: member2.id,
          actorRole: 'REQUESTER',
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'PENDING',
        },
      ],
    });

    // 내일: 법인 차량 승인 대기 (PENDING)
    await insertBooking({
      facilityCode: 'DEMO-CAR-1',
      requesterId: member1.id,
      title: '대전 파트너사 현장 기술 지원',
      purpose: '파트너사 서버실 점검 및 구축 미팅 왕복 이동',
      attendeeCount: 3,
      dayOffset: 1,
      startHour: 9,
      startMin: 30,
      endHour: 17,
      status: 'PENDING',
      histories: [
        {
          actorId: member1.id,
          actorRole: 'REQUESTER',
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'PENDING',
        },
      ],
    });

    // 내일: 승인제 확정 (APPROVED) — 담당자/관리자 확정 예약 취소 테스트 가능
    await insertBooking({
      facilityCode: 'DEMO-ROOM-EXEC',
      requesterId: member1.id,
      title: '월간 경영진 정기 브리핑',
      purpose: '사업부별 월간 실적 및 지표 보고',
      attendeeCount: 10,
      dayOffset: 1,
      startHour: 10,
      endHour: 12,
      status: 'APPROVED',
      approvedBy: adminUser.id,
      approvedAt: nowUtc,
      histories: [
        {
          actorId: member1.id,
          actorRole: 'REQUESTER',
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'PENDING',
        },
        {
          actorId: adminUser.id,
          actorRole: 'FACILITY_MANAGER',
          action: 'APPROVED',
          fromStatus: 'PENDING',
          toStatus: 'APPROVED',
          reason: '임원 회의실 사용 승인 완료',
        },
      ],
    });

    // 내일: 공용 장비 즉시 선점 확정
    await insertBooking({
      facilityCode: 'DEMO-GEAR-CAM',
      requesterId: member2.id,
      title: '사내 기술 세미나 영상 촬영',
      purpose: '엔지니어링 세미나 녹화 및 사내 아카이빙',
      attendeeCount: 1,
      dayOffset: 1,
      startHour: 14,
      endHour: 17,
      status: 'APPROVED',
      approvedBy: member2.id,
      approvedAt: nowUtc,
      histories: [
        {
          actorId: member2.id,
          actorRole: 'REQUESTER',
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'APPROVED',
        },
      ],
    });

    // 어제: 반려된 예약 이력 샘플 (REJECTED)
    await insertBooking({
      facilityCode: 'DEMO-ROOM-EXEC',
      requesterId: member2.id,
      title: '외부 커뮤니티 소모임 대관 신청',
      purpose: '주간 외부 스터디 모임 장소 사용 요청',
      attendeeCount: 8,
      dayOffset: -1,
      startHour: 15,
      endHour: 17,
      status: 'REJECTED',
      rejectedBy: adminUser.id,
      rejectedAt: nowUtc,
      rejectReason: '임원 회의실은 내부 업무 및 고객사 미팅 전용으로 외부 소모임 대관이 불가합니다.',
      histories: [
        {
          actorId: member2.id,
          actorRole: 'REQUESTER',
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'PENDING',
        },
        {
          actorId: adminUser.id,
          actorRole: 'FACILITY_MANAGER',
          action: 'REJECTED',
          fromStatus: 'PENDING',
          toStatus: 'REJECTED',
          reason: '임원 회의실은 내부 업무 및 고객사 미팅 전용으로 외부 소모임 대관이 불가합니다.',
        },
      ],
    });

    // 어제: 취소된 예약 이력 샘플 (CANCELLED)
    await insertBooking({
      facilityCode: 'DEMO-ROOM-A',
      requesterId: member1.id,
      title: '팀 스프린트 회고 미팅',
      purpose: '2주차 스프린트 회고',
      attendeeCount: 12,
      dayOffset: -1,
      startHour: 11,
      endHour: 12,
      status: 'CANCELLED',
      cancelledBy: member1.id,
      cancelledAt: nowUtc,
      cancelReason: '재택근무 인원 증가로 화상 회의로 전환하여 예약을 취소합니다.',
      histories: [
        {
          actorId: member1.id,
          actorRole: 'REQUESTER',
          action: 'CREATED',
          fromStatus: null,
          toStatus: 'APPROVED',
        },
        {
          actorId: member1.id,
          actorRole: 'REQUESTER',
          action: 'CANCELLED',
          fromStatus: 'APPROVED',
          toStatus: 'CANCELLED',
          reason: '재택근무 인원 증가로 화상 회의로 전환하여 예약을 취소합니다.',
        },
      ],
    });

    console.log('');
    console.log('✅ 시설예약 데모 데이터 적재 완료!');
    console.log('   - 시설 그룹 3개: 회의실, 법인 차량, 공용 장비');
    console.log('   - 시설 6개: 즉시선점(3), 승인제(2), 점검중(1)');
    console.log('   - 예약 8건: 확정(APPROVED) 4건, 승인대기(PENDING) 2건, 반려(REJECTED) 1건, 취소(CANCELLED) 1건');
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('❌ 시드 실행 실패:', err.message || err);
  process.exit(1);
});
