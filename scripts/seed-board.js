#!/usr/bin/env node
'use strict';

/**
 * LEMail 사내 게시판(LEMail Board) 데모 데이터 시드 CLI
 *
 * 사용법:
 *   yarn board:seed              # 데모 게시판·권한·게시글·댓글·첨부·반응·읽음·신고 멱등 적재
 *   yarn board:seed:reset        # 기존 데모 게시판 삭제 후 재적재
 *   yarn board:seed:clean        # 기존 데모 게시판만 삭제
 *   node scripts/seed-board.js --dry-run
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const DEMO_SLUGS = ['demo-notice', 'demo-general', 'demo-qna', 'demo-anonymous'];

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

function mysqlDateTime(offsetHours = 0) {
  const d = new Date(Date.now() + offsetHours * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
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

// API 서버 재시작 전에도 시드 스크립트가 단독 실행될 수 있도록 멱등 DDL 보장
const BOARD_DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS \`boards\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`name\` VARCHAR(100) NOT NULL,
    \`slug\` VARCHAR(80) NULL,
    \`description\` TEXT NULL,
    \`board_type\` ENUM('notice', 'general', 'qna', 'anonymous') NOT NULL DEFAULT 'general',
    \`icon\` VARCHAR(64) NOT NULL DEFAULT 'clipboard-list',
    \`color\` VARCHAR(32) NOT NULL DEFAULT '#0071e3',
    \`allow_comments\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`allow_reactions\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`allow_attachments\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`allow_anonymous\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`require_read_receipt\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`prefixes_json\` TEXT NULL,
    \`sort_order\` INT NOT NULL DEFAULT 0,
    \`is_archived\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`created_by\` VARCHAR(36) NULL,
    \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE INDEX \`uq_boards_tenant_slug\` (\`tenant_id\`, \`slug\`),
    INDEX \`idx_boards_tenant_sort\` (\`tenant_id\`, \`is_archived\`, \`sort_order\`),
    CONSTRAINT \`fk_boards_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_boards_creator\` FOREIGN KEY (\`created_by\`) REFERENCES \`user\`(\`id\`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`board_permissions\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`board_id\` VARCHAR(36) NOT NULL,
    \`subject_type\` ENUM('tenant', 'department', 'user') NOT NULL,
    \`subject_id\` VARCHAR(36) NULL,
    \`include_sub_departments\` BOOLEAN NOT NULL DEFAULT TRUE,
    \`permission_level\` ENUM('read', 'write', 'manage') NOT NULL DEFAULT 'read',
    \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX \`idx_bp_board\` (\`board_id\`, \`subject_type\`),
    INDEX \`idx_bp_tenant_subject\` (\`tenant_id\`, \`subject_type\`, \`subject_id\`),
    CONSTRAINT \`fk_bp_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_bp_board\` FOREIGN KEY (\`board_id\`) REFERENCES \`boards\`(\`id\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`board_posts\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`board_id\` VARCHAR(36) NOT NULL,
    \`author_id\` VARCHAR(36) NOT NULL,
    \`is_anonymous\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`prefix\` VARCHAR(60) NULL,
    \`title\` VARCHAR(255) NOT NULL,
    \`content_html\` MEDIUMTEXT NOT NULL,
    \`content_text\` MEDIUMTEXT NULL,
    \`is_pinned\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`is_must_read\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`is_draft\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`is_blinded\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`blind_reason\` TEXT NULL,
    \`view_count\` INT UNSIGNED NOT NULL DEFAULT 0,
    \`comment_count\` INT UNSIGNED NOT NULL DEFAULT 0,
    \`reaction_count\` INT UNSIGNED NOT NULL DEFAULT 0,
    \`published_at\` TIMESTAMP NULL,
    \`deleted_at\` TIMESTAMP NULL,
    \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX \`idx_bpost_board_list\` (\`tenant_id\`, \`board_id\`, \`is_draft\`, \`deleted_at\`, \`is_pinned\`, \`published_at\`),
    INDEX \`idx_bpost_tenant_feed\` (\`tenant_id\`, \`is_draft\`, \`deleted_at\`, \`published_at\`),
    INDEX \`idx_bpost_author\` (\`tenant_id\`, \`author_id\`, \`is_draft\`, \`deleted_at\`),
    INDEX \`idx_bpost_must_read\` (\`tenant_id\`, \`is_must_read\`, \`is_draft\`, \`deleted_at\`),
    CONSTRAINT \`fk_bpost_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_bpost_board\` FOREIGN KEY (\`board_id\`) REFERENCES \`boards\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_bpost_author\` FOREIGN KEY (\`author_id\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`board_comments\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`post_id\` VARCHAR(36) NOT NULL,
    \`parent_id\` VARCHAR(36) NULL,
    \`author_id\` VARCHAR(36) NOT NULL,
    \`is_anonymous\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`content\` TEXT NOT NULL,
    \`is_blinded\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`blind_reason\` TEXT NULL,
    \`deleted_at\` TIMESTAMP NULL,
    \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX \`idx_bcmt_post\` (\`post_id\`, \`created_at\`),
    INDEX \`idx_bcmt_parent\` (\`parent_id\`),
    INDEX \`idx_bcmt_tenant\` (\`tenant_id\`, \`post_id\`),
    CONSTRAINT \`fk_bcmt_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_bcmt_post\` FOREIGN KEY (\`post_id\`) REFERENCES \`board_posts\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_bcmt_parent\` FOREIGN KEY (\`parent_id\`) REFERENCES \`board_comments\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_bcmt_author\` FOREIGN KEY (\`author_id\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`board_attachments\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`board_id\` VARCHAR(36) NOT NULL,
    \`post_id\` VARCHAR(36) NULL,
    \`uploader_id\` VARCHAR(36) NULL,
    \`filename\` VARCHAR(255) NOT NULL,
    \`content_type\` VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
    \`size_bytes\` BIGINT NOT NULL DEFAULT 0,
    \`storage_path\` VARCHAR(512) NOT NULL,
    \`is_inline\` BOOLEAN NOT NULL DEFAULT FALSE,
    \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX \`idx_batt_post\` (\`post_id\`),
    INDEX \`idx_batt_tenant_board\` (\`tenant_id\`, \`board_id\`),
    CONSTRAINT \`fk_batt_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_batt_board\` FOREIGN KEY (\`board_id\`) REFERENCES \`boards\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_batt_post\` FOREIGN KEY (\`post_id\`) REFERENCES \`board_posts\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_batt_uploader\` FOREIGN KEY (\`uploader_id\`) REFERENCES \`user\`(\`id\`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`board_reactions\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`post_id\` VARCHAR(36) NOT NULL,
    \`user_id\` VARCHAR(36) NOT NULL,
    \`emoji\` VARCHAR(32) NOT NULL DEFAULT 'like',
    \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE INDEX \`uq_breact_post_user_emoji\` (\`post_id\`, \`user_id\`, \`emoji\`),
    INDEX \`idx_breact_tenant_post\` (\`tenant_id\`, \`post_id\`),
    CONSTRAINT \`fk_breact_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_breact_post\` FOREIGN KEY (\`post_id\`) REFERENCES \`board_posts\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_breact_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`board_post_reads\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`post_id\` VARCHAR(36) NOT NULL,
    \`user_id\` VARCHAR(36) NOT NULL,
    \`read_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`last_read_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`acknowledged_at\` TIMESTAMP NULL,
    UNIQUE INDEX \`uq_bread_post_user\` (\`post_id\`, \`user_id\`),
    INDEX \`idx_bread_tenant_user\` (\`tenant_id\`, \`user_id\`, \`post_id\`),
    INDEX \`idx_bread_post_ack\` (\`post_id\`, \`acknowledged_at\`),
    CONSTRAINT \`fk_bread_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_bread_post\` FOREIGN KEY (\`post_id\`) REFERENCES \`board_posts\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_bread_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`board_bookmarks\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`post_id\` VARCHAR(36) NOT NULL,
    \`user_id\` VARCHAR(36) NOT NULL,
    \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE INDEX \`uq_bbmk_user_post\` (\`user_id\`, \`post_id\`),
    INDEX \`idx_bbmk_tenant_user\` (\`tenant_id\`, \`user_id\`, \`created_at\`),
    CONSTRAINT \`fk_bbmk_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_bbmk_post\` FOREIGN KEY (\`post_id\`) REFERENCES \`board_posts\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_bbmk_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
  `CREATE TABLE IF NOT EXISTS \`board_reports\` (
    \`id\` VARCHAR(36) PRIMARY KEY,
    \`tenant_id\` VARCHAR(36) NOT NULL,
    \`board_id\` VARCHAR(36) NOT NULL,
    \`post_id\` VARCHAR(36) NOT NULL,
    \`comment_id\` VARCHAR(36) NULL,
    \`reporter_id\` VARCHAR(36) NOT NULL,
    \`reason\` VARCHAR(100) NOT NULL,
    \`detail\` TEXT NULL,
    \`status\` ENUM('pending', 'blinded', 'dismissed', 'restored') NOT NULL DEFAULT 'pending',
    \`resolved_by\` VARCHAR(36) NULL,
    \`resolved_note\` TEXT NULL,
    \`resolved_at\` TIMESTAMP NULL,
    \`created_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX \`idx_brep_tenant_status\` (\`tenant_id\`, \`status\`, \`created_at\`),
    INDEX \`idx_brep_post\` (\`post_id\`),
    INDEX \`idx_brep_reporter\` (\`reporter_id\`, \`post_id\`, \`comment_id\`),
    CONSTRAINT \`fk_brep_tenant\` FOREIGN KEY (\`tenant_id\`) REFERENCES \`tenants\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_brep_board\` FOREIGN KEY (\`board_id\`) REFERENCES \`boards\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_brep_post\` FOREIGN KEY (\`post_id\`) REFERENCES \`board_posts\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_brep_comment\` FOREIGN KEY (\`comment_id\`) REFERENCES \`board_comments\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_brep_reporter\` FOREIGN KEY (\`reporter_id\`) REFERENCES \`user\`(\`id\`) ON DELETE CASCADE,
    CONSTRAINT \`fk_brep_resolver\` FOREIGN KEY (\`resolved_by\`) REFERENCES \`user\`(\`id\`) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`,
];

async function ensureBoardTables(conn) {
  for (const ddl of BOARD_DDL_STATEMENTS) {
    await conn.execute(ddl);
  }
}

async function cleanDemoBoards(conn, tenantId, dryRun) {
  const placeholders = DEMO_SLUGS.map(() => '?').join(', ');
  const [rows] = await conn.execute(
    `SELECT id, name, slug FROM boards WHERE tenant_id = ? AND slug IN (${placeholders})`,
    [tenantId, ...DEMO_SLUGS],
  );
  if (rows.length === 0) {
    console.log('  [-] 정리할 기존 데모 게시판이 없습니다.');
    return;
  }

  for (const b of rows) {
    console.log(`  [-] 데모 게시판 ${dryRun ? '삭제 예정' : '삭제'}: ${b.name} (${b.slug})`);
    if (dryRun) continue;

    const [atts] = await conn.execute(
      'SELECT storage_path, size_bytes FROM board_attachments WHERE board_id = ? AND tenant_id = ?',
      [b.id, tenantId],
    );
    let totalBytes = 0;
    let totalFiles = 0;
    for (const att of atts) {
      totalBytes += Number(att.size_bytes || 0);
      totalFiles += 1;
      try {
        if (att.storage_path && fs.existsSync(att.storage_path)) {
          fs.unlinkSync(att.storage_path);
        }
      } catch (_) {}
    }

    await conn.execute('DELETE FROM boards WHERE id = ? AND tenant_id = ?', [b.id, tenantId]);

    if (totalBytes > 0 || totalFiles > 0) {
      await conn.execute(
        `UPDATE tenant_service_storage
         SET used_bytes = GREATEST(0, used_bytes - ?), file_count = GREATEST(0, file_count - ?)
         WHERE tenant_id = ? AND service_code = 'board'`,
        [totalBytes, totalFiles, tenantId],
      );
      await conn.execute(
        `UPDATE tenant_usage_counters
         SET storage_used_bytes = GREATEST(0, storage_used_bytes - ?)
         WHERE tenant_id = ?`,
        [totalBytes, tenantId],
      );
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('사용법: node scripts/seed-board.js [--reset] [--clean] [--dry-run] [--tenant <id>]');
    return;
  }

  const conn = await createConnection();
  try {
    console.log('============================================================');
    console.log(' LEMail 사내 게시판 데모 데이터 시드 CLI');
    console.log('============================================================');

    if (!opts.dryRun) {
      await ensureBoardTables(conn);
    }

    const tenantId = opts.tenant || DEFAULT_TENANT_ID;
    const [userRows] = await conn.execute(
      `SELECT id, name, email, role, department_id
       FROM user
       WHERE tenant_id = ? AND is_active = TRUE
       ORDER BY FIELD(role, 'SYSTEM_ADMIN', 'TENANT_ADMIN', 'PLATFORM_ADMIN', 'USER'), created_at ASC`,
      [tenantId],
    );
    if (userRows.length === 0) {
      throw new Error(`테넌트(${tenantId})에 활성 사용자가 없습니다.`);
    }

    const adminUser = userRows[0];
    const member1 = userRows[1] || adminUser;
    const member2 = userRows[2] || member1;

    const [deptRows] = await conn.execute(
      'SELECT id, name FROM department WHERE is_active = TRUE ORDER BY depth ASC, sort_order ASC LIMIT 3',
    );
    const firstDept = deptRows[0] || null;
    const secondDept = deptRows[1] || firstDept;

    if (opts.clean || opts.reset) {
      await cleanDemoBoards(conn, tenantId, opts.dryRun);
      if (opts.clean) {
        console.log(' 완료: 데모 게시판 데이터 정리가 끝났습니다.');
        return;
      }
    }

    const attachmentBase = path.resolve(
      ROOT_DIR,
      process.env.ATTACHMENT_STORAGE_PATH || './mail-attachments',
    );

    const boardSpecs = [
      {
        slug: 'demo-notice',
        name: '전사 공지사항',
        description: '전사 공식 공지, 보안 안내 및 필독 정책을 공유하는 공지 게시판입니다.',
        boardType: 'notice',
        color: '#e11d48',
        prefixes: ['전사', '인사', '보안', 'IT'],
        allowComments: true,
        allowReactions: true,
        allowAttachments: true,
        allowAnonymous: false,
        requireReadReceipt: true,
        sortOrder: 0,
        permissions: [
          { subjectType: 'tenant', subjectId: null, includeSub: false, level: 'read' },
          { subjectType: 'user', subjectId: adminUser.id, includeSub: false, level: 'manage' },
        ],
      },
      {
        slug: 'demo-general',
        name: '자유·업무 공유',
        description: '팀 간 업무 노하우, 자료실, 사내 소식을 자유롭게 나누는 게시판입니다.',
        boardType: 'general',
        color: '#0071e3',
        prefixes: ['업무공유', '자료실', '팁', '소식'],
        allowComments: true,
        allowReactions: true,
        allowAttachments: true,
        allowAnonymous: false,
        requireReadReceipt: false,
        sortOrder: 1,
        permissions: [
          { subjectType: 'tenant', subjectId: null, includeSub: false, level: 'write' },
          ...(firstDept
            ? [{ subjectType: 'department', subjectId: firstDept.id, includeSub: true, level: 'manage' }]
            : []),
        ],
      },
      {
        slug: 'demo-qna',
        name: 'IT·총무 Q&A',
        description: '사내 IT 장비, 계정, 총무·복지 관련 문의를 남기는 질의응답 게시판입니다.',
        boardType: 'qna',
        color: '#10b981',
        prefixes: ['미답변', '답변완료', 'IT', '총무'],
        allowComments: true,
        allowReactions: true,
        allowAttachments: true,
        allowAnonymous: false,
        requireReadReceipt: false,
        sortOrder: 2,
        permissions: [
          { subjectType: 'tenant', subjectId: null, includeSub: false, level: 'write' },
          ...(secondDept
            ? [{ subjectType: 'department', subjectId: secondDept.id, includeSub: true, level: 'manage' }]
            : []),
        ],
      },
      {
        slug: 'demo-anonymous',
        name: '사내 익명 소통함',
        description: '익명으로 건의사항·칭찬·고충을 자유롭게 나눌 수 있는 게시판입니다.',
        boardType: 'anonymous',
        color: '#8b5cf6',
        prefixes: ['건의', '칭찬', '고충'],
        allowComments: true,
        allowReactions: true,
        allowAttachments: false,
        allowAnonymous: true,
        requireReadReceipt: false,
        sortOrder: 3,
        permissions: [
          { subjectType: 'tenant', subjectId: null, includeSub: false, level: 'write' },
        ],
      },
    ];

    const boardIds = {};
    let createdBoards = 0;

    for (const spec of boardSpecs) {
      const [existing] = await conn.execute(
        'SELECT id FROM boards WHERE tenant_id = ? AND slug = ? LIMIT 1',
        [tenantId, spec.slug],
      );
      if (existing.length > 0) {
        boardIds[spec.slug] = existing[0].id;
        console.log(`  [=] 기존 게시판 유지: ${spec.name} (${spec.slug})`);
        continue;
      }

      const id = uuid();
      boardIds[spec.slug] = id;
      createdBoards++;
      console.log(`  [+] 게시판 ${opts.dryRun ? '생성 예정' : '생성'}: ${spec.name} (${spec.boardType})`);
      if (opts.dryRun) continue;

      await conn.execute(
        `INSERT INTO boards (
          id, tenant_id, name, slug, description, board_type, icon, color,
          allow_comments, allow_reactions, allow_attachments, allow_anonymous,
          require_read_receipt, prefixes_json, sort_order, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, 'clipboard-list', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          tenantId,
          spec.name,
          spec.slug,
          spec.description,
          spec.boardType,
          spec.color,
          spec.allowComments,
          spec.allowReactions,
          spec.allowAttachments,
          spec.allowAnonymous,
          spec.requireReadReceipt,
          JSON.stringify(spec.prefixes),
          spec.sortOrder,
          adminUser.id,
        ],
      );

      for (const perm of spec.permissions) {
        await conn.execute(
          `INSERT INTO board_permissions (
            id, tenant_id, board_id, subject_type, subject_id, include_sub_departments, permission_level
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [uuid(), tenantId, id, perm.subjectType, perm.subjectId, perm.includeSub, perm.level],
        );
      }
    }

    if (opts.dryRun) {
      console.log(' [dry-run] 실제 DB 변경 없이 종료합니다.');
      return;
    }

    if (createdBoards === 0) {
      console.log(' 이미 데모 게시판이 존재합니다. 재적재하려면 yarn board:seed:reset 을 실행하세요.');
      return;
    }

    // 게시글 시드 헬퍼
    async function insertPost(p) {
      const id = uuid();
      const publishedAt = p.isDraft ? null : mysqlDateTime(p.offsetHours || -2);
      const plain = p.contentHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      await conn.execute(
        `INSERT INTO board_posts (
          id, tenant_id, board_id, author_id, is_anonymous, prefix, title,
          content_html, content_text, is_pinned, is_must_read, is_draft,
          view_count, comment_count, reaction_count, published_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
        [
          id,
          tenantId,
          boardIds[p.boardSlug],
          p.authorId,
          Boolean(p.isAnonymous),
          p.prefix || null,
          p.title,
          p.contentHtml,
          plain,
          Boolean(p.isPinned),
          Boolean(p.isMustRead),
          Boolean(p.isDraft),
          p.initialViews || 0,
          publishedAt,
        ],
      );
      return id;
    }

    // 1. 전사 공지사항 — 미확인 필독 공지 + 첨부파일
    const noticeMustReadId = await insertPost({
      boardSlug: 'demo-notice',
      authorId: adminUser.id,
      prefix: '전사',
      title: '[필독] 2026년 사내 정보보안 수칙 및 LEMail 사내 게시판 오픈 안내',
      contentHtml:
        '<h3>안녕하세요, 임직원 여러분.</h3><p>업무 데스크(Desk) 내에 <strong>사내 게시판 서비스</strong>가 정식 오픈되었습니다.</p><ul><li>전사 공지 및 필독 확인 기능 지원</li><li>부서·개별 사용자 단위 세분화된 권한 관리</li><li>1인 1회 유일 조회수 및 필독 읽음 현황 확인</li><li>첨부파일 드래그앤드롭 업로드 및 테넌트 통합 스토리지 연동</li></ul><p>첨부된 <strong>사내 게시판 이용 가이드</strong>를 확인하신 뒤 상단의 <strong>필독 내용 확인 완료</strong> 버튼을 눌러 주세요.</p>',
      isPinned: true,
      isMustRead: true,
      offsetHours: -5,
    });

    // 샘플 첨부파일 생성 및 스토리지 용량 반영
    const attId = uuid();
    const attFilename = 'LEMail_사내게시판_이용가이드.txt';
    const attBody = Buffer.from(
      'LEMail 사내 게시판 이용 가이드\n\n1. 좌측 사이드바의 [게시판] 메뉴에서 접근 가능한 게시판을 확인할 수 있습니다.\n2. 필독 공지는 열람 후 [필독 내용 확인 완료] 버튼을 클릭해 주세요.\n3. 문의사항은 [IT·총무 Q&A] 게시판에 남겨 주시기 바랍니다.\n',
      'utf8',
    );
    const relKey = `tenants/${tenantId}/board/${boardIds['demo-notice']}/${attId}_${attFilename}`;
    const fullPath = path.join(attachmentBase, relKey);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, attBody);

    await conn.execute(
      `INSERT INTO board_attachments (
        id, tenant_id, board_id, post_id, uploader_id, filename, content_type, size_bytes, storage_path, is_inline
      ) VALUES (?, ?, ?, ?, ?, ?, 'text/plain; charset=utf-8', ?, ?, FALSE)`,
      [attId, tenantId, boardIds['demo-notice'], noticeMustReadId, adminUser.id, attFilename, attBody.length, fullPath],
    );
    await conn.execute(
      `INSERT INTO tenant_service_storage (tenant_id, service_code, used_bytes, file_count)
       VALUES (?, 'board', ?, 1)
       ON DUPLICATE KEY UPDATE used_bytes = used_bytes + VALUES(used_bytes), file_count = file_count + 1`,
      [tenantId, attBody.length],
    );
    await conn.execute(
      `INSERT INTO tenant_usage_counters (tenant_id, storage_used_bytes)
       VALUES (?, ?)
       ON DUPLICATE KEY UPDATE storage_used_bytes = storage_used_bytes + VALUES(storage_used_bytes)`,
      [tenantId, attBody.length],
    );

    // 2. 전사 공지사항 — 일반 상단 고정 공지
    const noticeGeneralId = await insertPost({
      boardSlug: 'demo-notice',
      authorId: adminUser.id,
      prefix: '인사',
      title: '연말 정기 휴무 및 비상 연락망 안내',
      contentHtml:
        '<p>연말 정기 휴무 일정과 긴급 장애 대응 비상 연락망을 공유드립니다.</p><ul><li>휴무 기간: 12월 31일(목) ~ 1월 1일(금)</li><li>긴급 장애 접수: 사내 IT 헬프데스크 비상 채널</li></ul>',
      isPinned: true,
      isMustRead: false,
      offsetHours: -24,
    });

    // 3. 자유·업무 공유 — 리치 게시글 + 댓글/대댓글 + 좋아요 + 북마크
    const generalPostId = await insertPost({
      boardSlug: 'demo-general',
      authorId: member1.id,
      prefix: '업무공유',
      title: '업무 데스크 칸반 + 사내 게시판 활용 팁 공유합니다',
      contentHtml:
        '<h3>협업 생산성을 높이는 3가지 방법</h3><ol><li><strong>필독 공지 활용</strong>: 팀 내 중요 변경사항은 필독으로 올려 확인 현황을 추적하세요.</li><li><strong>말머리 필터</strong>: 말머리를 지정하면 자료실 검색이 훨씬 빨라집니다.</li><li><strong>AI 3줄 요약</strong>: 긴 공지글은 상단 AI 요약 버튼으로 핵심만 빠르게 파악할 수 있습니다.</li></ol>',
      offsetHours: -12,
    });

    // 4. 자유·업무 공유 — 임시저장 게시글 (관리자 계정 임시저장함 테스트용)
    await insertPost({
      boardSlug: 'demo-general',
      authorId: adminUser.id,
      prefix: '자료실',
      title: '[임시저장] 2027년 1분기 워크숍 기획 초안',
      contentHtml: '<p>장소 후보와 세부 프로그램을 정리 중입니다...</p>',
      isDraft: true,
      offsetHours: -1,
    });

    // 5. IT·총무 Q&A — 질문글 + 답변 대댓글
    const qnaPostId = await insertPost({
      boardSlug: 'demo-qna',
      authorId: member2.id,
      prefix: '답변완료',
      title: '신규 입사자 사내 Wi-Fi 및 VPN 인증서 발급 절차가 궁금합니다',
      contentHtml:
        '<p>다음 주 입사 예정인 신규 팀원분의 사내 Wi-Fi 및 VPN 계정 발급은 어느 시점에 요청하면 될까요?</p>',
      offsetHours: -18,
    });

    // 6. 사내 익명 소통함 — 익명 게시글 + 익명 댓글 + 신고 대기 1건 (콘솔 신고·숨김 테스트용)
    const anonPostId = await insertPost({
      boardSlug: 'demo-anonymous',
      authorId: member1.id,
      isAnonymous: true,
      prefix: '건의',
      title: '사내 휴게실 커피 머신 원두 종류를 추가해 주실 수 있을까요?',
      contentHtml:
        '<p>디카페인 원두 옵션이 추가되면 오후 시간대에도 부담 없이 이용할 수 있을 것 같습니다. 검토 부탁드립니다!</p>',
      offsetHours: -8,
    });

    const anonReportPostId = await insertPost({
      boardSlug: 'demo-anonymous',
      authorId: member2.id,
      isAnonymous: true,
      prefix: '고충',
      title: '[데모 신고 테스트] 외부 광고성 링크 테스트 게시물',
      contentHtml:
        '<p>이 게시물은 관리자 콘솔(/boards &gt; 신고·숨김 관리 탭)에서 블라인드 및 복구 기능을 테스트하기 위한 데모 게시물입니다.</p>',
      offsetHours: -4,
    });

    // 댓글 및 2단계 대댓글 시드
    const rootCmt1 = uuid();
    await conn.execute(
      `INSERT INTO board_comments (id, tenant_id, post_id, parent_id, author_id, is_anonymous, content)
       VALUES (?, ?, ?, NULL, ?, FALSE, ?)`,
      [rootCmt1, tenantId, generalPostId, adminUser.id, '좋은 팁 공유 감사합니다! 말머리 활용이 특히 유용하네요.'],
    );
    await conn.execute(
      `INSERT INTO board_comments (id, tenant_id, post_id, parent_id, author_id, is_anonymous, content)
       VALUES (?, ?, ?, ?, ?, FALSE, ?)`,
      [uuid(), tenantId, generalPostId, rootCmt1, member1.id, '네, 앞으로 자료실 말머리도 주기적으로 정리하겠습니다!'],
    );

    const qnaCmt = uuid();
    await conn.execute(
      `INSERT INTO board_comments (id, tenant_id, post_id, parent_id, author_id, is_anonymous, content)
       VALUES (?, ?, ?, NULL, ?, FALSE, ?)`,
      [qnaCmt, tenantId, qnaPostId, adminUser.id, '입사 3영업일 전까지 조직 계정이 생성되면 IT팀에서 자동 발급하여 메일로 안내해 드립니다.'],
    );

    const anonCmt = uuid();
    await conn.execute(
      `INSERT INTO board_comments (id, tenant_id, post_id, parent_id, author_id, is_anonymous, content)
       VALUES (?, ?, ?, NULL, ?, TRUE, ?)`,
      [anonCmt, tenantId, anonPostId, member2.id, '저도 디카페인 옵션 적극 찬성합니다!'],
    );

    // comment_count 동기화
    for (const pid of [generalPostId, qnaPostId, anonPostId]) {
      await conn.execute(
        `UPDATE board_posts SET comment_count = (SELECT COUNT(*) FROM board_comments WHERE post_id = ? AND deleted_at IS NULL) WHERE id = ?`,
        [pid, pid],
      );
    }

    // 반응(좋아요) & 북마크 시드
    for (const [pid, uid] of [
      [noticeMustReadId, member1.id],
      [generalPostId, adminUser.id],
      [generalPostId, member2.id],
      [anonPostId, adminUser.id],
    ]) {
      await conn.execute(
        `INSERT IGNORE INTO board_reactions (id, tenant_id, post_id, user_id, emoji) VALUES (?, ?, ?, ?, 'like')`,
        [uuid(), tenantId, pid, uid],
      );
      await conn.execute(
        `UPDATE board_posts SET reaction_count = (SELECT COUNT(*) FROM board_reactions WHERE post_id = ?) WHERE id = ?`,
        [pid, pid],
      );
    }

    await conn.execute(
      `INSERT IGNORE INTO board_bookmarks (id, tenant_id, post_id, user_id) VALUES (?, ?, ?, ?)`,
      [uuid(), tenantId, noticeMustReadId, adminUser.id],
    );
    await conn.execute(
      `INSERT IGNORE INTO board_bookmarks (id, tenant_id, post_id, user_id) VALUES (?, ?, ?, ?)`,
      [uuid(), tenantId, generalPostId, adminUser.id],
    );

    // 읽음 기록(1인 1회) 시드 — member1은 필독 확인 완료, adminUser는 미확인 상태로 두어 필독 배너 체험 가능
    if (member1.id !== adminUser.id) {
      await conn.execute(
        `INSERT IGNORE INTO board_post_reads (id, tenant_id, post_id, user_id, acknowledged_at)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [uuid(), tenantId, noticeMustReadId, member1.id],
      );
      await conn.execute(
        'UPDATE board_posts SET view_count = (SELECT COUNT(*) FROM board_post_reads WHERE post_id = ?) WHERE id = ?',
        [noticeMustReadId, noticeMustReadId],
      );
    }
    await conn.execute(
      `INSERT IGNORE INTO board_post_reads (id, tenant_id, post_id, user_id) VALUES (?, ?, ?, ?)`,
      [uuid(), tenantId, noticeGeneralId, adminUser.id],
    );
    await conn.execute(
      'UPDATE board_posts SET view_count = (SELECT COUNT(*) FROM board_post_reads WHERE post_id = ?) WHERE id = ?',
      [noticeGeneralId, noticeGeneralId],
    );

    // 신고 대기 1건 시드 (콘솔 /boards > 신고·숨김 관리 탭 테스트용)
    await conn.execute(
      `INSERT INTO board_reports (id, tenant_id, board_id, post_id, reporter_id, reason, detail, status)
       VALUES (?, ?, ?, ?, ?, '스팸·광고성 게시물', '데모 블라인드 처리 테스트용 신고입니다.', 'pending')`,
      [uuid(), tenantId, boardIds['demo-anonymous'], anonReportPostId, member1.id],
    );

    console.log('');
    console.log('✅ 사내 게시판 데모 데이터 적재 완료!');
    console.log('   - 게시판 4개: 전사 공지사항, 자유·업무 공유, IT·총무 Q&A, 사내 익명 소통함');
    console.log('   - 게시글 7건: 필독 공지(첨부 포함), 상단 고정 공지, 업무공유, 임시저장, Q&A, 익명 2건');
    console.log('   - 댓글/대댓글 4건, 좋아요 4건, 북마크 2건, 신고 대기 1건');
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('❌ 시드 실행 실패:', err.message || err);
  process.exit(1);
});
