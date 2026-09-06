// 聚合注册表：加新 skill = 新建文件 + 下面加一行。
import type { Skill } from './types';
import { webSearchBriefSkill, fileScoutSkill } from './builtins';

export const BUILTIN_SKILLS: Skill[] = [webSearchBriefSkill, fileScoutSkill];

/** 关键词路由（教学版）：命中≥1 关键词即选中，最多 2 个，防 system 膨胀 */
export function matchSkills(input: string, max = 2): Skill[] {
  const text = (input || '').toLowerCase();
  const scored = BUILTIN_SKILLS.map((s) => ({
    s,
    hits: s.keywords.filter((k) => k && text.includes(k.toLowerCase())).length,
  })).filter((x) => x.hits > 0);
  scored.sort((a, b) => b.hits - a.hits);
  return scored.slice(0, max).map((x) => x.s);
}

export function findSkill(name: string): Skill | undefined {
  return BUILTIN_SKILLS.find((s) => s.name === name);
}
