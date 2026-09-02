import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { ConfigService } from './config.service';

@Controller('config')
export class ConfigController {
  constructor(private cfg: ConfigService) {}

  @Get('models')
  async listModels() {
    return this.cfg.listMasked();
  }

  @Get('models/raw')
  async listModelsRaw() {
    return this.cfg.readRaw();
  }

  @Post('models')
  async upsertModel(@Body() body: any) {
    const res = await this.cfg.upsert(body);
    return res;
  }

  @Put('models/:id/default')
  async setDefault(@Param('id') id: string) {
    return this.cfg.setDefault(id);
  }

  @Delete('models/:id')
  async deleteModel(@Param('id') id: string) {
    return this.cfg.remove(id);
  }

  // Tools
  @Get('tools')
  async listTools() {
    return this.cfg.listTools();
  }

  @Post('tools')
  async upsertTool(@Body() body: any) {
    return this.cfg.upsertTool(body);
  }

  @Put('tools/:id')
  async updateTool(@Param('id') id: string, @Body() body: any) {
    return this.cfg.upsertTool({ ...body, id });
  }

  @Delete('tools/:id')
  async deleteTool(@Param('id') id: string) {
    return this.cfg.removeTool(id);
  }

  @Get('raw')
  async raw() {
    return this.cfg.readRaw();
  }
}
