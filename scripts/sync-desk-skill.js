const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');

const skills = [
  {
    name: 'desk-product-dev',
    targets: [
      path.join(rootDir, 'apps', 'api', 'src', 'assets', 'desk-product-dev-skill.md'),
      path.join(rootDir, 'packages', 'mcp-server', 'skills', 'desk-product-dev', 'SKILL.md'),
    ],
  },
  {
    name: 'desk-ops-project',
    targets: [
      path.join(rootDir, 'apps', 'api', 'src', 'assets', 'desk-ops-project-skill.md'),
      path.join(rootDir, 'packages', 'mcp-server', 'skills', 'desk-ops-project', 'SKILL.md'),
    ],
  },
  {
    name: 'desk-ops-meeting',
    targets: [
      path.join(rootDir, 'apps', 'api', 'src', 'assets', 'desk-ops-meeting-skill.md'),
      path.join(rootDir, 'packages', 'mcp-server', 'skills', 'desk-ops-meeting', 'SKILL.md'),
    ],
  },
  {
    name: 'desk-rfp-proposal',
    targets: [
      path.join(rootDir, 'apps', 'api', 'src', 'assets', 'desk-rfp-proposal-skill.md'),
      path.join(rootDir, 'packages', 'mcp-server', 'skills', 'desk-rfp-proposal', 'SKILL.md'),
    ],
  },
];

for (const skill of skills) {
  const sourcePath = path.join(rootDir, '.agent', 'skills', skill.name, 'SKILL.md');
  if (!fs.existsSync(sourcePath)) {
    console.error(`❌ 원본 스킬 파일을 찾을 수 없습니다: ${sourcePath}`);
    process.exit(1);
  }

  const content = fs.readFileSync(sourcePath, 'utf8');
  for (const target of skill.targets) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
    console.log(`✅ 동기화 완료: ${path.relative(rootDir, target)}`);
  }
}
