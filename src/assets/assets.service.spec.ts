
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
});
