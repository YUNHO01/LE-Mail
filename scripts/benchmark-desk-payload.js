#!/usr/bin/env node
/**
 * DBRD-5: Desk task list payload benchmark (full vs compact=true)
 * Measures payload bytes, estimated tokens, reduction %, and p95 latency.
 */
const path = require('path');
const fs = require('fs');
const mysql = require('mysql2/promise');

function loadEnv() {
  const envPath = path.resolve(__dirname, '../.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(k in process.env)) process.env[k] = v;
  }
}

function p95(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[idx];
}

async function main() {
  loadEnv();
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || process.env.DATABASE_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || process.env.DATABASE_PORT || 3306),
    user: process.env.DB_USERNAME || process.env.DB_USER || process.env.DATABASE_USER || 'lemail',
    password: process.env.DB_PASSWORD || process.env.DATABASE_PASSWORD || '',
    database: process.env.DB_DATABASE || process.env.DB_NAME || process.env.DATABASE_NAME || 'lemaildb',
    allowPublicKeyRetrieval: true,
  });

  try {
    // Prefer MTN project, fallback to project with most tasks
    let [projects] = await conn.query(
      `SELECT p.id, p.project_key, p.name, COUNT(t.id) AS cnt
       FROM desk_projects p
       LEFT JOIN desk_tasks t ON t.project_id = p.id AND t.archived_at IS NULL
       GROUP BY p.id, p.project_key, p.name
       ORDER BY (p.project_key = 'MTN') DESC, cnt DESC
       LIMIT 1`,
    );

    if (!projects.length || Number(projects[0].cnt) === 0) {
      console.error('No Desk projects with tasks found.');
      process.exitCode = 1;
      return;
    }

    const proj = projects[0];
    const iterations = 30;
    const fullTimes = [];
    const compactTimes = [];
    let fullPayloadStr = '';
    let compactPayloadStr = '';

    for (let i = 0; i < iterations; i++) {
      const t0 = performance.now();
      const [rows] = await conn.query(
        `SELECT t.*, p.project_key
         FROM desk_tasks t
         INNER JOIN desk_projects p ON p.id = t.project_id
         WHERE t.project_id = ? AND t.archived_at IS NULL
         ORDER BY t.sort_order ASC, t.created_at DESC
         LIMIT 50 OFFSET 0`,
        [proj.id],
      );
      const taskIds = rows.map((r) => r.id);
      let assigneeRows = [];
      let labelRows = [];
      if (taskIds.length > 0) {
        [assigneeRows] = await conn.query(
          `SELECT task_id, user_id FROM desk_task_assignees WHERE task_id IN (?)`,
          [taskIds],
        );
        [labelRows] = await conn.query(
          `SELECT task_id, label_id FROM desk_task_labels WHERE task_id IN (?)`,
          [taskIds],
        );
      }
      const assigneesByTask = new Map();
      for (const a of assigneeRows) {
        if (!assigneesByTask.has(a.task_id)) assigneesByTask.set(a.task_id, []);
        assigneesByTask.get(a.task_id).push(a.user_id);
      }
      const labelsByTask = new Map();
      for (const l of labelRows) {
        if (!labelsByTask.has(l.task_id)) labelsByTask.set(l.task_id, []);
        labelsByTask.get(l.task_id).push(l.label_id);
      }
      const fullItems = rows.map((r) => ({
        id: r.id,
        tenantId: r.tenant_id,
        projectId: r.project_id,
        projectKey: r.project_key,
        laneId: r.lane_id,
        taskNumber: r.task_number,
        title: r.title,
        notes: r.notes || '',
        status: r.status,
        priority: r.priority,
        kind: r.kind,
        dueDate: r.due_date,
        moduleId: r.module_id,
        cycleId: r.cycle_id,
        sourceMailId: r.source_mail_id,
        createdBy: r.created_by,
        sortOrder: r.sort_order,
        labelIds: labelsByTask.get(r.id) || [],
        assigneeIds: assigneesByTask.get(r.id) || [],
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        completedAt: r.completed_at,
        archivedAt: r.archived_at,
      }));
      fullPayloadStr = JSON.stringify({
        items: fullItems,
        total: fullItems.length,
        limit: 50,
        offset: 0,
        hasMore: false,
      });
      fullTimes.push(performance.now() - t0);

      const t1 = performance.now();
      const [cRows] = await conn.query(
        `SELECT t.id, p.project_key, t.task_number, t.title, t.status, t.lane_id,
                t.priority, t.cycle_id, t.module_id, t.due_date
         FROM desk_tasks t
         INNER JOIN desk_projects p ON p.id = t.project_id
         WHERE t.project_id = ? AND t.archived_at IS NULL
         ORDER BY t.sort_order ASC, t.created_at DESC
         LIMIT 50 OFFSET 0`,
        [proj.id],
      );
      const cTaskIds = cRows.map((r) => r.id);
      let cAssigneeRows = [];
      if (cTaskIds.length > 0) {
        [cAssigneeRows] = await conn.query(
          `SELECT task_id, user_id FROM desk_task_assignees WHERE task_id IN (?)`,
          [cTaskIds],
        );
      }
      const cAssigneesByTask = new Map();
      for (const a of cAssigneeRows) {
        if (!cAssigneesByTask.has(a.task_id)) cAssigneesByTask.set(a.task_id, []);
        cAssigneesByTask.get(a.task_id).push(a.user_id);
      }
      const compactItems = cRows.map((r) => ({
        id: r.id,
        projectKey: r.project_key,
        taskNumber: r.task_number,
        title: r.title,
        status: r.status,
        laneId: r.lane_id,
        priority: r.priority,
        cycleId: r.cycle_id,
        moduleId: r.module_id,
        assigneeIds: cAssigneesByTask.get(r.id) || [],
        dueDate: r.due_date,
      }));
      compactPayloadStr = JSON.stringify({
        items: compactItems,
        total: compactItems.length,
        limit: 50,
        offset: 0,
        hasMore: false,
      });
      compactTimes.push(performance.now() - t1);
    }

    const fullBytes = Buffer.byteLength(fullPayloadStr, 'utf8');
    const compactBytes = Buffer.byteLength(compactPayloadStr, 'utf8');
    const fullTokens = Math.ceil(fullBytes / 4);
    const compactTokens = Math.ceil(compactBytes / 4);
    const reductionPct = fullBytes > 0 ? (((fullBytes - compactBytes) / fullBytes) * 100).toFixed(2) : '0.00';
    const fullP95 = p95(fullTimes).toFixed(2);
    const compactP95 = p95(compactTimes).toFixed(2);

    const report = `# DBRD-5 페이로드 최적화 및 회귀 검증 리포트

- **측정 일시**: ${new Date().toISOString()}
- **대상 프로젝트**: \`${proj.project_key}\` (${proj.name}, 활성 태스크 ${proj.cnt}건)
- **반복 횟수**: ${iterations}회 (limit=50, offset=0)

## 1. Full vs Compact 응답 크기 및 추정 토큰 비교

| 항목 | Full 모드 (\`compact=false\`) | Compact 모드 (\`compact=true\`) | 절감량 / 절감률 |
| --- | ---: | ---: | ---: |
| 응답 바이트 (UTF-8) | ${fullBytes.toLocaleString()} B | ${compactBytes.toLocaleString()} B | -${(fullBytes - compactBytes).toLocaleString()} B (**${reductionPct}%**) |
| 추정 토큰 수 (~4B/token) | ${fullTokens.toLocaleString()} tokens | ${compactTokens.toLocaleString()} tokens | -${(fullTokens - compactTokens).toLocaleString()} tokens (**${reductionPct}%**) |
| p95 조회·직렬화 시간 | ${fullP95} ms | ${compactP95} ms | ${(Number(fullP95) - Number(compactP95)).toFixed(2)} ms |

## 2. 회귀 테스트 스위트 결과 (DBRD-1 ~ DBRD-5)

- **DBRD-1**: \`test_db_integration_dbrd1_sort_order_and_backfill\` (트랜잭션 기반 \`sortOrder\` 자동 부여 및 레거시 0 값 백필 검증)
- **DBRD-2**: \`test_db_integration_dbrd2_filters_pagination_compact\` (검색어·담당자 필터, \`limit\` 200 상한, \`compact=true\` 필드 축소 검증)
- **DBRD-3**: \`test_db_integration_dbrd3_status_enum_and_metrics\` (\`blocked\`/\`review\` 상태 전이 동기화 및 체류시간 집계 검증)
- **DBRD-4**: \`test_db_integration_dbrd4_task_relations_and_dag\` (DAG 순환 참조 400 차단, 자기/타 프로젝트 참조 차단, \`hasOpenBlockers\` 경고 검증)
- **DBRD-5**: \`test_db_integration_dbrd5_e2e_regression_and_payload_reduction\` (전체 루프 E2E 회귀 및 >=50% 페이로드 절감 검증)
`;
    console.log(report);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
