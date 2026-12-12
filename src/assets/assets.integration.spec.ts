
import 'dotenv/config';

import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
} from 'vitest';

import {
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

import { AssetsService } from './assets.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';

describe('AssetsService PostgreSQL Integration Test', () => {
  let prisma: PrismaService;
  let assetsService: AssetsService;

  let assetId: string | undefined;
  let restoreAssetId: string | undefined;
  let updateAssetId: string | undefined;
  let updateStatusAssetId: string | undefined;
  let submitAssetId: string | undefined;

  // TEST 23
  let restoreSuccessAssetId: string | undefined;
  let restoreSuccessUserId: string | undefined;

  // TEST 24
  let restoreNotArchivedAssetId: string | undefined;

  // TEST 26
  let restoreAgainAssetId: string | undefined;
  let restoreAgainUserId: string | undefined;

  // TEST 27
  let archiveAgainAssetId: string | undefined;

  // TEST 28
  let archiveSuccessAssetId: string | undefined;
  let archiveSuccessUserId: string | undefined;

  // TEST 29
  let concurrentArchiveAssetId: string | undefined;
  let concurrentArchiveUserId: string | undefined;

  // TEST 30
  let concurrentRestoreAssetId: string | undefined;
  let concurrentRestoreUserId: string | undefined;

  let originalDatabaseUrl: string | undefined;

  beforeAll(async () => {
    originalDatabaseUrl = process.env.DATABASE_URL;

    if (!originalDatabaseUrl) {
      throw new Error('DATABASE_URL is not configured');
    }

    const testUrl = new URL(originalDatabaseUrl);

    if (testUrl.pathname !== '/rwa_platform') {
      throw new Error('Unexpected source database');
    }

    testUrl.pathname = '/rwa_platform_test';

    process.env.DATABASE_URL = testUrl.toString();

    prisma = new PrismaService();

    await prisma.$connect();

    assetsService = new AssetsService(prisma);
  });

  afterAll(async () => {
    try {
      if (assetId) {
        await prisma.asset.deleteMany({
          where: { id: assetId },
        });
      }

      if (restoreAssetId) {
        await prisma.asset.deleteMany({
          where: { id: restoreAssetId },
        });
      }

      if (updateAssetId) {
        await prisma.asset.deleteMany({
          where: { id: updateAssetId },
        });
      }

      if (updateStatusAssetId) {
        await prisma.asset.deleteMany({
          where: { id: updateStatusAssetId },
        });
      }

      if (submitAssetId) {
        await prisma.asset.deleteMany({
          where: { id: submitAssetId },
        });
      }

      // TEST 23 cleanup
      if (restoreSuccessAssetId) {
        await prisma.auditLog.deleteMany({
          where: { assetId: restoreSuccessAssetId },
        });

        await prisma.asset.deleteMany({
          where: { id: restoreSuccessAssetId },
        });
      }

      if (restoreSuccessUserId) {
        await prisma.user.deleteMany({
          where: { id: restoreSuccessUserId },
        });
      }

      // TEST 24 cleanup
      if (restoreNotArchivedAssetId) {
        await prisma.auditLog.deleteMany({
          where: { assetId: restoreNotArchivedAssetId },
        });

        await prisma.asset.deleteMany({
          where: { id: restoreNotArchivedAssetId },
        });
      }

      // TEST 26 cleanup
      if (restoreAgainAssetId) {
        await prisma.auditLog.deleteMany({
          where: { assetId: restoreAgainAssetId },
        });

        await prisma.asset.deleteMany({
          where: { id: restoreAgainAssetId },
        });
      }

      if (restoreAgainUserId) {
        await prisma.user.deleteMany({
          where: { id: restoreAgainUserId },
        });
      }

      // TEST 27 cleanup
      if (archiveAgainAssetId) {
        await prisma.auditLog.deleteMany({
          where: { assetId: archiveAgainAssetId },
        });

        await prisma.asset.deleteMany({
          where: { id: archiveAgainAssetId },
        });
      }

      // TEST 28 cleanup
      if (archiveSuccessAssetId) {
        await prisma.auditLog.deleteMany({
          where: { assetId: archiveSuccessAssetId },
        });

        await prisma.asset.deleteMany({
          where: { id: archiveSuccessAssetId },
        });
      }

      if (archiveSuccessUserId) {
        await prisma.user.deleteMany({
          where: { id: archiveSuccessUserId },
        });
      }

      // TEST 29 cleanup
      if (concurrentArchiveAssetId) {
        await prisma.auditLog.deleteMany({
          where: { assetId: concurrentArchiveAssetId },
        });

        await prisma.asset.deleteMany({
          where: { id: concurrentArchiveAssetId },
        });
      }

      if (concurrentArchiveUserId) {
        await prisma.user.deleteMany({
          where: { id: concurrentArchiveUserId },
        });
      }

      // TEST 30 cleanup
      if (concurrentRestoreAssetId) {
        await prisma.auditLog.deleteMany({
          where: { assetId: concurrentRestoreAssetId },
        });

        await prisma.asset.deleteMany({
          where: { id: concurrentRestoreAssetId },
        });
      }

      if (concurrentRestoreUserId) {
        await prisma.user.deleteMany({
          where: { id: concurrentRestoreUserId },
        });
      }
    } finally {
      if (prisma) {
        await prisma.$disconnect();
      }

      if (originalDatabaseUrl) {
        process.env.DATABASE_URL = originalDatabaseUrl;
      }
    }
  });

  // ==========================================
  // TEST 18: Archive Transaction Rollback
  // ==========================================

  it('should rollback asset archive when audit log creation fails', async () => {
    const asset = await prisma.asset.create({
      data: {
        name: 'Transaction Rollback Test Asset',
        symbol: `ROLLBACK_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
      },
    });

    assetId = asset.id;

    let caughtError: unknown;

    try {
      await assetsService.remove(
        asset.id,
        'nonexistent-rollback-test-user',
      );
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(
      Prisma.PrismaClientKnownRequestError,
    );

    expect(
      (caughtError as Prisma.PrismaClientKnownRequestError).code,
    ).toBe('P2003');

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    expect(persistedAsset).not.toBeNull();
    expect(persistedAsset?.archivedAt).toBeNull();

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(0);
  }, 30000);

  // ==========================================
  // TEST 19: Restore Transaction Rollback
  // ==========================================

  it('should rollback asset restore when audit log creation fails', async () => {
    const originalArchivedAt = new Date();

    const asset = await prisma.asset.create({
      data: {
        name: 'Restore Rollback Test Asset',
        symbol: `RESTORE_ROLLBACK_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
        archivedAt: originalArchivedAt,
      },
    });

    restoreAssetId = asset.id;

    let caughtError: unknown;

    try {
      await assetsService.restore(
        asset.id,
        'nonexistent-restore-test-user',
      );
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(
      Prisma.PrismaClientKnownRequestError,
    );

    expect(
      (caughtError as Prisma.PrismaClientKnownRequestError).code,
    ).toBe('P2003');

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    expect(persistedAsset).not.toBeNull();
    expect(persistedAsset?.archivedAt).not.toBeNull();

    expect(persistedAsset?.archivedAt?.getTime()).toBe(
      originalArchivedAt.getTime(),
    );

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(0);
  }, 30000);

  // ==========================================
  // TEST 20: Update Transaction Rollback
  // ==========================================

  it('should rollback asset update when audit log creation fails', async () => {
    const asset = await prisma.asset.create({
      data: {
        name: 'Update Rollback Original Name',
        symbol: `UPDATE_ROLLBACK_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
      },
    });

    updateAssetId = asset.id;

    const originalName = asset.name;

    let caughtError: unknown;

    try {
      await assetsService.update(
        asset.id,
        {
          name: 'Update Rollback Changed Name',
        },
        'nonexistent-update-test-user',
        'ADMIN',
      );
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(
      Prisma.PrismaClientKnownRequestError,
    );

    expect(
      (caughtError as Prisma.PrismaClientKnownRequestError).code,
    ).toBe('P2003');

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    expect(persistedAsset).not.toBeNull();
    expect(persistedAsset?.name).toBe(originalName);

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(0);
  }, 30000);

  // ==========================================
  // TEST 21: Status Update Transaction Rollback
  // ==========================================

  it('should rollback asset status update when audit log creation fails', async () => {
    const asset = await prisma.asset.create({
      data: {
        name: 'Status Update Rollback Test Asset',
        symbol: `STATUS_ROLLBACK_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
        status: 'PENDING_REVIEW',
      },
    });

    updateStatusAssetId = asset.id;

    const originalStatus = asset.status;

    let caughtError: unknown;

    try {
      await assetsService.updateStatus(
        asset.id,
        {
          status: 'APPROVED',
        },
        'nonexistent-status-test-user',
      );
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(
      Prisma.PrismaClientKnownRequestError,
    );

    expect(
      (caughtError as Prisma.PrismaClientKnownRequestError).code,
    ).toBe('P2003');

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    expect(persistedAsset).not.toBeNull();
    expect(persistedAsset?.status).toBe(originalStatus);
    expect(persistedAsset?.status).toBe('PENDING_REVIEW');

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(0);
  }, 30000);

  // ==========================================
  // TEST 22: Submit For Review Transaction Rollback
  // ==========================================

  it('should rollback asset submission when audit log creation fails', async () => {
    const asset = await prisma.asset.create({
      data: {
        name: 'Submit Review Rollback Test Asset',
        symbol: `SUBMIT_ROLLBACK_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
        status: 'DRAFT',
      },
    });

    submitAssetId = asset.id;

    const originalStatus = asset.status;

    let caughtError: unknown;

    try {
      await assetsService.submitForReview(
        asset.id,
        'nonexistent-submit-test-user',
        'ADMIN',
      );
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(
      Prisma.PrismaClientKnownRequestError,
    );

    expect(
      (caughtError as Prisma.PrismaClientKnownRequestError).code,
    ).toBe('P2003');

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    expect(persistedAsset).not.toBeNull();
    expect(persistedAsset?.status).toBe(originalStatus);
    expect(persistedAsset?.status).toBe('DRAFT');

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(0);
  }, 30000);

  // ==========================================
  // TEST 23: Successful Asset Restore
  // ==========================================

  it('should successfully restore an archived asset and create an audit log', async () => {
    const user = await prisma.user.create({
      data: {
        name: 'Restore Integration Test User',
        email: `restore-test-${Date.now()}@example.com`,
        passwordHash: 'temporary-test-hash',
        role: 'ADMIN',
      },
    });

    restoreSuccessUserId = user.id;

    const originalArchivedAt = new Date();

    const asset = await prisma.asset.create({
      data: {
        name: 'Successful Restore Integration Test Asset',
        symbol: `RESTORE_SUCCESS_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
        archivedAt: originalArchivedAt,
        status: 'DRAFT',
      },
    });

    restoreSuccessAssetId = asset.id;

    const result = await assetsService.restore(
      asset.id,
      user.id,
    );

    expect(result.message).toBe('Asset restored successfully');

    expect(result.data).not.toBeNull();
    expect(result.data?.id).toBe(asset.id);
    expect(result.data?.archivedAt).toBeNull();

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    expect(persistedAsset).not.toBeNull();
    expect(persistedAsset?.archivedAt).toBeNull();

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].userId).toBe(user.id);
    expect(auditLogs[0].action).toBe('ASSET_RESTORED');

    expect(auditLogs[0].oldStatus).toBe('DRAFT');
    expect(auditLogs[0].newStatus).toBe('DRAFT');

    expect(auditLogs[0].changes).toEqual({
      archivedAt: {
        old: originalArchivedAt.toISOString(),
        new: null,
      },
    });
  }, 30000);

  // ==========================================
  // TEST 24: Restore Non-Archived Asset
  // ==========================================

  it('should reject restoring an asset that is not archived', async () => {
    const asset = await prisma.asset.create({
      data: {
        name: 'Non Archived Restore Test Asset',
        symbol: `NOT_ARCHIVED_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
        archivedAt: null,
        status: 'DRAFT',
      },
    });

    restoreNotArchivedAssetId = asset.id;

    let caughtError: unknown;

    try {
      await assetsService.restore(
        asset.id,
        'nonexistent-restore-test-user',
      );
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(
      BadRequestException,
    );

    expect(
      (caughtError as BadRequestException).message,
    ).toBe('Asset is not archived');

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    expect(persistedAsset).not.toBeNull();
    expect(persistedAsset?.archivedAt).toBeNull();

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(0);
  }, 30000);

  // ==========================================
  // TEST 25: Restore Non-Existing Asset
  // ==========================================

  it('should reject restoring an asset that does not exist', async () => {
    const nonexistentAssetId = `nonexistent-restore-${Date.now()}`;

    let caughtError: unknown;

    try {
      await assetsService.restore(
        nonexistentAssetId,
        'nonexistent-restore-test-user',
      );
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(
      NotFoundException,
    );

    expect(
      (caughtError as NotFoundException).message,
    ).toBe('Asset not found');

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: nonexistentAssetId },
    });

    expect(persistedAsset).toBeNull();

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: nonexistentAssetId },
    });

    expect(auditLogs).toHaveLength(0);
  }, 30000);

  // ==========================================
  // TEST 26: Prevent Double Restore
  // ==========================================

  it('should prevent restoring an already restored asset', async () => {
    const user = await prisma.user.create({
      data: {
        name: 'Double Restore Integration Test User',
        email: `double-restore-${Date.now()}@example.com`,
        passwordHash: 'temporary-test-hash',
        role: 'ADMIN',
      },
    });

    restoreAgainUserId = user.id;

    const asset = await prisma.asset.create({
      data: {
        name: 'Double Restore Test Asset',
        symbol: `DOUBLE_RESTORE_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
        archivedAt: new Date(),
        status: 'DRAFT',
      },
    });

    restoreAgainAssetId = asset.id;

    const firstResult = await assetsService.restore(
      asset.id,
      user.id,
    );

    expect(firstResult.message).toBe('Asset restored successfully');

    let caughtError: unknown;

    try {
      await assetsService.restore(asset.id, user.id);
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(
      BadRequestException,
    );

    expect(
      (caughtError as BadRequestException).message,
    ).toBe('Asset is not archived');

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    expect(persistedAsset).not.toBeNull();
    expect(persistedAsset?.archivedAt).toBeNull();

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].action).toBe('ASSET_RESTORED');
    expect(auditLogs[0].userId).toBe(user.id);
  }, 30000);

  // ==========================================
  // TEST 27: Prevent Double Archive
  // ==========================================

  it('should reject archiving an already archived asset', async () => {
    const originalArchivedAt = new Date();

    const asset = await prisma.asset.create({
      data: {
        name: 'Double Archive Test Asset',
        symbol: `DOUBLE_ARCHIVE_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
        archivedAt: originalArchivedAt,
        status: 'DRAFT',
      },
    });

    archiveAgainAssetId = asset.id;

    let caughtError: unknown;

    try {
      await assetsService.remove(
        asset.id,
        'nonexistent-double-archive-user',
      );
    } catch (error) {
      caughtError = error;
    }

    expect(caughtError).toBeInstanceOf(
      BadRequestException,
    );

    expect(
      (caughtError as BadRequestException).message,
    ).toBe('Asset is already archived');

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    expect(persistedAsset).not.toBeNull();

    expect(persistedAsset?.archivedAt?.getTime()).toBe(
      originalArchivedAt.getTime(),
    );

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(0);
  }, 30000);

  // ==========================================
  // TEST 28: Successful Asset Archive
  // ==========================================

  it('should successfully archive an asset and create an audit log', async () => {
    const user = await prisma.user.create({
      data: {
        name: 'Successful Archive Integration Test User',
        email: `archive-success-${Date.now()}@example.com`,
        passwordHash: 'temporary-test-hash',
        role: 'ADMIN',
      },
    });

    archiveSuccessUserId = user.id;

    const asset = await prisma.asset.create({
      data: {
        name: 'Successful Archive Integration Test Asset',
        symbol: `ARCHIVE_SUCCESS_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
        archivedAt: null,
        status: 'DRAFT',
      },
    });

    archiveSuccessAssetId = asset.id;

    const result = await assetsService.remove(
      asset.id,
      user.id,
    );

    expect(result.message).toBe('Asset archived successfully');

    if (!result.data) {
      throw new Error('Archived asset data was not returned');
    }

    expect(result.data.id).toBe(asset.id);
    expect(result.data.archivedAt).not.toBeNull();

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    if (!persistedAsset) {
      throw new Error('Archived asset was not found in the database');
    }

    if (!persistedAsset.archivedAt) {
      throw new Error('Asset archivedAt should not be null after archive');
    }

    const archivedAt = persistedAsset.archivedAt;

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].userId).toBe(user.id);
    expect(auditLogs[0].action).toBe('ASSET_ARCHIVED');

    expect(auditLogs[0].changes).toEqual({
      archivedAt: {
        old: null,
        new: archivedAt.toISOString(),
      },
    });
  }, 30000);

  // ==========================================
  // TEST 29: Concurrent Asset Archive
  // ==========================================

  it('should prevent two concurrent requests from archiving the same asset', async () => {
    const user = await prisma.user.create({
      data: {
        name: 'Concurrent Archive Integration Test User',
        email: `concurrent-archive-${Date.now()}@example.com`,
        passwordHash: 'temporary-test-hash',
        role: 'ADMIN',
      },
    });

    concurrentArchiveUserId = user.id;

    const asset = await prisma.asset.create({
      data: {
        name: 'Concurrent Archive Integration Test Asset',
        symbol: `CONCURRENT_ARCHIVE_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
        archivedAt: null,
        status: 'DRAFT',
      },
    });

    concurrentArchiveAssetId = asset.id;

    const results = await Promise.allSettled([
      assetsService.remove(asset.id, user.id),
      assetsService.remove(asset.id, user.id),
    ]);

    const successfulResults = results.filter(
      (result) => result.status === 'fulfilled',
    );

    const failedResults = results.filter(
      (result) => result.status === 'rejected',
    );

    expect(successfulResults).toHaveLength(1);
    expect(failedResults).toHaveLength(1);

    const failedResult = failedResults[0];

    if (!failedResult || failedResult.status !== 'rejected') {
      throw new Error('Expected one archive request to fail');
    }

    expect(
      failedResult.reason,
    ).toSatisfy(
      (error: unknown) =>
        error instanceof ConflictException ||
        error instanceof BadRequestException,
    );

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    if (!persistedAsset) {
      throw new Error('Concurrent archive asset was not found');
    }

    expect(persistedAsset.archivedAt).not.toBeNull();

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0].userId).toBe(user.id);
    expect(auditLogs[0].action).toBe('ASSET_ARCHIVED');
  }, 30000);

  // ==========================================
  // TEST 30: Concurrent Asset Restore
  // ==========================================

  it('should prevent two concurrent requests from restoring the same asset', async () => {
    // Step 1: Create a temporary ADMIN user.

    const user = await prisma.user.create({
      data: {
        name: 'Concurrent Restore Integration Test User',
        email: `concurrent-restore-${Date.now()}@example.com`,
        passwordHash: 'temporary-test-hash',
        role: 'ADMIN',
      },
    });

    concurrentRestoreUserId = user.id;

    // Step 2: Create an archived asset.

    const originalArchivedAt = new Date();

    const asset = await prisma.asset.create({
      data: {
        name: 'Concurrent Restore Integration Test Asset',
        symbol: `CONCURRENT_RESTORE_${Date.now()}`,
        assetType: 'REAL_ESTATE',
        ownerId: null,
        archivedAt: originalArchivedAt,
        status: 'DRAFT',
      },
    });

    concurrentRestoreAssetId = asset.id;

    // Step 3: Send two restore requests concurrently.

    const results = await Promise.allSettled([
      assetsService.restore(asset.id, user.id),
      assetsService.restore(asset.id, user.id),
    ]);

    // Step 4: Exactly one request should succeed.

    const successfulResults = results.filter(
      (result) => result.status === 'fulfilled',
    );

    const failedResults = results.filter(
      (result) => result.status === 'rejected',
    );

    expect(successfulResults).toHaveLength(1);
    expect(failedResults).toHaveLength(1);

    // Step 5: The other request must receive
    // an expected state/conflict error.

    const failedResult = failedResults[0];

    if (!failedResult || failedResult.status !== 'rejected') {
      throw new Error('Expected one restore request to fail');
    }

    expect(
      failedResult.reason,
    ).toSatisfy(
      (error: unknown) =>
        error instanceof ConflictException ||
        error instanceof BadRequestException,
    );

    // Step 6: Verify the persisted database state.

    const persistedAsset = await prisma.asset.findUnique({
      where: { id: asset.id },
    });

    if (!persistedAsset) {
      throw new Error('Concurrent restore asset was not found');
    }

    expect(persistedAsset.archivedAt).toBeNull();

    // Step 7: Verify exactly one restore audit log.

    const auditLogs = await prisma.auditLog.findMany({
      where: { assetId: asset.id },
    });

    expect(auditLogs).toHaveLength(1);

    expect(auditLogs[0].userId).toBe(user.id);
    expect(auditLogs[0].action).toBe('ASSET_RESTORED');

    expect(auditLogs[0].changes).toEqual({
      archivedAt: {
        old: originalArchivedAt.toISOString(),
        new: null,
      },
    });
  }, 30000);
});
