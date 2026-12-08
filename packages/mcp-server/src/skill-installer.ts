import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function resolveBundledSkillPath(): string {
  const candidates = [
    path.resolve(__dirname, '..', 'skills', 'desk-product-dev', 'SKILL.md'),
    path.resolve(__dirname, '..', '..', '..', '.agent', 'skills', 'desk-product-dev', 'SKILL.md'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `번들된 desk-product-dev SKILL.md를 찾을 수 없습니다. 확인 경로: ${candidates.join(', ')}`,
  );
}

export function loadBundledDeskSkill(): string {
  return fs.readFileSync(resolveBundledSkillPath(), 'utf8');
}

export function runInstallSkillCli(args: string[]): void {
  const isPrint = args.includes('--print');
  const isWorkspace = args.includes('--workspace') || args.includes('-w');

  const content = loadBundledDeskSkill();
  if (isPrint) {
    process.stdout.write(content);
    return;
  }

  let targetDir: string;
  if (isWorkspace) {
    const idx = args.findIndex((a) => a === '--workspace' || a === '-w');
    const customBase = args[idx + 1] && !args[idx + 1].startsWith('-') ? args[idx + 1] : process.cwd();
    targetDir = path.resolve(customBase, '.agent', 'skills', 'desk-product-dev');
  } else {
    targetDir = path.join(os.homedir(), '.gemini', 'config', 'skills', 'desk-product-dev');
  }

  fs.mkdirSync(targetDir, { recursive: true });
  const targetFile = path.join(targetDir, 'SKILL.md');
  fs.writeFileSync(targetFile, content, 'utf8');

  console.log(`✅ LEMail Desk 제품 개발 스킬 설치 완료:`);
  console.log(`   ${targetFile}`);
  if (isWorkspace) {
    console.log('   (워크스페이스 설치: Git에 커밋하여 팀원과 공유할 수 있습니다.)');
  } else {
    console.log('   (글로벌 설치: 모든 Antigravity IDE / Antigravity CLI 프로젝트에서 자동 인식됩니다.)');
  }
}
