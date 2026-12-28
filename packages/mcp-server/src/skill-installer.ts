import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export type DeskSkillName =
  | 'desk-product-dev'
  | 'desk-ops-project'
  | 'desk-ops-meeting'
  | 'desk-rfp-proposal';

export const ALL_DESK_SKILLS: readonly DeskSkillName[] = [
  'desk-product-dev',
  'desk-ops-project',
  'desk-ops-meeting',
  'desk-rfp-proposal',
];

function isDeskSkillName(value: string): value is DeskSkillName {
  return (ALL_DESK_SKILLS as readonly string[]).includes(value);
}

export function resolveBundledSkillPath(skillName: DeskSkillName = 'desk-product-dev'): string {
  const candidates = [
    path.resolve(__dirname, '..', 'skills', skillName, 'SKILL.md'),
    path.resolve(__dirname, '..', '..', '..', '.agent', 'skills', skillName, 'SKILL.md'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `번들된 ${skillName} SKILL.md를 찾을 수 없습니다. 확인 경로: ${candidates.join(', ')}`,
  );
}

export function loadBundledDeskSkill(skillName: DeskSkillName = 'desk-product-dev'): string {
  return fs.readFileSync(resolveBundledSkillPath(skillName), 'utf8');
}

export function runInstallSkillCli(args: string[]): void {
  const isPrint = args.includes('--print');
  const isWorkspace = args.includes('--workspace') || args.includes('-w');
  const skillFlagIdx = args.findIndex((a) => a === '--skill' || a === '-s');
  const requestedSkill = skillFlagIdx >= 0 ? args[skillFlagIdx + 1] : undefined;

  if (requestedSkill !== undefined && !isDeskSkillName(requestedSkill)) {
    throw new Error(
      `알 수 없는 스킬 이름입니다: ${requestedSkill} (지원: ${ALL_DESK_SKILLS.join(', ')})`,
    );
  }

  if (isPrint) {
    const targetSkill: DeskSkillName =
      requestedSkill && isDeskSkillName(requestedSkill) ? requestedSkill : 'desk-product-dev';
    process.stdout.write(loadBundledDeskSkill(targetSkill));
    return;
  }

  const skillsToInstall: readonly DeskSkillName[] =
    requestedSkill && isDeskSkillName(requestedSkill) ? [requestedSkill] : ALL_DESK_SKILLS;

  let baseDir: string;
  if (isWorkspace) {
    const idx = args.findIndex((a) => a === '--workspace' || a === '-w');
    const customBase = args[idx + 1] && !args[idx + 1].startsWith('-') ? args[idx + 1] : process.cwd();
    baseDir = path.resolve(customBase, '.agent', 'skills');
  } else {
    baseDir = path.join(os.homedir(), '.gemini', 'config', 'skills');
  }

  console.log('✅ LEMail Desk 스킬 설치 완료:');
  for (const skillName of skillsToInstall) {
    const content = loadBundledDeskSkill(skillName);
    const targetDir = path.join(baseDir, skillName);
    fs.mkdirSync(targetDir, { recursive: true });
    const targetFile = path.join(targetDir, 'SKILL.md');
    fs.writeFileSync(targetFile, content, 'utf8');
    console.log(`   - ${skillName}: ${targetFile}`);
  }
  if (isWorkspace) {
    console.log('   (워크스페이스 설치: Git에 커밋하여 팀원과 공유할 수 있습니다.)');
  } else {
    console.log('   (글로벌 설치: 모든 Antigravity IDE / Antigravity CLI 프로젝트에서 자동 인식됩니다.)');
  }
}
