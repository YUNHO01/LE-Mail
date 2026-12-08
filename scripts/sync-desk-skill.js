const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const sourcePath = path.join(rootDir, '.agent', 'skills', 'desk-product-dev', 'SKILL.md');

const targets = [
  path.join(rootDir, 'apps', 'api', 'src', 'assets', 'desk-product-dev-skill.md'),
  path.join(rootDir, 'packages', 'mcp-server', 'skills', 'desk-product-dev', 'SKILL.md'),
];

if (!fs.existsSync(sourcePath)) {
  console.error(`❌ 원본 스킬 파일을 찾을 수 없습니다: ${sourcePath}`);
  process.exit(1);
}

const content = fs.readFileSync(sourcePath, 'utf8');
for (const target of targets) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
  console.log(`✅ 동기화 완료: ${path.relative(rootDir, target)}`);
}
