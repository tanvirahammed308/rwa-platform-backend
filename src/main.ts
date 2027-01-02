
import 'dotenv/config';

import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';

import helmet from 'helmet';

import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // 1. Security headers
  app.use(helmet());

  // 2. CORS configuration
  const frontendUrl =
    process.env.FRONTEND_URL || 'http://localhost:3000';

  const allowedOrigins = [
    frontendUrl,
    'http://localhost:5173',
  ];

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(
          new Error(`CORS blocked for origin: ${origin}`),
          false,
        );
      }
    },

    methods: [
      'GET',
      'POST',
      'PUT',
      'PATCH',
      'DELETE',
      'OPTIONS',
    ],

    allowedHeaders: [
      'Content-Type',
      'Authorization',
    ],

    credentials: true,
  });

  // 3. Global API prefix
  app.setGlobalPrefix('api');

  // 4. Global validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // 5. Start server
  const port = Number(process.env.PORT) || 7000;

  await app.listen(port);

  console.log(
    `Application running on: http://localhost:${port}/api`,
  );

  console.log(`Allowed frontend origin: ${frontendUrl}`);
}

await bootstrap();
