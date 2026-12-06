
import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ComplianceService } from './compliance.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('ComplianceService - Review', () => {
  let service: ComplianceService;

  const mockTx = {
    complianceCase: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    complianceAuditLog: {
      create: vi.fn(),
    },
  };

  const mockPrisma = {
    $transaction: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    mockPrisma.$transaction.mockImplementation(
      async (callback) => callback(mockTx),
    );

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ComplianceService,
        {
          provide: PrismaService,
          useValue: mockPrisma,
        },
      ],
    }).compile();

    service = module.get<ComplianceService>(ComplianceService);
  });

  it('should approve a compliance case and create one audit log', async () => {
    const caseId = 'test-case-001';
    const reviewerId = 'reviewer-001';

    const pendingCase = {
      id: caseId,
      status: 'PENDING',
      documents: [
        { id: 'doc-001', status: 'APPROVED' },
      ],
    };

    const updatedCase = {
      id: caseId,
      status: 'APPROVED',
      reviewerId,
    };

    const auditLog = {
      id: 'audit-001',
      complianceCaseId: caseId,
      userId: reviewerId,
      action: 'COMPLIANCE_CASE_APPROVED',
      oldStatus: 'PENDING',
      newStatus: 'APPROVED',
    };

    mockTx.complianceCase.findUnique
      .mockResolvedValueOnce(pendingCase)
      .mockResolvedValueOnce(updatedCase);

    mockTx.complianceCase.updateMany.mockResolvedValue({
      count: 1,
    });

    mockTx.complianceAuditLog.create.mockResolvedValue(auditLog);

    const result = await service.review(
      caseId,
      {
        status: 'APPROVED',
        reviewNotes: 'All documents verified',
      },
      reviewerId,
    );

    expect(result.data).toEqual(updatedCase);
    expect(result.auditLog).toEqual(auditLog);

    expect(mockTx.complianceCase.updateMany).toHaveBeenCalledTimes(1);
    expect(mockTx.complianceAuditLog.create).toHaveBeenCalledTimes(1);
  });


  it('should reject a second review of an already reviewed case', async () => {
    const caseId = 'test-case-002';
    const reviewerId = 'reviewer-001';

    mockTx.complianceCase.findUnique.mockResolvedValue({
      id: caseId,
      status: 'APPROVED',
      documents: [
        { id: 'doc-002', status: 'APPROVED' },
      ],
    });

    await expect(
      service.review(
        caseId,
        {
          status: 'REJECTED',
          reviewNotes: 'Second review attempt',
        },
        reviewerId,
      ),
    ).rejects.toThrow('Only PENDING compliance cases can be reviewed');

    expect(mockTx.complianceCase.updateMany).not.toHaveBeenCalled();
    expect(mockTx.complianceAuditLog.create).not.toHaveBeenCalled();
  });


  it('should fail the transaction if audit log creation fails', async () => {
    const caseId = 'test-case-003';
    const reviewerId = 'reviewer-001';

    mockTx.complianceCase.findUnique
      .mockResolvedValueOnce({
        id: caseId,
        status: 'PENDING',
        documents: [
          { id: 'doc-003', status: 'APPROVED' },
        ],
      })
      .mockResolvedValueOnce({
        id: caseId,
        status: 'APPROVED',
        reviewerId,
      });

    mockTx.complianceCase.updateMany.mockResolvedValue({
      count: 1,
    });

    mockTx.complianceAuditLog.create.mockRejectedValue(
      new Error('Audit log database failure'),
    );

    await expect(
      service.review(
        caseId,
        {
          status: 'APPROVED',
          reviewNotes: 'Testing audit failure',
        },
        reviewerId,
      ),
    ).rejects.toThrow('Audit log database failure');

    expect(mockTx.complianceCase.updateMany).toHaveBeenCalledTimes(1);
    expect(mockTx.complianceAuditLog.create).toHaveBeenCalledTimes(1);
  });


});

