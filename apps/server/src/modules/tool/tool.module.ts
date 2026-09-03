import { Module } from '@nestjs/common';
import { ToolService } from './tool.service';
import { TodoService } from './todo.service';

@Module({ providers: [ToolService, TodoService], exports: [ToolService, TodoService] })
export class ToolModule {}
