import { Module } from '@nestjs/common';
import { PrismaModule } from './common/prisma.module';
import { LlmModule } from './modules/llm/llm.module';
import { ToolModule } from './modules/tool/tool.module';
import { AgentModule } from './modules/agent/agent.module';
import { SessionModule } from './modules/session/session.module';
import { ConfigModule } from './modules/config/config.module';

@Module({
  imports: [PrismaModule, LlmModule, ToolModule, AgentModule, SessionModule, ConfigModule],
})
export class AppModule {}
