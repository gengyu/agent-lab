import type { Skill } from './types';

export const webSearchBriefSkill: Skill = {
  name: 'web-search-brief',
  description: '需要联网搜索并给出简报时用：先搜后抓再摘要',
  keywords: ['搜索', '搜一下', '最新', '文档', '查一下', 'search', 'docs', 'latest'],
  playbook: [
    '收到需要外部信息的任务时，按以下流程办：',
    '1. 先用 web_search 搜 1-2 个关键词，扫标题挑最相关的 1 个 URL。',
    '2. 用 webfetch 抓该 URL 全文，只取与问题相关的段落。',
    '3. 用三句话答复：结论、依据（URL）、不确定点。不要贴大段原文。',
  ].join('\n'),
  tools: ['web_search', 'webfetch'],
};

export const fileScoutSkill: Skill = {
  name: 'file-scout',
  description: '在代码库里定位文件/代码时用：先找文件再搜内容最后读',
  keywords: ['代码', '文件在哪', '定位', '在哪实现', 'grep', 'find', '源码'],
  playbook: [
    '在代码库里找东西时，按以下流程办：',
    '1. 先用 glob 按模式缩小范围（如 src/**/*.ts），不要一上来就 grep 全仓。',
    '2. 用 grep 在范围内搜关键词，看文件名和行号。',
    '3. 用 read 只读命中的文件（一次一个），读完再下结论。',
    '4. 答复给出文件路径 + 行号，不要编造。',
  ].join('\n'),
  tools: ['glob', 'grep', 'read'],
};
