
import { Test, TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';

import { AssetsService } from './assets.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('AssetsService', () => {
  let service: AssetsService;

  const prismaMock = {
    asset: {
      findMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AssetsService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
      ],
    }).compile();

    service = module.get<AssetsService>(AssetsService);
  });

  // TEST 1: findAll
  describe('findAll', () => {
    it('should return all active assets', async () => {
      const mockAssets = [
        {
          id: 'asset-1',
          name: 'Tokenized Gold Receipt',
          status: 'DRAFT',
        },
        {
          id: 'asset-2',
          name: 'Test Property',
          status: 'APPROVED',
        },
      ];

      prismaMock.asset.findMany.mockResolvedValue(mockAssets);

      const result = await service.findAll();

      expect(result).toEqual(mockAssets);

      expect(prismaMock.asset.findMany).toHaveBeenCalledWith({
        where: {
          archivedAt: null,
        },
        orderBy: {
          createdAt: 'desc',
        },
      });
    });
  });

  // TEST 2: findArchived
  describe('findArchived', () => {
    it('should return only archived assets', async () => {
      const mockAssets = [
        {
          id: 'asset-3',
          name: 'Archived Property',
          status: 'DRAFT',
          archivedAt: new Date(),
        },
      ];

      prismaMock.asset.findMany.mockResolvedValue(mockAssets);

      const result = await service.findArchived();

      expect(result).toEqual(mockAssets);

      expect(prismaMock.asset.findMany).toHaveBeenCalledWith({
        where: {
          archivedAt: {
            not: null,
          },
        },
        orderBy: {
          archivedAt: 'desc',
        },
      });
    });
  });

  // TEST 3: create
  describe('create', () => {
    it('should create an asset and its audit log', async () => {
      const createAssetDto = {
        name: 'Tokenized Gold Receipt',
        symbol: 'TGR',
        assetType: 'COMMODITY',
        description: 'Test gold asset',
        totalSupply: 1000,
      };

      const ownerId = 'user-123';

      const mockAsset = {
        id: 'asset-123',
        ...createAssetDto,
        ownerId,
        status: 'DRAFT',
      };

      const assetCreateMock = vi.fn().mockResolvedValue(mockAsset);

      const auditLogCreateMock = vi.fn().mockResolvedValue({
        id: 'audit-123',
      });

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              create: assetCreateMock,
            },
            auditLog: {
              create: auditLogCreateMock,
            },
          });
        },
      );

      const result = await service.create(
        createAssetDto as any,
        ownerId,
      );

      expect(result).toEqual({
        message: 'Asset created successfully',
        data: mockAsset,
      });

      expect(assetCreateMock).toHaveBeenCalledWith({
        data: {
          name: 'Tokenized Gold Receipt',
          symbol: 'TGR',
          assetType: 'COMMODITY',
          description: 'Test gold asset',
          totalSupply: 1000,
          ownerId: 'user-123',
        },
      });

      expect(auditLogCreateMock).toHaveBeenCalledWith({
        data: {
          assetId: 'asset-123',
          userId: 'user-123',
          action: 'ASSET_CREATED',
          oldStatus: 'NONE',
          newStatus: 'DRAFT',
        },
      });
    });
  });

  // TEST 4-11: update
  describe('update', () => {
    // TEST 4: Successful update
    it('should update an asset and create an audit log', async () => {
      const id = 'asset-123';
      const userId = 'user-123';
      const role = 'ISSUER';

      const updatedAt = new Date('2026-12-10T10:00:00Z');

      const existingAsset = {
        id,
        name: 'Tokenized Gold Receipt',
        symbol: 'TGR',
        assetType: 'COMMODITY',
        description: 'Old description',
        totalSupply: 1000,
        ownerId: userId,
        status: 'DRAFT',
        archivedAt: null,
        updatedAt,
      };

      const updateAssetDto = {
        name: 'Updated Gold Receipt',
        symbol: 'TGR',
        assetType: 'COMMODITY',
        description: 'Updated description',
        totalSupply: 2000,
      };

      const updatedAsset = {
        ...existingAsset,
        ...updateAssetDto,
      };

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValueOnce(existingAsset)
        .mockResolvedValueOnce(updatedAsset);

      const assetUpdateManyMock = vi.fn().mockResolvedValue({
        count: 1,
      });

      const auditLogCreateMock = vi.fn().mockResolvedValue({
        id: 'audit-456',
      });

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
              updateMany: assetUpdateManyMock,
            },
            auditLog: {
              create: auditLogCreateMock,
            },
          });
        },
      );

      const result = await service.update(
        id,
        updateAssetDto as any,
        userId,
        role,
      );

      expect(result).toEqual({
        message: 'Asset updated successfully',
        data: updatedAsset,
      });

      expect(assetUpdateManyMock).toHaveBeenCalledWith({
        where: {
          id,
          status: 'DRAFT',
          archivedAt: null,
          updatedAt,
          ownerId: userId,
        },
        data: {
          name: 'Updated Gold Receipt',
          symbol: 'TGR',
          assetType: 'COMMODITY',
          description: 'Updated description',
          totalSupply: 2000,
        },
      });

      expect(auditLogCreateMock).toHaveBeenCalledWith({
        data: {
          assetId: id,
          userId,
          action: 'ASSET_UPDATED',
          oldStatus: 'DRAFT',
          newStatus: 'DRAFT',
          changes: {
            name: {
              old: 'Tokenized Gold Receipt',
              new: 'Updated Gold Receipt',
            },
            description: {
              old: 'Old description',
              new: 'Updated description',
            },
            totalSupply: {
              old: '1000',
              new: '2000',
            },
          },
        },
      });
    });

    // TEST 5: Asset not found
    it('should throw NotFoundException when asset does not exist', async () => {
      const id = 'missing-asset';

      const assetFindUniqueMock = vi.fn().mockResolvedValue(null);

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
            },
          });
        },
      );

      await expect(
        service.update(
          id,
          { name: 'New name' } as any,
          'user-123',
          'ISSUER',
        ),
      ).rejects.toThrow('Asset not found');

      expect(assetFindUniqueMock).toHaveBeenCalledWith({
        where: { id },
      });
    });

    // TEST 6: Archived asset
    it('should throw BadRequestException when asset is archived', async () => {
      const archivedAsset = {
        id: 'asset-archived',
        name: 'Archived Property',
        ownerId: 'user-123',
        status: 'DRAFT',
        archivedAt: new Date(),
      };

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValue(archivedAsset);

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
            },
          });
        },
      );

      await expect(
        service.update(
          'asset-archived',
          { name: 'Updated Property' } as any,
          'user-123',
          'ISSUER',
        ),
      ).rejects.toThrow('Archived assets cannot be modified');
    });

    // TEST 7: Ownership protection
    it('should throw ForbiddenException when user tries to update another user asset', async () => {
      const existingAsset = {
        id: 'asset-456',
        name: 'Another User Property',
        ownerId: 'owner-456',
        status: 'DRAFT',
        archivedAt: null,
        updatedAt: new Date(),
      };

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValue(existingAsset);

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
            },
          });
        },
      );

      await expect(
        service.update(
          'asset-456',
          { name: 'Unauthorized Update' } as any,
          'user-123',
          'ISSUER',
        ),
      ).rejects.toThrow(
        'You can only update your own assets',
      );
    });

    // TEST 8: ADMIN ownership bypass
    it('should allow ADMIN to update another user asset', async () => {
      const id = 'asset-789';
      const adminId = 'admin-123';

      const updatedAt = new Date('2026-12-10T10:00:00Z');

      const existingAsset = {
        id,
        name: 'Owner Property',
        symbol: 'OP',
        assetType: 'REAL_ESTATE',
        description: 'Old description',
        totalSupply: 500,
        ownerId: 'owner-456',
        status: 'DRAFT',
        archivedAt: null,
        updatedAt,
      };

      const updateAssetDto = {
        name: 'Admin Updated Property',
      };

      const updatedAsset = {
        ...existingAsset,
        ...updateAssetDto,
      };

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValueOnce(existingAsset)
        .mockResolvedValueOnce(updatedAsset);

      const assetUpdateManyMock = vi.fn().mockResolvedValue({
        count: 1,
      });

      const auditLogCreateMock = vi.fn().mockResolvedValue({
        id: 'audit-admin-123',
      });

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
              updateMany: assetUpdateManyMock,
            },
            auditLog: {
              create: auditLogCreateMock,
            },
          });
        },
      );

      const result = await service.update(
        id,
        updateAssetDto as any,
        adminId,
        'ADMIN',
      );

      expect(result).toEqual({
        message: 'Asset updated successfully',
        data: updatedAsset,
      });

      expect(assetUpdateManyMock).toHaveBeenCalledWith({
        where: {
          id,
          status: 'DRAFT',
          archivedAt: null,
          updatedAt,
        },
        data: {
          name: 'Admin Updated Property',
          symbol: undefined,
          assetType: undefined,
          description: undefined,
          totalSupply: undefined,
        },
      });

      expect(auditLogCreateMock).toHaveBeenCalledWith({
        data: {
          assetId: id,
          userId: adminId,
          action: 'ASSET_UPDATED',
          oldStatus: 'DRAFT',
          newStatus: 'DRAFT',
          changes: {
            name: {
              old: 'Owner Property',
              new: 'Admin Updated Property',
            },
          },
        },
      });
    });

    // TEST 9: Only DRAFT assets can be updated
    it('should throw BadRequestException when updating a non-DRAFT asset', async () => {
      const existingAsset = {
        id: 'asset-approved',
        name: 'Approved Property',
        ownerId: 'user-123',
        status: 'APPROVED',
        archivedAt: null,
        updatedAt: new Date(),
      };

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValue(existingAsset);

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
            },
          });
        },
      );

      await expect(
        service.update(
          'asset-approved',
          { name: 'Updated Property' } as any,
          'user-123',
          'ISSUER',
        ),
      ).rejects.toThrow(
        'Only DRAFT assets can be edited',
      );
    });

    // TEST 10: No changes detected
    it('should return No changes detected when asset data remains unchanged', async () => {
      const existingAsset = {
        id: 'asset-unchanged',
        name: 'Tokenized Gold Receipt',
        symbol: 'TGR',
        assetType: 'COMMODITY',
        description: 'Gold asset',
        totalSupply: 1000,
        ownerId: 'user-123',
        status: 'DRAFT',
        archivedAt: null,
        updatedAt: new Date(),
      };

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValue(existingAsset);

      const assetUpdateManyMock = vi.fn();

      const auditLogCreateMock = vi.fn();

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
              updateMany: assetUpdateManyMock,
            },
            auditLog: {
              create: auditLogCreateMock,
            },
          });
        },
      );

      const result = await service.update(
        'asset-unchanged',
        {
          name: 'Tokenized Gold Receipt',
          symbol: 'TGR',
          assetType: 'COMMODITY',
          description: 'Gold asset',
          totalSupply: 1000,
        } as any,
        'user-123',
        'ISSUER',
      );

      expect(result).toEqual({
        message: 'No changes detected',
        data: existingAsset,
      });

      expect(assetUpdateManyMock).not.toHaveBeenCalled();

      expect(auditLogCreateMock).not.toHaveBeenCalled();
    });

    // TEST 11: Concurrent update protection
    it('should throw ConflictException when asset was modified by another user', async () => {
      const id = 'asset-concurrent';
      const userId = 'user-123';

      const oldUpdatedAt = new Date('2026-12-10T10:00:00Z');

      const existingAsset = {
        id,
        name: 'Original Property',
        symbol: 'OP',
        assetType: 'REAL_ESTATE',
        description: 'Original description',
        totalSupply: 1000,
        ownerId: userId,
        status: 'DRAFT',
        archivedAt: null,
        updatedAt: oldUpdatedAt,
      };

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValue(existingAsset);

      const assetUpdateManyMock = vi.fn().mockResolvedValue({
        count: 0,
      });

      const auditLogCreateMock = vi.fn();

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
              updateMany: assetUpdateManyMock,
            },
            auditLog: {
              create: auditLogCreateMock,
            },
          });
        },
      );

      await expect(
        service.update(
          id,
          {
            name: 'Updated Property',
          } as any,
          userId,
          'ISSUER',
        ),
      ).rejects.toThrow(
        'Asset status, ownership, or data changed. Please try again',
      );

      expect(assetUpdateManyMock).toHaveBeenCalledWith({
        where: {
          id,
          status: 'DRAFT',
          archivedAt: null,
          updatedAt: oldUpdatedAt,
          ownerId: userId,
        },
        data: {
          name: 'Updated Property',
          symbol: undefined,
          assetType: undefined,
          description: undefined,
          totalSupply: undefined,
        },
      });

      expect(auditLogCreateMock).not.toHaveBeenCalled();
    });
  });

  // TEST 12-17: remove
  describe('remove', () => {
    // TEST 12: Successful archive
    it('should archive an asset and create an audit log', async () => {
      const id = 'asset-to-archive';
      const userId = 'user-123';
      const updatedAt = new Date('2026-12-10T10:00:00Z');

      const existingAsset = {
        id,
        name: 'Test Property',
        symbol: 'TP',
        assetType: 'REAL_ESTATE',
        description: 'Property for archive testing',
        totalSupply: 1000,
        ownerId: userId,
        status: 'DRAFT',
        archivedAt: null,
        updatedAt,
      };

      const archivedAsset = {
        ...existingAsset,
        archivedAt: new Date('2026-12-10T10:30:00Z'),
      };

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValueOnce(existingAsset)
        .mockResolvedValueOnce(archivedAsset);

      const assetUpdateManyMock = vi.fn().mockResolvedValue({
        count: 1,
      });

      const auditLogCreateMock = vi.fn().mockResolvedValue({
        id: 'audit-archive-123',
      });

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
              updateMany: assetUpdateManyMock,
            },
            auditLog: {
              create: auditLogCreateMock,
            },
          });
        },
      );

      const result = await service.remove(id, userId);

      expect(result).toEqual({
        message: 'Asset archived successfully',
        data: archivedAsset,
      });

      expect(assetUpdateManyMock).toHaveBeenCalledWith({
        where: {
          id,
          archivedAt: null,
          updatedAt,
        },
        data: {
          archivedAt: expect.any(Date),
        },
      });

      expect(auditLogCreateMock).toHaveBeenCalledWith({
        data: {
          assetId: id,
          userId,
          action: 'ASSET_ARCHIVED',
          oldStatus: 'DRAFT',
          newStatus: 'DRAFT',
          changes: {
            archivedAt: {
              old: null,
              new: expect.any(String),
            },
          },
        },
      });

      expect(assetFindUniqueMock).toHaveBeenCalledTimes(2);
    });

    // TEST 13: Asset not found
    it('should throw NotFoundException when asset does not exist', async () => {
      const id = 'non-existing-asset';
      const userId = 'user-123';

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValue(null);

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
            },
          });
        },
      );

      await expect(
        service.remove(id, userId),
      ).rejects.toThrow('Asset not found');

      expect(assetFindUniqueMock).toHaveBeenCalledWith({
        where: { id },
      });
    });

    // TEST 14: Asset already archived
    it('should throw BadRequestException when asset is already archived', async () => {
      const id = 'asset-already-archived';
      const userId = 'user-123';

      const archivedAsset = {
        id,
        name: 'Archived Property',
        ownerId: userId,
        status: 'DRAFT',
        archivedAt: new Date('2026-12-10T10:00:00Z'),
        updatedAt: new Date('2026-12-10T09:00:00Z'),
      };

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValue(archivedAsset);

      const assetUpdateManyMock = vi.fn();
      const auditLogCreateMock = vi.fn();

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
              updateMany: assetUpdateManyMock,
            },
            auditLog: {
              create: auditLogCreateMock,
            },
          });
        },
      );

      await expect(
        service.remove(id, userId),
      ).rejects.toThrow('Asset is already archived');

      expect(assetFindUniqueMock).toHaveBeenCalledWith({
        where: { id },
      });

      expect(assetFindUniqueMock).toHaveBeenCalledTimes(1);
      expect(assetUpdateManyMock).not.toHaveBeenCalled();
      expect(auditLogCreateMock).not.toHaveBeenCalled();
    });

    // TEST 15: Concurrent archive protection
    it('should throw ConflictException when asset was modified before archiving', async () => {
      const id = 'asset-concurrent-archive';
      const userId = 'user-123';

      const updatedAt = new Date('2026-12-10T10:00:00Z');

      const existingAsset = {
        id,
        name: 'Concurrent Archive Property',
        symbol: 'CAP',
        assetType: 'REAL_ESTATE',
        description: 'Testing concurrent archive',
        totalSupply: 1000,
        ownerId: userId,
        status: 'DRAFT',
        archivedAt: null,
        updatedAt,
      };

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValue(existingAsset);

      const assetUpdateManyMock = vi.fn().mockResolvedValue({
        count: 0,
      });

      const auditLogCreateMock = vi.fn();

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
              updateMany: assetUpdateManyMock,
            },
            auditLog: {
              create: auditLogCreateMock,
            },
          });
        },
      );

      await expect(
        service.remove(id, userId),
      ).rejects.toThrow('Asset changed. Please try again');

      expect(assetUpdateManyMock).toHaveBeenCalledWith({
        where: {
          id,
          archivedAt: null,
          updatedAt,
        },
        data: {
          archivedAt: expect.any(Date),
        },
      });

      expect(auditLogCreateMock).not.toHaveBeenCalled();
    });

    // TEST 16: Database update failure
    it('should throw an error when asset update fails', async () => {
      const id = 'asset-update-failure';
      const userId = 'user-123';

      const updatedAt = new Date('2026-12-10T10:00:00Z');

      const existingAsset = {
        id,
        name: 'Update Failure Property',
        symbol: 'UFP',
        assetType: 'REAL_ESTATE',
        description: 'Testing database update failure',
        totalSupply: 1000,
        ownerId: userId,
        status: 'DRAFT',
        archivedAt: null,
        updatedAt,
      };

      const databaseError = new Error(
        'Database update failed',
      );

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValue(existingAsset);

      const assetUpdateManyMock = vi
        .fn()
        .mockRejectedValue(databaseError);

      const auditLogCreateMock = vi.fn();

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
              updateMany: assetUpdateManyMock,
            },
            auditLog: {
              create: auditLogCreateMock,
            },
          });
        },
      );

      await expect(
        service.remove(id, userId),
      ).rejects.toThrow('Database update failed');

      expect(assetFindUniqueMock).toHaveBeenCalledTimes(1);

      expect(assetUpdateManyMock).toHaveBeenCalledWith({
        where: {
          id,
          archivedAt: null,
          updatedAt,
        },
        data: {
          archivedAt: expect.any(Date),
        },
      });

      expect(auditLogCreateMock).not.toHaveBeenCalled();
    });

    // TEST 17: Audit log creation failure
    it('should propagate an error when audit log creation fails', async () => {
      const id = 'asset-audit-failure';
      const userId = 'user-123';

      const updatedAt = new Date('2026-12-11T10:00:00Z');

      const existingAsset = {
        id,
        name: 'Audit Failure Property',
        symbol: 'AFP',
        assetType: 'REAL_ESTATE',
        description: 'Testing audit log creation failure',
        totalSupply: 1000,
        ownerId: userId,
        status: 'DRAFT',
        archivedAt: null,
        updatedAt,
      };

      const auditError = new Error(
        'Audit log creation failed',
      );

      const assetFindUniqueMock = vi
        .fn()
        .mockResolvedValueOnce(existingAsset);

      const assetUpdateManyMock = vi.fn().mockResolvedValue({
        count: 1,
      });

      const auditLogCreateMock = vi
        .fn()
        .mockRejectedValue(auditError);

      prismaMock.$transaction.mockImplementation(
        async (callback: any) => {
          return callback({
            asset: {
              findUnique: assetFindUniqueMock,
              updateMany: assetUpdateManyMock,
            },
            auditLog: {
              create: auditLogCreateMock,
            },
          });
        },
      );

      await expect(
        service.remove(id, userId),
      ).rejects.toThrow('Audit log creation failed');

      expect(assetFindUniqueMock).toHaveBeenCalledTimes(1);
      expect(assetUpdateManyMock).toHaveBeenCalled();
      expect(auditLogCreateMock).toHaveBeenCalled();
    });
  });
});
