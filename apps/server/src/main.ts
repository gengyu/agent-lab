import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: true, credentials: true });
  app.setGlobalPrefix('api');
  const port = Number(process.env.PORT || 4783);
  await app.listen(port);
  console.log(`Server running on http://localhost:${port}/api`);
}
bootstrap();
