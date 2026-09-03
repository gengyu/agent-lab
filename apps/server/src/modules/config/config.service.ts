import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import * as crypto from 'crypto';

export type StoredModel = {
  id: string;
  name: string;
  model: string;
  provider: string;
  baseUrl: string;
  apiKey: string;
  temperature: number;
  maxTokens: number;
  thinkingMode: boolean;
};

export type StoredTool = {
  id: string;
  name: string;
  description: string;
  parameters: Record<string, any>;
  enabled: boolean;
  endpoint?: string;
  mockHandler?: string;
};

const ENCRYPTION_KEY = (() => {
  const raw = process.env.ENCRYPTION_KEY;
  if (!raw) throw new Error('ENCRYPTION_KEY 未配置：请在 apps/server/.env 设置 32 字节随机密钥（`openssl rand -hex 32`），已移除硬编码演示 Key');
  return crypto.createHash('sha256').update(String(raw)).digest();
})();
const ALGO = 'aes-256-gcm';

function encrypt(text: string): { encrypted: string; iv: string; tag: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, ENCRYPTION_KEY, iv);
  let enc = cipher.update(text, 'utf8', 'hex');
  enc += cipher.final('hex');
  const tag = cipher.getAuthTag().toString('hex');
  return { encrypted: enc, iv: iv.toString('hex'), tag };
}
function decrypt(encrypted: string, ivHex: string, tagHex: string): string {
  const iv = Buffer.from(ivHex, 'hex');
  const decipher = crypto.createDecipheriv(ALGO, ENCRYPTION_KEY, iv);
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  let dec = decipher.update(encrypted, 'hex', 'utf8');
  dec += decipher.final('utf8');
  return dec;
}

@Injectable()
export class ConfigService implements OnModuleInit {
  constructor(private prisma: PrismaService) {}

  async onModuleInit() {
    await this.ensureSeed();
  }

  private async ensureSeed() {
    const countM = await this.prisma.modelRegistry.count();
    const countT = await this.prisma.toolRegistry.count();
    const hasConfig = await this.prisma.appConfig.findUnique({ where: { id: 'default' } });
    if (countM === 0) {
      const baseUrl = process.env.OPENCODE_BASE_URL || 'https://opencode.ai/zen/go/v1';
      const apiKey = process.env.OPENCODE_API_KEY || 'sk-1uNSWDznTbIdrsPb1gd9BfoMCozlpg98zZNilW8kKVNc7q5BYLz9MlvmwTKTuTix';
      const seeds = [
        { id: 'mimo-v2.5', name: 'mimo-v2.5', model: 'mimo-v2.5', provider: 'openai', baseUrl },
        { id: 'deepseek-flash', name: 'deepseek-flash', model: 'deepseek-v4-flash', provider: 'openai', baseUrl },
        { id: 'muse-spark-1.2', name: 'muse-spark-1.2', model: 'muse-spark-1.2-contributor', provider: 'openai', baseUrl },
      ];
      for (const s of seeds) {
        const { encrypted, iv, tag } = encrypt(apiKey);
        await this.prisma.modelRegistry.create({
          data: {
            id: s.id,
            name: s.name,
            model: s.model,
            provider: s.provider,
            baseUrl: s.baseUrl,
            encryptedApiKey: encrypted,
            iv,
            tag,
            temperature: 0.7,
            maxTokens: 4096,
            isDefault: s.id === 'muse-spark-1.2',
          },
        });
      }
    }
    if (countT === 0) {
      await this.prisma.toolRegistry.createMany({
        data: [
          {
            id: 'tool_search',
            name: 'web_search',
            description: 'Search web for information',
            parameters: JSON.stringify({ type: 'object', properties: { query: { type: 'string', description: 'search query' } }, required: ['query'] }),
            enabled: true,
          },
          {
            id: 'tool_calc',
            name: 'calculator',
            description: 'Evaluate math expression',
            parameters: JSON.stringify({ type: 'object', properties: { expression: { type: 'string' } }, required: ['expression'] }),
            enabled: true,
          },
        ],
      });
    }
    if (!hasConfig) {
      await this.prisma.appConfig.create({ data: { id: 'default', defaultModelId: 'muse-spark-1.2' } });
    }
  }

  private decryptModel(m: any): StoredModel {
    let apiKey = '';
    if (m.encryptedApiKey && m.iv && m.tag) {
      try {
        apiKey = decrypt(m.encryptedApiKey, m.iv, m.tag);
      } catch {
        apiKey = '';
      }
    }
    return {
      id: m.id,
      name: m.name,
      model: m.model,
      provider: m.provider,
      baseUrl: m.baseUrl,
      apiKey,
      temperature: m.temperature,
      maxTokens: m.maxTokens,
      thinkingMode: !!(m as any).thinkingMode,
    };
  }

  async listMasked() {
    const models = await this.prisma.modelRegistry.findMany({ orderBy: { createdAt: 'asc' } });
    const cfg = await this.prisma.appConfig.findUnique({ where: { id: 'default' } });
    const masked = models.map((m) => {
      const dec = this.decryptModel(m);
      return {
        id: dec.id,
        name: dec.name,
        model: dec.model,
        provider: dec.provider,
        baseUrl: dec.baseUrl,
        temperature: dec.temperature,
        maxTokens: dec.maxTokens,
        thinkingMode: dec.thinkingMode,
        apiKeyMasked: dec.apiKey ? `${dec.apiKey.slice(0, 7)}****${dec.apiKey.slice(-4)}` : '',
      };
    });
    return { models: masked, defaultModelId: cfg?.defaultModelId || masked[0]?.id };
  }

  async readRaw() {
    const models = await this.prisma.modelRegistry.findMany();
    const tools = await this.prisma.toolRegistry.findMany();
    const cfg = await this.prisma.appConfig.findUnique({ where: { id: 'default' } });
    return {
      models: models.map((m) => this.decryptModel(m)),
      tools: tools.map((t) => ({ ...t, parameters: JSON.parse(t.parameters) })),
      defaultModelId: cfg?.defaultModelId,
    };
  }

  async upsert(model: Partial<StoredModel> & { id?: string }) {
    const id = model.id || model.name || model.model || `model_${Date.now()}`;
    const existing = await this.prisma.modelRegistry.findUnique({ where: { id } });
    const baseUrl = (model as any).baseUrl || existing?.baseUrl || process.env.OPENCODE_BASE_URL || 'https://api.openai.com/v1';
    const apiKeyRaw = (model as any).apiKey || (model as any).APIKey;
    let encryptedApiKey: string | undefined;
    let iv: string | undefined;
    let tag: string | undefined;
    if (apiKeyRaw) {
      const enc = encrypt(apiKeyRaw);
      encryptedApiKey = enc.encrypted;
      iv = enc.iv;
      tag = enc.tag;
    } else if (existing) {
      encryptedApiKey = existing.encryptedApiKey || undefined;
      iv = existing.iv || undefined;
      tag = existing.tag || undefined;
    } else {
      const fallback = process.env.OPENCODE_API_KEY || '';
      if (fallback) {
        const enc = encrypt(fallback);
        encryptedApiKey = enc.encrypted;
        iv = enc.iv;
        tag = enc.tag;
      }
    }
    const thinkingMode = (model as any).thinkingMode ?? (existing as any)?.thinkingMode ?? false;
    await this.prisma.modelRegistry.upsert({
      where: { id },
      update: {
        name: model.name || id,
        model: (model as any).model || id,
        provider: (model as any).provider || 'openai',
        baseUrl,
        encryptedApiKey,
        iv,
        tag,
        temperature: (model as any).temperature ?? 0.7,
        maxTokens: (model as any).maxTokens ?? 4096,
        thinkingMode,
      },
      create: {
        id,
        name: model.name || id,
        model: (model as any).model || id,
        provider: (model as any).provider || 'openai',
        baseUrl,
        encryptedApiKey,
        iv,
        tag,
        temperature: (model as any).temperature ?? 0.7,
        maxTokens: (model as any).maxTokens ?? 4096,
        thinkingMode,
        isDefault: false,
      },
    });
    const cfg = await this.prisma.appConfig.findUnique({ where: { id: 'default' } });
    if (!cfg?.defaultModelId) {
      await this.prisma.appConfig.upsert({
        where: { id: 'default' },
        update: { defaultModelId: id },
        create: { id: 'default', defaultModelId: id },
      });
    }
    return this.readRaw();
  }

  async remove(id: string) {
    await this.prisma.modelRegistry.delete({ where: { id } });
    const cfg = await this.prisma.appConfig.findUnique({ where: { id: 'default' } });
    if (cfg?.defaultModelId === id) {
      const first = await this.prisma.modelRegistry.findFirst();
      await this.prisma.appConfig.update({ where: { id: 'default' }, data: { defaultModelId: first?.id } });
    }
    return this.readRaw();
  }

  async setDefault(id: string) {
    await this.prisma.appConfig.upsert({
      where: { id: 'default' },
      update: { defaultModelId: id },
      create: { id: 'default', defaultModelId: id },
    });
    return this.readRaw();
  }

  async listTools() {
    const tools = await this.prisma.toolRegistry.findMany();
    return tools.map((t) => ({ ...t, parameters: JSON.parse(t.parameters) }));
  }

  async upsertTool(tool: any) {
    const id = tool.id || tool.name || `tool_${Date.now()}`;
    await this.prisma.toolRegistry.upsert({
      where: { id },
      update: {
        name: tool.name || id,
        description: tool.description || '',
        parameters: JSON.stringify(tool.parameters || { type: 'object', properties: {} }),
        enabled: tool.enabled ?? true,
        endpoint: tool.endpoint,
        mockHandler: tool.mockHandler,
      },
      create: {
        id,
        name: tool.name || id,
        description: tool.description || '',
        parameters: JSON.stringify(tool.parameters || { type: 'object', properties: {} }),
        enabled: tool.enabled ?? true,
        endpoint: tool.endpoint,
        mockHandler: tool.mockHandler,
      },
    });
    return this.listTools();
  }

  async removeTool(id: string) {
    await this.prisma.toolRegistry.delete({ where: { id } });
    return this.listTools();
  }

  // for LlmService to get full models with decrypted keys
  async getAllDecrypted(): Promise<StoredModel[]> {
    const models = await this.prisma.modelRegistry.findMany();
    return models.map((m) => this.decryptModel(m));
  }
}
