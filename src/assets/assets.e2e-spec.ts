
import 'dotenv/config';

import {
  Test,
  TestingModule,
} from '@nestjs/testing';

import {
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service.js';

import request from 'supertest';
import { App } from 'supertest/types.js';

import { AppModule } from '../app.module.js';

describe('Assets API E2E Tests', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let jwtService: JwtService;

  let issuerId: string;
  let secondIssuerId: string;
  let complianceOfficerId: string;
  let adminId: string;

  let issuerToken: string;
  let secondIssuerToken: string;
  let complianceOfficerToken: string;
  let adminToken: string;

  let archivedAssetId: string;

  let originalDatabaseUrl: string | undefined;

  let assetCounter = 0;

  const createAssetInDatabase = async (
    ownerId: string,
    status = 'DRAFT',
  ) => {
    assetCounter++;

    return prisma.asset.create({
      data: {
        name: `E2E Test Asset ${assetCounter}`,
        symbol: `E2E_${Date.now()}_${assetCounter}`,
        assetType: 'REAL_ESTATE',
        description: 'Asset created for E2E testing',
        totalSupply: 1000,
        status,
        ownerId,
      },
    });
  };

  const auth = (token: string) => ({
    Authorization: `Bearer ${token}`,
  });

  beforeAll(async () => {
    originalDatabaseUrl = process.env.DATABASE_URL;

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
      }),
    );

    await app.init();

    prisma = app.get(PrismaService);
    jwtService = app.get(JwtService);

    // Create test users.
    const issuer = await prisma.user.create({
      data: {
        name: 'E2E Issuer',
        email: `e2e-issuer-${Date.now()}@test.com`,
        passwordHash: 'e2e-test-password-hash',
        role: 'ISSUER',
      },
    });

    const secondIssuer = await prisma.user.create({
      data: {
        name: 'E2E Second Issuer',
        email: `e2e-second-issuer-${Date.now()}@test.com`,
        passwordHash: 'e2e-test-password-hash',
        role: 'ISSUER',
      },
    });

    const complianceOfficer = await prisma.user.create({
      data: {
        name: 'E2E Compliance Officer',
        email: `e2e-compliance-${Date.now()}@test.com`,
        passwordHash: 'e2e-test-password-hash',
        role: 'COMPLIANCE_OFFICER',
      },
    });

    const admin = await prisma.user.create({
      data: {
        name: 'E2E Admin',
        email: `e2e-admin-${Date.now()}@test.com`,
        passwordHash: 'e2e-test-password-hash',
        role: 'ADMIN',
      },
    });

    issuerId = issuer.id;
    secondIssuerId = secondIssuer.id;
    complianceOfficerId = complianceOfficer.id;
    adminId = admin.id;

    // Generate real JWT tokens.
    issuerToken = await jwtService.signAsync({
      sub: issuer.id,
      email: issuer.email,
      role: issuer.role,
    });

    secondIssuerToken = await jwtService.signAsync({
      sub: secondIssuer.id,
      email: secondIssuer.email,
      role: secondIssuer.role,
    });

    complianceOfficerToken = await jwtService.signAsync({
      sub: complianceOfficer.id,
      email: complianceOfficer.email,
      role: complianceOfficer.role,
    });

    adminToken = await jwtService.signAsync({
      sub: admin.id,
      email: admin.email,
      role: admin.role,
    });
  });

  afterAll(async () => {
    if (prisma) {
      const assets = await prisma.asset.findMany({
        where: {
          ownerId: {
            in: [
              issuerId,
              secondIssuerId,
              complianceOfficerId,
              adminId,
            ].filter(Boolean),
          },
        },
        select: {
          id: true,
        },
      });

      const assetIds = assets.map((asset) => asset.id);

      if (assetIds.length > 0) {
        await prisma.auditLog.deleteMany({
          where: {
            assetId: {
              in: assetIds,
            },
          },
        });

        await prisma.asset.deleteMany({
          where: {
            id: {
              in: assetIds,
            },
          },
        });
      }

      await prisma.user.deleteMany({
        where: {
          id: {
            in: [
              issuerId,
              secondIssuerId,
              complianceOfficerId,
              adminId,
            ].filter(Boolean),
          },
        },
      });
    }

    if (app) {
      await app.close();
    }

    // Restore original environment variable.
    if (originalDatabaseUrl) {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  // 1. Authentication
  it('should reject requests without JWT', async () => {
    await request(app.getHttpServer())
      .get('/api/assets')
      .expect(401);
  });

  // 2. All authenticated users can list active assets.
  it('should allow ISSUER to list assets', async () => {
    await request(app.getHttpServer())
      .get('/api/assets')
      .set(auth(issuerToken))
      .expect(200);
  });

  // 3. ISSUER cannot view archived assets.
  it('should reject archived asset access for ISSUER', async () => {
    await request(app.getHttpServer())
      .get('/api/assets/archived')
      .set(auth(issuerToken))
      .expect(403);
  });

  // 4. ADMIN can view archived assets.
  it('should allow ADMIN to list archived assets', async () => {
    await request(app.getHttpServer())
      .get('/api/assets/archived')
      .set(auth(adminToken))
      .expect(200);
  });

  // 5. ISSUER cannot view audit logs.
  it('should reject audit log access for ISSUER', async () => {
    const asset = await createAssetInDatabase(issuerId);

    await request(app.getHttpServer())
      .get(`/api/assets/${asset.id}/audit-logs`)
      .set(auth(issuerToken))
      .expect(403);
  });

  // 6. Create asset.
  it('should allow ISSUER to create an asset', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/assets')
      .set(auth(issuerToken))
      .send({
        name: 'E2E Created Property',
        symbol: `CREATE_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        description: 'E2E asset creation',
        totalSupply: 1000,
      })
      .expect(201);

    expect(response.body).toBeDefined();
  });

  // 7. Invalid asset data.
  it('should reject invalid asset creation data', async () => {
    await request(app.getHttpServer())
      .post('/api/assets')
      .set(auth(issuerToken))
      .send({
        name: '',
        symbol: '',
        assetType: '',
        totalSupply: -10,
      })
      .expect(400);
  });

  // 8. Ownership protection.
  it('should prevent another ISSUER from updating an asset', async () => {
    const asset = await createAssetInDatabase(issuerId);

    await request(app.getHttpServer())
      .patch(`/api/assets/${asset.id}`)
      .set(auth(secondIssuerToken))
      .send({
        name: 'Unauthorized Update',
      })
      .expect(403);
  });

  // 9. Owner can update own asset.
  it('should allow the owner to update a DRAFT asset', async () => {
    const asset = await createAssetInDatabase(issuerId);

    await request(app.getHttpServer())
      .patch(`/api/assets/${asset.id}`)
      .set(auth(issuerToken))
      .send({
        name: 'Updated E2E Asset',
      })
      .expect(200);

    const updated = await prisma.asset.findUnique({
      where: {
        id: asset.id,
      },
    });

    expect(updated?.name).toBe('Updated E2E Asset');
  });

  // 10. Submit asset for review.
  it('should allow ISSUER to submit an asset for review', async () => {
    const asset = await createAssetInDatabase(issuerId);

    await request(app.getHttpServer())
      .patch(`/api/assets/${asset.id}/submit-for-review`)
      .set(auth(issuerToken))
      .expect(200);

    const updated = await prisma.asset.findUnique({
      where: {
        id: asset.id,
      },
    });

    expect(updated?.status).toBe('PENDING_REVIEW');
  });

  // 11. ISSUER cannot approve assets.
  it('should reject ISSUER status updates', async () => {
    const asset = await createAssetInDatabase(
      issuerId,
      'PENDING_REVIEW',
    );

    await request(app.getHttpServer())
      .patch(`/api/assets/${asset.id}/status`)
      .set(auth(issuerToken))
      .send({
        status: 'APPROVED',
      })
      .expect(403);
  });

  // 12. ADMIN cannot use compliance status endpoint.
  it('should reject ADMIN status updates', async () => {
    const asset = await createAssetInDatabase(
      issuerId,
      'PENDING_REVIEW',
    );

    await request(app.getHttpServer())
      .patch(`/api/assets/${asset.id}/status`)
      .set(auth(adminToken))
      .send({
        status: 'APPROVED',
      })
      .expect(403);
  });

  // 13. Compliance officer can approve.
  it('should allow COMPLIANCE_OFFICER to approve an asset', async () => {
    const asset = await createAssetInDatabase(
      issuerId,
      'PENDING_REVIEW',
    );

    await request(app.getHttpServer())
      .patch(`/api/assets/${asset.id}/status`)
      .set(auth(complianceOfficerToken))
      .send({
        status: 'APPROVED',
      })
      .expect(200);

    const updated = await prisma.asset.findUnique({
      where: {
        id: asset.id,
      },
    });

    expect(updated?.status).toBe('APPROVED');
  });

  // 14. Compliance officer can view audit logs.
  it('should allow COMPLIANCE_OFFICER to view audit logs', async () => {
    const asset = await createAssetInDatabase(issuerId);

    await request(app.getHttpServer())
      .get(`/api/assets/${asset.id}/audit-logs`)
      .set(auth(complianceOfficerToken))
      .expect(200);
  });

  // 15. ISSUER cannot archive assets.
  it('should reject asset archiving by ISSUER', async () => {
    const asset = await createAssetInDatabase(issuerId);

    await request(app.getHttpServer())
      .delete(`/api/assets/${asset.id}`)
      .set(auth(issuerToken))
      .expect(403);
  });

  // 16. ADMIN can archive assets.
  it('should allow ADMIN to archive an asset', async () => {
    const asset = await createAssetInDatabase(issuerId);

    archivedAssetId = asset.id;

    await request(app.getHttpServer())
      .delete(`/api/assets/${asset.id}`)
      .set(auth(adminToken))
      .expect(200);

    const archived = await prisma.asset.findUnique({
      where: {
        id: asset.id,
      },
    });

    expect(archived?.archivedAt).not.toBeNull();
  });

  // 17. Archived asset appears in archived list.
  it('should include archived assets in ADMIN archived list', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/assets/archived')
      .set(auth(adminToken))
      .expect(200);

    expect(
      response.body.some(
        (asset: { id: string }) => asset.id === archivedAssetId,
      ),
    ).toBe(true);
  });

  // 18. ADMIN can restore archived asset.
  it('should allow ADMIN to restore an archived asset', async () => {
    await request(app.getHttpServer())
      .patch(`/api/assets/${archivedAssetId}/restore`)
      .set(auth(adminToken))
      .expect(200);

    const restored = await prisma.asset.findUnique({
      where: {
        id: archivedAssetId,
      },
    });

    expect(restored?.archivedAt).toBeNull();
  });

  // 19. Invalid status validation.
  it('should reject an invalid asset status', async () => {
    const asset = await createAssetInDatabase(
      issuerId,
      'PENDING_REVIEW',
    );

    await request(app.getHttpServer())
      .patch(`/api/assets/${asset.id}/status`)
      .set(auth(complianceOfficerToken))
      .send({
        status: 'INVALID_STATUS',
      })
      .expect(400);
  });

  // 20. Missing asset.
  it('should return 404 when updating a missing asset', async () => {
    await request(app.getHttpServer())
      .patch('/api/assets/nonexistent-asset-id')
      .set(auth(issuerToken))
      .send({
        name: 'Missing Asset',
      })
      .expect(404);
  });
});
