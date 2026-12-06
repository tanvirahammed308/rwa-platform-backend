
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { ComplianceDocumentsService } from './compliance-documents.service.js';

describe('ComplianceDocumentsService - P2034 Retry', () => {
  let service: ComplianceDocumentsService;

  const mockPrisma = {
    $transaction: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    service = new ComplianceDocumentsService(mockPrisma as any);
  });

  it('should retry when P2034 occurs and succeed on the second attempt', async () => {
    const expectedResult = {
      message: 'Compliance document approved successfully',
      data: { id: 'test-document-id', status: 'APPROVED' },
    };

    const p2034Error = new Prisma.PrismaClientKnownRequestError(
      'Transaction failed due to a write conflict',
      {
        code: 'P2034',
        clientVersion: '7.10.1',
      },
    );

    mockPrisma.$transaction
      .mockRejectedValueOnce(p2034Error)
      .mockImplementationOnce(async (callback: Function) => {
        const tx = {
          complianceDocument: {
            findUnique: vi.fn()
              .mockResolvedValueOnce({
                id: 'test-document-id',
                status: 'PENDING',
              })
              .mockResolvedValueOnce({
                id: 'test-document-id',
                status: 'APPROVED',
              }),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          },
          complianceDocumentAuditLog: {
            create: vi.fn().mockResolvedValue({ id: 'audit-id' }),
          },
        };

        return callback(tx);
      });

    const result = await service.review(
      'test-document-id',
      'test-reviewer-id',
      'COMPLIANCE_OFFICER',
      {
        status: 'APPROVED',
        reviewNotes: 'P2034 retry test',
      },
    );

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(2);
    expect(result).toEqual(expectedResult);
  });

  it('should not retry when a non-P2034 error occurs', async () => {
    const normalError = new Error('Unexpected database error');

    mockPrisma.$transaction.mockRejectedValueOnce(normalError);

    await expect(
      service.review(
        'test-document-id',
        'test-reviewer-id',
        'COMPLIANCE_OFFICER',
        { status: 'APPROVED' },
      ),
    ).rejects.toThrow('Unexpected database error');

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
