
import 'dotenv/config';

import {
  Test,
  TestingModule,
} from '@nestjs/testing';

import {
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';
import { AppModule } from '../app.module.js';

import request from 'supertest';
import { App } from 'supertest/types.js';

import {
  beforeAll,
  afterAll,
  describe,
  it,
  expect,
} from 'vitest';

describe('Auth API E2E Tests', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  let originalDatabaseUrl: string | undefined;
  let originalJwtSecret: string | undefined;

  const emailPrefix = `auth-e2e-${Date.now()}-`;

  let testIpCounter = 1;

  const nextTestIp = () => {
    const ip = `198.18.0.${testIpCounter}`;
    testIpCounter++;

    return ip;
  };

  const registerUser = async (email: string) => {
    return request(app.getHttpServer())
      .post('/api/auth/register')
      .set('X-Forwarded-For', nextTestIp())
      .send({
        name: 'Auth E2E User',
        email,
        password: 'Password123!',
      });
  };

  beforeAll(async () => {
    originalDatabaseUrl = process.env.DATABASE_URL;
    originalJwtSecret = process.env.JWT_SECRET;

    if (!originalDatabaseUrl) {
      throw new Error('DATABASE_URL is missing');
    }

    const databaseUrl = new URL(originalDatabaseUrl);

    if (databaseUrl.pathname !== '/rwa_platform') {
      throw new Error(
        'Safety check failed: expected rwa_platform as the original database',
      );
    }

    // Use a separate database for E2E tests.
    databaseUrl.pathname = '/rwa_platform_test';

    process.env.DATABASE_URL = databaseUrl.toString();

    // Use a test-only secret if JWT_SECRET is missing.
    if (!process.env.JWT_SECRET) {
      process.env.JWT_SECRET =
        'rwa-e2e-test-secret-at-least-32-characters-long';
    }

    try {
      const moduleFixture: TestingModule =
        await Test.createTestingModule({
          imports: [AppModule],
        }).compile();

      app = moduleFixture.createNestApplication();

      app.setGlobalPrefix('api');

      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          transform: true,
          forbidNonWhitelisted: true,
        }),
      );

      // Trust forwarded test IPs for throttler isolation.
      app.getHttpAdapter()
        .getInstance()
        .set('trust proxy', true);

      await app.init();

      prisma = app.get(PrismaService);

      // Verify that the test database is being used.
      const result = await prisma.$queryRaw<
        Array<{ database: string }>
      >`SELECT current_database() AS database`;

      if (result[0]?.database !== 'rwa_platform_test') {
        throw new Error(
          'Safety check failed: E2E tests must use rwa_platform_test',
        );
      }
    } catch (error) {
      if (app) {
        await app.close();
      }

      process.env.DATABASE_URL = originalDatabaseUrl;

      if (originalJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = originalJwtSecret;
      }

      throw error;
    }
  });

  afterAll(async () => {
    try {
      if (prisma) {
        // Delete only users created by this E2E test.
        await prisma.user.deleteMany({
          where: {
            email: {
              startsWith: emailPrefix,
            },
          },
        });
      }
    } finally {
      if (app) {
        await app.close();
      }

      if (originalDatabaseUrl !== undefined) {
        process.env.DATABASE_URL = originalDatabaseUrl;
      }

      if (originalJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = originalJwtSecret;
      }
    }
  });

  describe('POST /api/auth/register', () => {
    it('should successfully register a new user', async () => {
      const email = `${emailPrefix}register@example.com`;

      const response = await registerUser(email);

      expect(response.status).toBe(201);

      expect(response.body.message).toBe(
        'User registered successfully',
      );

      expect(response.body.data).toMatchObject({
        name: 'Auth E2E User',
        email,
        role: 'ISSUER',
      });

      expect(response.body.data.id).toBeDefined();

      expect(response.body.data).not.toHaveProperty(
        'passwordHash',
      );
    });

    it('should reject an already registered email', async () => {
      const email = `${emailPrefix}duplicate@example.com`;

      const firstResponse = await registerUser(email);

      expect(firstResponse.status).toBe(201);

      const secondResponse = await registerUser(email);

      expect(secondResponse.status).toBe(409);

      expect(secondResponse.body.message).toBe(
        'Email already registered',
      );
    });

    it('should reject an invalid email', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/auth/register')
        .set('X-Forwarded-For', nextTestIp())
        .send({
          name: 'Auth E2E User',
          email: 'invalid-email',
          password: 'Password123!',
        });

      expect(response.status).toBe(400);
    });

    it('should reject a password shorter than 8 characters', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/auth/register')
        .set('X-Forwarded-For', nextTestIp())
        .send({
          name: 'Auth E2E User',
          email: `${emailPrefix}short@example.com`,
          password: '1234567',
        });

      expect(response.status).toBe(400);
    });

    it('should reject unexpected request properties', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/auth/register')
        .set('X-Forwarded-For', nextTestIp())
        .send({
          name: 'Auth E2E User',
          email: `${emailPrefix}extra@example.com`,
          password: 'Password123!',
          isAdmin: true,
        });

      expect(response.status).toBe(400);
    });
  });

  describe('POST /api/auth/login', () => {
    it('should successfully login and return an access token', async () => {
      const email = `${emailPrefix}login@example.com`;

      const registration = await registerUser(email);

      expect(registration.status).toBe(201);

      const response = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', nextTestIp())
        .send({
          email,
          password: 'Password123!',
        });

      expect(response.status).toBe(200);

      expect(response.body.message).toBe('Login successful');

      expect(response.body.accessToken).toBeDefined();

      expect(response.body.tokenType).toBe('Bearer');

      expect(response.body.expiresIn).toBe('1d');

      expect(response.body.user).toMatchObject({
        email,
        role: 'ISSUER',
      });

      expect(response.body.user).not.toHaveProperty(
        'passwordHash',
      );
    });

    it('should reject an incorrect password', async () => {
      const email = `${emailPrefix}wrong-password@example.com`;

      const registration = await registerUser(email);

      expect(registration.status).toBe(201);

      const response = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', nextTestIp())
        .send({
          email,
          password: 'WrongPassword123!',
        });

      expect(response.status).toBe(401);

      expect(response.body.message).toBe(
        'Invalid email or password',
      );
    });

    it('should reject an unknown email', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', nextTestIp())
        .send({
          email: `${emailPrefix}unknown@example.com`,
          password: 'Password123!',
        });

      expect(response.status).toBe(401);

      expect(response.body.message).toBe(
        'Invalid email or password',
      );
    });
  });

  describe('JWT Database Revalidation Security', () => {
    it('should reject an old token after the user role changes', async () => {
      const email = `${emailPrefix}role-change@example.com`;

      const registration = await registerUser(email);

      expect(registration.status).toBe(201);

      const loginResponse = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', nextTestIp())
        .send({
          email,
          password: 'Password123!',
        });

      expect(loginResponse.status).toBe(200);

      const oldToken = loginResponse.body.accessToken as string;

      expect(oldToken).toBeDefined();

      // Confirm the token works before changing the role.
      const validResponse = await request(app.getHttpServer())
        .get('/api/assets')
        .set('Authorization', `Bearer ${oldToken}`)
        .set('X-Forwarded-For', nextTestIp());

      expect(validResponse.status).toBe(200);

      // Change the user's role directly in the test database.
      await prisma.user.update({
        where: { email },
        data: { role: 'ADMIN' },
      });

      // The old token still contains ISSUER and must be rejected.
      const oldTokenResponse = await request(app.getHttpServer())
        .get('/api/assets')
        .set('Authorization', `Bearer ${oldToken}`)
        .set('X-Forwarded-For', nextTestIp());

      expect(oldTokenResponse.status).toBe(401);
    });

    it('should reject an old token after the user is deleted', async () => {
      const email = `${emailPrefix}deleted-user@example.com`;

      const registration = await registerUser(email);

      expect(registration.status).toBe(201);

      const loginResponse = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', nextTestIp())
        .send({
          email,
          password: 'Password123!',
        });

      expect(loginResponse.status).toBe(200);

      const oldToken = loginResponse.body.accessToken as string;

      expect(oldToken).toBeDefined();

      // Confirm the token works before deleting the user.
      const validResponse = await request(app.getHttpServer())
        .get('/api/assets')
        .set('Authorization', `Bearer ${oldToken}`)
        .set('X-Forwarded-For', nextTestIp());

      expect(validResponse.status).toBe(200);

      // Delete only this test user.
      await prisma.user.delete({
        where: { email },
      });

      // The deleted user's old token must be rejected.
      const deletedUserResponse = await request(app.getHttpServer())
        .get('/api/assets')
        .set('Authorization', `Bearer ${oldToken}`)
        .set('X-Forwarded-For', nextTestIp());

      expect(deletedUserResponse.status).toBe(401);
    });
  });
});
