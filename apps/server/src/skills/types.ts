// Skill：成套打法（触发描述 + playbook + 配套工具），与 tools/ 注册表对称。
// 加新 skill = 本目录新建文件 + index.ts 加一行，不碰老代码。

export type Skill = {
  name: string;
  /** 短描述：路由用（关键词命中），只常驻这一行，全文按需注入 */
  description: string;
  /** 匹配关键词（小写包含即命中，教学版关键词路由） */
  keywords: string[];
  /** 完整 playbook：命中后拼进 system */
  playbook: string;
  /** 该 skill 配套的工具名（联动提示用） */
  tools: string[];
};
