#!/usr/bin/env node
'use strict';

/**
 * LEMail Desk 칸반 프로젝트 및 예제 데이터 시드 CLI
 *
 * 사용법:
 *   yarn desk:seed                       # 기본 데이터셋(scripts/data/kanban-seed.json) 멱등 적재
 *   yarn desk:seed -- --reset            # 기존 시드 프로젝트 삭제 후 재적재
 *   yarn desk:seed -- --clean            # 기존 시드 프로젝트만 삭제
 *   yarn desk:seed -- --clean --clean-users # 시드 프로젝트 + 데모 팀원 계정까지 삭제
 *   yarn desk:seed -- --file ./my.json   # 커스텀 JSON 프로젝트 파일 적재
 *   yarn desk:seed -- --email user@dom   # 특정 소유자 계정 지정
 *   yarn desk:seed -- --tenant <id>      # 특정 테넌트 ID 지정
 *   yarn desk:seed -- --dry-run          # DB 변경 없이 계획만 출력
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dotenv = require('dotenv');
const mysql = require('mysql2/promise');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_SEED_FILE = path.join(__dirname, 'data', 'kanban-seed.json');
const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

function parseArgs(argv) {
  const opts = {
    file: DEFAULT_SEED_FILE,
    reset: false,
    clean: false,
    cleanUsers: false,
    dryRun: false,
    email: null,
    tenant: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--reset') {
      opts.reset = true;
    } else if (arg === '--clean') {
      opts.clean = true;
    } else if (arg === '--clean-users') {
      opts.cleanUsers = true;
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--file' || arg === '-f') {
      const next = argv[++i];
      if (!next) throw new Error('--file 옵션에 파일 경로를 지정해 주세요.');
      opts.file = path.resolve(process.cwd(), next);
    } else if (arg.startsWith('--file=')) {
      opts.file = path.resolve(process.cwd(), arg.slice('--file='.length));
    } else if (arg === '--email' || arg === '-e') {
      const next = argv[++i];
      if (!next) throw new Error('--email 옵션에 이메일 주소를 지정해 주세요.');
      opts.email = next.trim().toLowerCase();
    } else if (arg.startsWith('--email=')) {
      opts.email = arg.slice('--email='.length).trim().toLowerCase();
    } else if (arg === '--tenant' || arg === '-t') {
      const next = argv[++i];
      if (!next) throw new Error('--tenant 옵션에 테넌트 ID를 지정해 주세요.');
      opts.tenant = next.trim();
    } else if (arg.startsWith('--tenant=')) {
      opts.tenant = arg.slice('--tenant='.length).trim();
    } else if (arg === '--') {
      continue;
    } else {
      throw new Error(`알 수 없는 옵션입니다: ${arg} (--help 로 사용법 확인)`);
    }
  }

  return opts;
}

function printHelp() {
  console.log(`
LEMail Desk 칸반 시드 CLI (scripts/seed-kanban.js)

사용법:
  node scripts/seed-kanban.js [옵션]
  yarn desk:seed [-- 옵션]

옵션:
  -f, --file <path>     시드 JSON 파일 경로 (기본: scripts/data/kanban-seed.json)
  -e, --email <email>   프로젝트 소유자 이메일 (기본: .env DEFAULT_ADMIN_EMAIL)
  -t, --tenant <id>     대상 테넌트 ID (기본: 소유자 테넌트 또는 기본 테넌트)
      --reset           JSON에 정의된 프로젝트가 이미 있으면 삭제 후 재등록
      --clean           JSON에 정의된 프로젝트만 삭제 (등록 안 함)
      --clean-users     --clean / --reset 시 demoUsers 계정도 함께 삭제
      --dry-run         DB 변경 없이 실행 계획만 미리 출력
  -h, --help            도움말 출력
`);
}

function uuid() {
  return crypto.randomUUID();
}

function formatMysqlDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatMysqlDateTime(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

function offsetDate(daysOffset, baseDate = new Date()) {
  const d = new Date(baseDate.getTime());
  d.setDate(d.getDate() + daysOffset);
  return d;
}

function resolveDateField(absoluteVal, offsetDays, baseDate) {
  if (absoluteVal) return absoluteVal;
  if (typeof offsetDays === 'number' && !Number.isNaN(offsetDays)) {
    return formatMysqlDate(offsetDate(offsetDays, baseDate));
  }
  return null;
}

function resolveDateTimeField(absoluteVal, offsetDays, baseDate) {
  if (absoluteVal) return absoluteVal;
  if (typeof offsetDays === 'number' && !Number.isNaN(offsetDays)) {
    return formatMysqlDateTime(offsetDate(offsetDays, baseDate));
  }
  return null;
}

function loadSeedData(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`시드 데이터 파일을 찾을 수 없습니다: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed.projects) || parsed.projects.length === 0) {
    throw new Error('시드 JSON에 하나 이상의 projects 항목이 필요합니다.');
  }
  for (const proj of parsed.projects) {
    if (!proj.projectKey || !proj.name) {
      throw new Error('각 프로젝트에는 projectKey와 name이 필수입니다.');
    }
    const key = String(proj.projectKey).trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]{0,4}$/.test(key)) {
      throw new Error(
        `잘못된 projectKey '${proj.projectKey}': 영문 대문자로 시작하는 1~5자리 영숫자여야 합니다.`,
      );
    }
    proj.projectKey = key;
  }
  return parsed;
}

async function createConnection() {
  const host = process.env.DB_HOST || '127.0.0.1';
  const port = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USERNAME || process.env.DB_USER || 'lemail';
  const password = process.env.DB_PASSWORD || '';
  const database = process.env.DB_DATABASE || process.env.DB_NAME || 'lemaildb';

  return mysql.createConnection({
    host,
    port,
    user,
    password,
    database,
    charset: 'utf8mb4',
    multipleStatements: false,
  });
}

async function resolveOwnerAndTenant(conn, opts) {
  const targetEmail = opts.email || (process.env.DEFAULT_ADMIN_EMAIL || '').trim().toLowerCase();
  let owner = null;

  if (targetEmail) {
    const [rows] = await conn.execute(
      'SELECT `id`, `tenant_id`, `email`, `name`, `password_hash`, `department_id` FROM `user` WHERE `email` = ? LIMIT 1',
      [targetEmail],
    );
    if (rows.length > 0) owner = rows[0];
  }

  if (!owner && opts.email) {
    throw new Error(`지정한 소유자 계정을 DB에서 찾을 수 없습니다: ${opts.email}`);
  }

  if (!owner) {
    const tenantFilter = opts.tenant || DEFAULT_TENANT_ID;
    const [rows] = await conn.execute(
      "SELECT `id`, `tenant_id`, `email`, `name`, `password_hash`, `department_id` FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE ORDER BY FIELD(`role`, 'SYSTEM_ADMIN', 'TENANT_ADMIN', 'USER', 'PLATFORM_ADMIN'), `created_at` ASC LIMIT 1",
      [tenantFilter],
    );
    if (rows.length > 0) owner = rows[0];
  }

  if (!owner) {
    throw new Error(
      '활성 사용자를 DB에서 찾을 수 없습니다. API 서버를 한 번 기동해 기본 관리자를 초기화하거나 --email 옵션을 지정해 주세요.',
    );
  }

  const tenantId = opts.tenant || owner.tenant_id || DEFAULT_TENANT_ID;
  return { owner, tenantId };
}

async function resolveDefaultDomain(conn, tenantId, ownerEmail) {
  const [rows] = await conn.execute(
    'SELECT `name` FROM `domain` WHERE `tenant_id` = ? AND `is_active` = TRUE ORDER BY `is_default` DESC, `created_at` ASC LIMIT 1',
    [tenantId],
  );
  if (rows.length > 0 && rows[0].name) return rows[0].name;
  const parts = String(ownerEmail || '').split('@');
  return parts[1] || 'lineedge.life';
}

async function ensureDepartment(conn, owner, seedData, needsDepartment, dryRun) {
  if (!needsDepartment) return owner.department_id || null;
  if (owner.department_id) return owner.department_id;

  const demoDept = seedData.demoDepartment || {
    code: 'DEPT-DESK-DEMO',
    name: '제품·마케팅본부',
  };

  const [existingByCode] = await conn.execute(
    'SELECT `id` FROM `department` WHERE `code` = ? LIMIT 1',
    [demoDept.code],
  );
  if (existingByCode.length > 0) {
    const deptId = existingByCode[0].id;
    if (!dryRun) {
      await conn.execute('UPDATE `user` SET `department_id` = ? WHERE `id` = ? AND `department_id` IS NULL', [
        deptId,
        owner.id,
      ]);
    }
    return deptId;
  }

  const [anyDept] = await conn.execute(
    'SELECT `id` FROM `department` WHERE `is_active` = TRUE ORDER BY `depth` ASC, `sort_order` ASC LIMIT 1',
  );
  if (anyDept.length > 0) {
    const deptId = anyDept[0].id;
    if (!dryRun) {
      await conn.execute('UPDATE `user` SET `department_id` = ? WHERE `id` = ? AND `department_id` IS NULL', [
        deptId,
        owner.id,
      ]);
    }
    return deptId;
  }

  const newDeptId = uuid();
  if (!dryRun) {
    await conn.execute(
      "INSERT INTO `department` (`id`, `code`, `name`, `depth`, `path`, `sort_order`, `source`, `is_active`, `is_root`) VALUES (?, ?, ?, 0, ?, 0, 'LOCAL', TRUE, TRUE)",
      [newDeptId, demoDept.code, demoDept.name, `/${demoDept.name}`],
    );
    await conn.execute('UPDATE `user` SET `department_id` = ? WHERE `id` = ? AND `department_id` IS NULL', [
      newDeptId,
      owner.id,
    ]);
  }
  console.log(`  [+] 데모 부서 생성: ${demoDept.name} (${demoDept.code})`);
  return newDeptId;
}

async function resolveUserAliases(conn, tenantId, owner, domain, departmentId, demoUsersSpec, dryRun) {
  const aliasMap = new Map();
  aliasMap.set('owner', owner);

  const specs = Array.isArray(demoUsersSpec) ? demoUsersSpec : [];
  if (specs.length === 0) return { aliasMap, createdUsers: [] };

  // 기존 활성 사용자(소유자 제외) 목록 조회
  const [existingOthers] = await conn.execute(
    "SELECT `id`, `tenant_id`, `email`, `name`, `department_id` FROM `user` WHERE `tenant_id` = ? AND `id` <> ? AND `is_active` = TRUE AND `role` <> 'PLATFORM_ADMIN' ORDER BY `created_at` ASC",
    [tenantId, owner.id],
  );

  const usedIds = new Set([owner.id]);
  const createdUsers = [];

  for (const spec of specs) {
    const alias = spec.alias || spec.emailLocal || spec.email;
    const email = (spec.email || `${spec.emailLocal}@${domain}`).trim().toLowerCase();

    // 1) 해당 데모 이메일 계정이 이미 존재하면 재사용
    const [exactRows] = await conn.execute(
      'SELECT `id`, `tenant_id`, `email`, `name`, `department_id` FROM `user` WHERE `email` = ? LIMIT 1',
      [email],
    );
    if (exactRows.length > 0) {
      aliasMap.set(alias, exactRows[0]);
      usedIds.add(exactRows[0].id);
      continue;
    }

    // 2) 테넌트에 아직 매핑되지 않은 기존 활성 사용자가 있으면 재사용
    const reusable = existingOthers.find((u) => !usedIds.has(u.id));
    if (reusable) {
      aliasMap.set(alias, reusable);
      usedIds.add(reusable.id);
      continue;
    }

    // 3) 기존 사용자가 부족하면 데모 팀원 계정 생성 (비밀번호 해시는 소유자 계정과 동일하게 설정)
    const newUserId = uuid();
    const userObj = {
      id: newUserId,
      tenant_id: tenantId,
      email,
      name: spec.name || alias,
      department_id: departmentId || null,
    };

    if (!dryRun) {
      await conn.execute(
        "INSERT INTO `user` (`id`, `tenant_id`, `email`, `password_hash`, `name`, `role`, `is_active`, `mailbox_quota_mb`, `department_id`, `position`, `job_title`) VALUES (?, ?, ?, ?, ?, ?, TRUE, 512, ?, ?, ?)",
        [
          newUserId,
          tenantId,
          email,
          owner.password_hash,
          userObj.name,
          spec.role || 'USER',
          departmentId || null,
          spec.position || null,
          spec.jobTitle || null,
        ],
      );
      await conn.execute(
        'INSERT IGNORE INTO `mailbox` (`id`, `tenant_id`, `email`, `domain`, `is_active`) VALUES (?, ?, ?, ?, TRUE)',
        [uuid(), tenantId, email, domain],
      );
    }

    aliasMap.set(alias, userObj);
    usedIds.add(newUserId);
    createdUsers.push(userObj);
  }

  return { aliasMap, createdUsers };
}

function getUserByAlias(aliasMap, alias, fallbackOwner) {
  if (!alias) return fallbackOwner;
  return aliasMap.get(alias) || fallbackOwner;
}

async function deleteProjectByKey(conn, tenantId, projectKey, dryRun) {
  const [rows] = await conn.execute(
    'SELECT `id`, `name` FROM `desk_projects` WHERE `tenant_id` = ? AND `project_key` = ? LIMIT 1',
    [tenantId, projectKey],
  );
  if (rows.length === 0) return null;

  const proj = rows[0];
  if (!dryRun) {
    // fk_dt_lane ON DELETE RESTRICT 제약으로 인해 desk_tasks를 먼저 삭제
    await conn.execute('DELETE FROM `desk_pins` WHERE `project_id` = ?', [proj.id]);
    await conn.execute('DELETE FROM `desk_tasks` WHERE `project_id` = ?', [proj.id]);
    await conn.execute('DELETE FROM `desk_projects` WHERE `id` = ?', [proj.id]);
  }
  return proj;
}

async function cleanDemoUsers(conn, tenantId, domain, demoUsersSpec, dryRun) {
  const specs = Array.isArray(demoUsersSpec) ? demoUsersSpec : [];
  let deleted = 0;
  for (const spec of specs) {
    const email = (spec.email || `${spec.emailLocal}@${domain}`).trim().toLowerCase();
    const [rows] = await conn.execute(
      'SELECT `id`, `name` FROM `user` WHERE `tenant_id` = ? AND `email` = ? LIMIT 1',
      [tenantId, email],
    );
    if (rows.length === 0) continue;
    if (!dryRun) {
      await conn.execute('DELETE FROM `mailbox` WHERE `tenant_id` = ? AND `email` = ?', [tenantId, email]);
      await conn.execute('DELETE FROM `user` WHERE `id` = ?', [rows[0].id]);
    }
    console.log(`  [-] 데모 사용자 삭제: ${rows[0].name} <${email}>`);
    deleted++;
  }
  return deleted;
}

async function seedProject(conn, { tenantId, owner, departmentId, aliasMap, projSpec, baseDate, dryRun }) {
  const [existing] = await conn.execute(
    'SELECT `id` FROM `desk_projects` WHERE `tenant_id` = ? AND `project_key` = ? LIMIT 1',
    [tenantId, projSpec.projectKey],
  );
  if (existing.length > 0) {
    return { status: 'skipped', projectKey: projSpec.projectKey, name: projSpec.name };
  }

  const tasksSpec = Array.isArray(projSpec.tasks) ? projSpec.tasks : [];
  const projectId = uuid();
  const visibility = ['private', 'department', 'tenant'].includes(projSpec.visibility)
    ? projSpec.visibility
    : 'private';
  const projDeptId = visibility === 'department' ? departmentId || null : null;
  const createdAt =
    resolveDateTimeField(projSpec.createdAt, projSpec.createdAtOffsetDays, baseDate) ||
    formatMysqlDateTime(baseDate);
  const themeColorsJson = Array.isArray(projSpec.themeColors)
    ? JSON.stringify(projSpec.themeColors)
    : null;

  if (dryRun) {
    const relationsSpec = Array.isArray(projSpec.relations) ? projSpec.relations : [];
    return {
      status: 'would-create',
      projectKey: projSpec.projectKey,
      name: projSpec.name,
      taskCount: tasksSpec.length,
      relationCount: relationsSpec.length,
    };
  }

  // 1. desk_projects
  await conn.execute(
    'INSERT INTO `desk_projects` (`id`, `tenant_id`, `name`, `project_key`, `notes`, `visibility`, `department_id`, `owner_id`, `next_number`, `icon`, `color`, `theme_colors`, `theme_mode`, `theme_intensity`, `theme_grain`, `archived`, `sort_order`, `created_at`, `updated_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, ?, ?, ?)',
    [
      projectId,
      tenantId,
      projSpec.name,
      projSpec.projectKey,
      projSpec.notes || '',
      visibility,
      projDeptId,
      owner.id,
      tasksSpec.length + 1,
      projSpec.icon || 'folder',
      projSpec.color || 'indigo',
      themeColorsJson,
      projSpec.themeMode || 'auto',
      typeof projSpec.themeIntensity === 'number' ? projSpec.themeIntensity : 50,
      typeof projSpec.themeGrain === 'number' ? projSpec.themeGrain : 0,
      typeof projSpec.sortOrder === 'number' ? projSpec.sortOrder : 0,
      createdAt,
      createdAt,
    ],
  );

  // 2. desk_project_members
  const memberSpecs = Array.isArray(projSpec.members) && projSpec.members.length > 0
    ? projSpec.members
    : [{ alias: 'owner', role: 'owner' }];
  const addedMemberIds = new Set();
  for (const m of memberSpecs) {
    const u = getUserByAlias(aliasMap, m.alias, owner);
    if (addedMemberIds.has(u.id)) continue;
    addedMemberIds.add(u.id);
    const role = ['owner', 'member', 'viewer'].includes(m.role) ? m.role : 'member';
    await conn.execute(
      'INSERT INTO `desk_project_members` (`id`, `project_id`, `user_id`, `role`, `created_at`) VALUES (?, ?, ?, ?, ?)',
      [uuid(), projectId, u.id, role, createdAt],
    );
  }
  if (!addedMemberIds.has(owner.id)) {
    await conn.execute(
      "INSERT INTO `desk_project_members` (`id`, `project_id`, `user_id`, `role`, `created_at`) VALUES (?, ?, ?, 'owner', ?)",
      [uuid(), projectId, owner.id, createdAt],
    );
  }

  // 3. desk_lanes
  const defaultLanes = [
    { key: 'backlog', name: '백로그', status: 'backlog' },
    { key: 'todo', name: '할 일', status: 'todo' },
    { key: 'doing', name: '진행 중', status: 'doing' },
    { key: 'done', name: '완료', status: 'done' },
  ];
  const lanesSpec = Array.isArray(projSpec.lanes) && projSpec.lanes.length > 0 ? projSpec.lanes : defaultLanes;
  const laneMap = new Map();
  let firstLane = null;
  for (let idx = 0; idx < lanesSpec.length; idx++) {
    const l = lanesSpec[idx];
    const laneId = uuid();
    const status = ['backlog', 'todo', 'doing', 'done'].includes(l.status) ? l.status : 'todo';
    await conn.execute(
      'INSERT INTO `desk_lanes` (`id`, `project_id`, `name`, `status`, `sort_order`) VALUES (?, ?, ?, ?, ?)',
      [laneId, projectId, l.name, status, idx],
    );
    const entry = { id: laneId, status, name: l.name };
    if (!firstLane) firstLane = entry;
    if (l.key) laneMap.set(l.key, entry);
    laneMap.set(status, laneMap.get(status) || entry);
  }

  // 4. desk_task_kinds
  const defaultKinds = [
    { code: 'task', name: '업무', color: '#64748b', isDefault: true },
    { code: 'bug', name: '버그', color: '#dc2626', isDefault: false },
    { code: 'feature', name: '기능', color: '#0071e3', isDefault: false },
    { code: 'improvement', name: '개선', color: '#059669', isDefault: false },
  ];
  const kindsSpec = Array.isArray(projSpec.kinds) && projSpec.kinds.length > 0 ? projSpec.kinds : defaultKinds;
  for (let idx = 0; idx < kindsSpec.length; idx++) {
    const k = kindsSpec[idx];
    await conn.execute(
      'INSERT INTO `desk_task_kinds` (`id`, `project_id`, `code`, `name`, `color`, `is_default`, `sort_order`) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [uuid(), projectId, k.code, k.name, k.color || '#64748b', Boolean(k.isDefault), idx],
    );
  }

  // 5. desk_modules
  const moduleMap = new Map();
  const modulesSpec = Array.isArray(projSpec.modules) ? projSpec.modules : [];
  for (let idx = 0; idx < modulesSpec.length; idx++) {
    const mod = modulesSpec[idx];
    const modId = uuid();
    await conn.execute(
      'INSERT INTO `desk_modules` (`id`, `project_id`, `name`, `description`, `sort_order`) VALUES (?, ?, ?, ?, ?)',
      [modId, projectId, mod.name, mod.description || null, idx],
    );
    if (mod.key) moduleMap.set(mod.key, modId);
  }

  // 6. desk_cycles
  const cycleMap = new Map();
  const cyclesSpec = Array.isArray(projSpec.cycles) ? projSpec.cycles : [];
  for (let idx = 0; idx < cyclesSpec.length; idx++) {
    const cyc = cyclesSpec[idx];
    const cycId = uuid();
    const startDate =
      resolveDateField(cyc.startDate, cyc.startOffsetDays, baseDate) || formatMysqlDate(baseDate);
    const endDate =
      resolveDateField(cyc.endDate, cyc.endOffsetDays, baseDate) ||
      formatMysqlDate(offsetDate(14, baseDate));
    await conn.execute(
      'INSERT INTO `desk_cycles` (`id`, `project_id`, `name`, `start_date`, `end_date`, `sort_order`) VALUES (?, ?, ?, ?, ?, ?)',
      [cycId, projectId, cyc.name, startDate, endDate, idx],
    );
    if (cyc.key) cycleMap.set(cyc.key, cycId);
  }

  // 7. desk_labels
  const labelMap = new Map();
  const labelsSpec = Array.isArray(projSpec.labels) ? projSpec.labels : [];
  for (let idx = 0; idx < labelsSpec.length; idx++) {
    const lab = labelsSpec[idx];
    const labId = uuid();
    await conn.execute(
      'INSERT INTO `desk_labels` (`id`, `project_id`, `name`, `color`, `sort_order`) VALUES (?, ?, ?, ?, ?)',
      [labId, projectId, lab.name, lab.color || '#0071e3', idx],
    );
    if (lab.key) labelMap.set(lab.key, labId);
  }

  // 8. desk_tasks (+ labels, assignees, comments, changes)
  const taskMap = new Map();
  const laneOrderCounter = new Map();
  let commentCount = 0;
  let changeCount = 0;

  for (let idx = 0; idx < tasksSpec.length; idx++) {
    const t = tasksSpec[idx];
    const taskId = uuid();
    const taskNumber = idx + 1;
    const lane = laneMap.get(t.lane) || firstLane;
    const sortOrder = laneOrderCounter.get(lane.id) || 0;
    laneOrderCounter.set(lane.id, sortOrder + 1);

    const priority = ['none', 'low', 'medium', 'high', 'urgent'].includes(t.priority)
      ? t.priority
      : 'none';
    const dueDate = resolveDateField(t.dueDate, t.dueOffsetDays, baseDate);
    const moduleId = t.module ? moduleMap.get(t.module) || null : null;
    const cycleId = t.cycle ? cycleMap.get(t.cycle) || null : null;
    const creator = getUserByAlias(aliasMap, t.createdBy, owner);
    const taskCreatedAt =
      resolveDateTimeField(t.createdAt, t.createdAtOffsetDays, baseDate) || createdAt;
    const completedAt =
      resolveDateTimeField(t.completedAt, t.completedAtOffsetDays, baseDate) ||
      (lane.status === 'done' ? formatMysqlDateTime(baseDate) : null);
    const archivedAt = resolveDateTimeField(t.archivedAt, t.archivedAtOffsetDays, baseDate);
    const updatedAt = archivedAt || completedAt || taskCreatedAt;

    await conn.execute(
      'INSERT INTO `desk_tasks` (`id`, `tenant_id`, `project_id`, `lane_id`, `task_number`, `title`, `notes`, `status`, `priority`, `kind`, `due_date`, `module_id`, `cycle_id`, `source_mail_id`, `created_by`, `sort_order`, `created_at`, `updated_at`, `completed_at`, `archived_at`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)',
      [
        taskId,
        tenantId,
        projectId,
        lane.id,
        taskNumber,
        t.title,
        t.notes || '',
        lane.status,
        priority,
        t.kind || 'task',
        dueDate,
        moduleId,
        cycleId,
        creator.id,
        sortOrder,
        taskCreatedAt,
        updatedAt,
        completedAt,
        archivedAt,
      ],
    );
    if (t.key) taskMap.set(t.key, taskId);

    // task labels
    const taskLabels = Array.isArray(t.labels) ? t.labels : [];
    const seenLabels = new Set();
    for (const labKey of taskLabels) {
      const labId = labelMap.get(labKey);
      if (!labId || seenLabels.has(labId)) continue;
      seenLabels.add(labId);
      await conn.execute(
        'INSERT INTO `desk_task_labels` (`task_id`, `label_id`) VALUES (?, ?)',
        [taskId, labId],
      );
    }

    // task assignees
    const taskAssignees = Array.isArray(t.assignees) ? t.assignees : [];
    const seenAssignees = new Set();
    for (const alias of taskAssignees) {
      const u = getUserByAlias(aliasMap, alias, owner);
      if (seenAssignees.has(u.id)) continue;
      seenAssignees.add(u.id);
      await conn.execute(
        'INSERT INTO `desk_task_assignees` (`task_id`, `user_id`, `assigned_at`) VALUES (?, ?, ?)',
        [taskId, u.id, taskCreatedAt],
      );
    }

    // task comments
    const comments = Array.isArray(t.comments) ? t.comments : [];
    for (const c of comments) {
      const author = getUserByAlias(aliasMap, c.author, owner);
      const commentAt =
        resolveDateTimeField(c.createdAt, c.offsetDays, baseDate) || taskCreatedAt;
      await conn.execute(
        'INSERT INTO `desk_task_comments` (`id`, `task_id`, `user_id`, `content`, `mentions`, `created_at`, `updated_at`) VALUES (?, ?, ?, ?, NULL, ?, ?)',
        [uuid(), taskId, author.id, c.content, commentAt, commentAt],
      );
      commentCount++;
    }

    // task changes (history)
    const changes =
      Array.isArray(t.changes) && t.changes.length > 0
        ? t.changes
        : [{ actor: t.createdBy || 'owner', offsetDays: t.createdAtOffsetDays, field: '생성', oldValue: '', newValue: t.title }];
    for (const ch of changes) {
      const actor = getUserByAlias(aliasMap, ch.actor, owner);
      const changeAt =
        resolveDateTimeField(ch.createdAt, ch.offsetDays, baseDate) || taskCreatedAt;
      await conn.execute(
        'INSERT INTO `desk_task_changes` (`id`, `task_id`, `actor_user_id`, `field`, `old_value`, `new_value`, `created_at`) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [uuid(), taskId, actor.id, ch.field, ch.oldValue ?? '', ch.newValue ?? '', changeAt],
      );
      changeCount++;
    }
  }

  // 9. task_relations (선행/후행 및 연관 관계)
  const relationsSpec = Array.isArray(projSpec.relations) ? projSpec.relations : [];
  let relationCount = 0;
  for (const rel of relationsSpec) {
    const srcId = taskMap.get(rel.from);
    const tgtId = taskMap.get(rel.to);
    const relType = rel.type === 'relates_to' ? 'relates_to' : 'blocks';
    if (!srcId || !tgtId || srcId === tgtId) continue;

    const [insRes] = await conn.execute(
      'INSERT IGNORE INTO `task_relations` (`id`, `tenant_id`, `source_task_id`, `target_task_id`, `relation_type`) VALUES (?, ?, ?, ?, ?)',
      [uuid(), tenantId, srcId, tgtId, relType],
    );
    if (insRes && insRes.affectedRows > 0) {
      relationCount++;
    }
  }

  // 10. desk_pins (소유자 기준 고정 항목)
  const pinsSpec = Array.isArray(projSpec.pins) ? projSpec.pins : [];
  let pinCount = 0;
  for (let idx = 0; idx < pinsSpec.length; idx++) {
    const p = pinsSpec[idx];
    let itemId = null;
    if (p.kind === 'task') itemId = taskMap.get(p.ref);
    else if (p.kind === 'cycle') itemId = cycleMap.get(p.ref);
    else if (p.kind === 'module') itemId = moduleMap.get(p.ref);
    if (!itemId) continue;

    await conn.execute(
      'INSERT IGNORE INTO `desk_pins` (`id`, `user_id`, `project_id`, `kind`, `item_id`, `sort_order`) VALUES (?, ?, ?, ?, ?, ?)',
      [uuid(), owner.id, projectId, p.kind, itemId, idx],
    );
    pinCount++;
  }

  return {
    status: 'created',
    projectKey: projSpec.projectKey,
    name: projSpec.name,
    visibility,
    taskCount: tasksSpec.length,
    relationCount,
    commentCount,
    changeCount,
    pinCount,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  const seedData = loadSeedData(opts.file);
  const conn = await createConnection();

  try {
    const { owner, tenantId } = await resolveOwnerAndTenant(conn, opts);
    const domain = await resolveDefaultDomain(conn, tenantId, owner.email);
    const baseDate = new Date();

    console.log('');
    console.log('============================================================');
    console.log(' LEMail Desk 칸반 시드 CLI');
    console.log('============================================================');
    console.log(` 데이터 파일 : ${path.relative(ROOT_DIR, opts.file) || opts.file}`);
    console.log(` 테넌트 ID   : ${tenantId}`);
    console.log(` 소유자      : ${owner.name} <${owner.email}>`);
    console.log(
      ` 모드        : ${opts.dryRun ? '[DRY-RUN] ' : ''}${opts.clean ? 'CLEAN (삭제)' : opts.reset ? 'RESET (삭제 후 재등록)' : 'SEED (멱등 등록)'}`,
    );
    console.log('------------------------------------------------------------');

    // CLEAN 또는 RESET 시 기존 시드 프로젝트 삭제
    if (opts.clean || opts.reset) {
      if (!opts.dryRun) await conn.beginTransaction();
      try {
        for (const projSpec of seedData.projects) {
          const deleted = await deleteProjectByKey(conn, tenantId, projSpec.projectKey, opts.dryRun);
          if (deleted) {
            console.log(
              `  [-] 프로젝트 ${opts.dryRun ? '삭제 예정' : '삭제 완료'}: [${projSpec.projectKey}] ${deleted.name}`,
            );
          } else {
            console.log(`  [=] 삭제 대상 없음: [${projSpec.projectKey}]`);
          }
        }
        if (opts.cleanUsers) {
          await cleanDemoUsers(conn, tenantId, domain, seedData.demoUsers, opts.dryRun);
        }
        if (!opts.dryRun) await conn.commit();
      } catch (err) {
        if (!opts.dryRun) await conn.rollback();
        throw err;
      }

      if (opts.clean) {
        console.log('------------------------------------------------------------');
        console.log(' 완료: 시드 프로젝트 정리가 끝났습니다.');
        return;
      }
    }

    // SEED 실행
    const needsDept = seedData.projects.some((p) => p.visibility === 'department');
    const departmentId = await ensureDepartment(conn, owner, seedData, needsDept, opts.dryRun);
    const { aliasMap, createdUsers } = await resolveUserAliases(
      conn,
      tenantId,
      owner,
      domain,
      departmentId,
      seedData.demoUsers,
      opts.dryRun,
    );

    if (createdUsers.length > 0) {
      for (const u of createdUsers) {
        console.log(
          `  [+] 데모 팀원 ${opts.dryRun ? '생성 예정' : '생성'}: ${u.name} <${u.email}>`,
        );
      }
      console.log('      (데모 팀원 로그인 비밀번호는 소유자 계정 비밀번호와 동일합니다)');
    }

    let createdCount = 0;
    let skippedCount = 0;

    for (const projSpec of seedData.projects) {
      if (!opts.dryRun) await conn.beginTransaction();
      try {
        const result = await seedProject(conn, {
          tenantId,
          owner,
          departmentId,
          aliasMap,
          projSpec,
          baseDate,
          dryRun: opts.dryRun,
        });
        if (!opts.dryRun) await conn.commit();

        if (result.status === 'skipped') {
          skippedCount++;
          console.log(
            `  [=] 건너뜀 (이미 존재): [${result.projectKey}] ${result.name} (--reset 으로 재등록 가능)`,
          );
        } else if (result.status === 'would-create') {
          createdCount++;
          console.log(
            `  [~] 등록 예정: [${result.projectKey}] ${result.name} (태스크 ${result.taskCount}건, 관계 ${result.relationCount}건)`,
          );
        } else {
          createdCount++;
          console.log(
            `  [+] 등록 완료: [${result.projectKey}] ${result.name} (${result.visibility}) — 태스크 ${result.taskCount}건, 관계 ${result.relationCount}건, 댓글 ${result.commentCount}건, 이력 ${result.changeCount}건, 핀 ${result.pinCount}건`,
          );
        }
      } catch (err) {
        if (!opts.dryRun) await conn.rollback();
        throw err;
      }
    }

    console.log('------------------------------------------------------------');
    console.log(
      ` 요약: 등록 ${createdCount}건, 건너뜀 ${skippedCount}건${opts.dryRun ? ' (DRY-RUN)' : ''}`,
    );
    console.log('');
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`\n[seed-kanban] 오류: ${err.message}`);
  process.exit(1);
});
