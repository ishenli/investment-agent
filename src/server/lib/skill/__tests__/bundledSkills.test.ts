/**
 * Bundled skills validation
 *
 * 校验仓库根 skills/ 下每个 SKILL.md：
 *  1. frontmatter 可解析且 name=目录名，description/version 齐全
 *  2. 内容通过 skillContentValidator（无危险模式、frontmatter 键在白名单内）
 *  3. 正文中引用的工具名必须是 Agent runtime 真实注册的 Claude tool
 *  4. 正文中 dbQuery 引用的表名必须 VALID_TABLES 白名单内
 *  5. 相对链接（references/ 等）指向的文件必须存在
 *
 * 新增/修改 bundled skill 后运行本测试，防止 skill 里的工具/表名与代码脱节。
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

import { parseFrontmatter } from '../SkillFileScanner';
import { validateSkillContent } from '../skillContentValidator';
import { VALID_TABLES } from '../../../core/business/db';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
const SKILLS_ROOT = path.join(REPO_ROOT, 'skills');

// 真实注册的 Claude 工具名，从 src/server/tools 的 claudeTool( 声明中提取
const TOOL_DIR = path.join(REPO_ROOT, 'src/server/tools');
const registeredToolNames: string[] = fs
  .readdirSync(TOOL_DIR)
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'))
  .flatMap((f) => fs.readFileSync(path.join(TOOL_DIR, f), 'utf-8').match(/claudeTool\(\s*'([^']+)'/g) ?? [])
  .map((m) => m.match(/'([^']+)'/)![1]);

describe('bundled skills', () => {
  const skillDirs = fs
    .readdirSync(SKILLS_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(SKILLS_ROOT, d.name, 'SKILL.md')) && d.name !== '.omc');

  it('应能发现 bundled 技能目录', () => {
    expect(skillDirs.length).toBeGreaterThanOrEqual(10);
  });

  for (const dir of skillDirs) {
    describe(`${dir.name}`, () => {
      const raw = fs.readFileSync(path.join(SKILLS_ROOT, dir.name, 'SKILL.md'), 'utf-8');
      const { frontmatter, content } = parseFrontmatter(raw);

      it('frontmatter: name 与目录名一致、description/version 齐全', () => {
        expect(frontmatter.name).toBe(dir.name);
        expect(String(frontmatter.description ?? '').trim().length).toBeGreaterThan(0);
        expect(frontmatter.version).toBeTruthy();
      });

      it('内容校验：无危险模式、frontmatter 键合法', () => {
        expect(validateSkillContent(raw).violations).toEqual([]);
      });

      it('正文非空且引用完整', () => {
        expect(content.trim().length).toBeGreaterThan(100);
      });

      it('引用的工具名必须在 Agent runtime 已注册', () => {
        const referenced = [...new Set(content.match(/`([A-Za-z]+(?:Tool))`/g) ?? [])].map(
          (s) => s.slice(1, -1),
        );
        for (const name of referenced) {
          expect(registeredToolNames, `工具 ${name} 未在 src/server/tools 注册`).toContain(name);
        }
      });

      it('dbQuery 引用的表名必须在白名单内', () => {
        const patterns = [
          ...content.matchAll(/"table":\s*"([a-zA-Z_]+)"/g),
          ...content.matchAll(/查表\s+`([a-zA-Z_]+)`/g),
        ];
        for (const p of patterns) {
          expect(VALID_TABLES, `表 ${p[1]} 不在 dbQueryTool 白名单`).toContain(p[1]);
        }
      });

      it('相对链接指向的文件必须存在', () => {
        const skillDir = path.join(SKILLS_ROOT, dir.name);
        for (const m of content.matchAll(/\[[^\]]*\]\(\s*([^)]+)\s*\)/g)) {
          const target = m[1];
          if (target.startsWith('http') || target.startsWith('/')) continue;
          const resolved = path.resolve(skillDir, target.split('#')[0]);
          expect(fs.existsSync(resolved), `断链: ${target}`).toBe(true);
        }
      });
    });
  }

  it('关键功能技能必须存在（覆盖账户/交易/笔记/任务/行情/市场信息/报告）', () => {
    const ids = skillDirs.map((d) => d.name);
    for (const required of [
      'portfolio-management',
      'transaction-management',
      'investment-notes',
      'task-management',
      'market-data-lookup',
      'market-info-recording',
      'report-consulting',
      'stock-analysis',
      'technical-analysis',
      'fundamental-analysis',
    ]) {
      expect(ids, `缺少技能 ${required}`).toContain(required);
    }
  });
});
