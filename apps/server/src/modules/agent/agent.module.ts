import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module';
import { ToolModule } from '../tool/tool.module';
import { AgentService } from './agent.service';
import { AgentController } from './agent.controller';

@Module({
  imports: [LlmModule, ToolModule],
  providers: [AgentService],
  controllers: [AgentController],
})
export class AgentModule {}
