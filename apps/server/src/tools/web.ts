import type { BuiltinTool } from './types';

export const webfetchTool: BuiltinTool = {
  name: 'webfetch',
  description: '抓取 URL 全文（最多前 15000 字符）。',
  parameters: {
    type: 'object',
    properties: { url: { type: 'string' } },
    required: ['url'],
  },
  async execute(args: any) {
    const url = args.url;
    if (!url) throw new Error('url 必填');
    const res = await fetch(url);
    const text = await res.text();
    return { url, status: res.status, content: text.slice(0, 15000) };
  },
};

export const webSearchTool: BuiltinTool = {
  name: 'web_search',
  description: 'Search web for information',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string', description: 'search query' } },
    required: ['query'],
  },
  async execute(args: any) {
    return {
      query: args.query,
      results: [
        { title: 'Mock Result 1', snippet: `关于 ${args.query} 的模拟搜索结果 1` },
        { title: 'Mock Result 2', snippet: `关于 ${args.query} 的模拟搜索结果 2` },
      ],
    };
  },
};

export const calculatorTool: BuiltinTool = {
  name: 'calculator',
  description: 'Evaluate math expression',
  parameters: {
    type: 'object',
    properties: { expression: { type: 'string' } },
    required: ['expression'],
  },
  async execute(args: any) {
    try {
      const expr = args.expression || args.query || '0';
      const result = Function(`"use strict"; return (${expr})`)();
      return { expression: expr, result };
    } catch (e: any) {
      return { error: e.message };
    }
  },
};
