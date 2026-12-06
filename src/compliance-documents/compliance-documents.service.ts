import { Prisma } from '../generated/prisma/client.js';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service.js';


@Injectable()
export class ComplianceDocumentsService {
  constructor(private prisma: PrismaService) {}



async create(
  complianceCaseId: string,
  uploadedById: string,
  role: string,
  dto: {
    documentType: string;
    fileName: string;
    mimeType?: string;
    fileSize?: number;
  },
) {
  // Step 1: Check user role
  if (!['ISSUER', 'ADMIN'].includes(role)) {
    throw new ForbiddenException(
      'You are not allowed to create compliance documents',
    );
  }

  // Step 2: Find compliance case
  const complianceCase =
    await this.prisma.complianceCase.findUnique({
      where: { id: complianceCaseId },
    });

  if (!complianceCase) {
    throw new NotFoundException('Compliance case not found');
  }

  // Step 3: Check ISSUER ownership
  if (
    role === 'ISSUER' &&
    complianceCase.submittedById !== uploadedById
  ) {
    throw new ForbiddenException(
      'You are not allowed to create documents for this compliance case',
    );
  }

  // Step 4: Only pending cases accept documents
  if (complianceCase.status !== 'PENDING') {
    throw new BadRequestException(
      'Documents can only be uploaded to pending compliance cases',
    );
  }

  // Step 5: Create metadata-only document
  const document = await this.prisma.complianceDocument.create({
    data: {
      complianceCaseId,
      uploadedById,
      documentType: dto.documentType,
      fileName: dto.fileName,
      fileUrl: null,
      mimeType: dto.mimeType,
      fileSize: dto.fileSize,
    },
  });

  // Step 6: Return response
  return {
    message: 'Compliance document created successfully',
    data: document,
  };
}




async findAll(
  complianceCaseId: string,
  userId: string,
  role: string,
) {
  // Step 1: Check user role
  if (!['ISSUER', 'ADMIN', 'COMPLIANCE_OFFICER'].includes(role)) {
    throw new ForbiddenException(
      'You are not allowed to view compliance documents',
    );
  }

  // Step 2: Find compliance case
  const complianceCase =
    await this.prisma.complianceCase.findUnique({
      where: { id: complianceCaseId },
    });

  if (!complianceCase) {
    throw new NotFoundException('Compliance case not found');
  }

  // Step 3: Check ISSUER ownership
  if (
    role === 'ISSUER' &&
    complianceCase.submittedById !== userId
  ) {
    throw new NotFoundException('Compliance case not found');
  }

  // Step 4: Find all documents
  const documents =
    await this.prisma.complianceDocument.findMany({
      where: { complianceCaseId },
      include: {
        uploadedBy: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        reviewer: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

  // Step 5: Return response
  return {
    message: 'Compliance documents retrieved successfully',
    data: documents,
  };
}





async review(
  documentId: string,
  reviewerId: string,
  role: string,
  dto: {
    status: string;
    reviewNotes?: string;
  },
) {
  // Step 1: Check reviewer role
  if (!['ADMIN', 'COMPLIANCE_OFFICER'].includes(role)) {
    throw new ForbiddenException(
      'You are not allowed to review documents',
    );
  }

  // Step 2: Configure retry
  const maxRetries = 3;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // Step 3: Start Serializable transaction
      return await this.prisma.$transaction(
        async (tx) => {
          // Step 4: Find document
          const document =
            await tx.complianceDocument.findUnique({
              where: { id: documentId },
            });

          if (!document) {
            throw new NotFoundException(
              'Compliance document not found',
            );
          }

          // Step 5: Atomic conditional update
          const updateResult =
            await tx.complianceDocument.updateMany({
              where: {
                id: documentId,
                status: 'PENDING',
              },
              data: {
                status: dto.status,
                reviewNotes: dto.reviewNotes ?? null,
                reviewerId,
                reviewedAt: new Date(),
              },
            });

          // Step 6: Reject duplicate review
          if (updateResult.count === 0) {
            throw new BadRequestException(
              'This document has already been reviewed',
            );
          }

          // Step 7: Get updated document
          const updatedDocument =
            await tx.complianceDocument.findUnique({
              where: { id: documentId },
              include: {
                uploadedBy: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
                reviewer: {
                  select: {
                    id: true,
                    name: true,
                    email: true,
                  },
                },
              },
            });

          // Step 8: Create audit log
          await tx.complianceDocumentAuditLog.create({
            data: {
              documentId,
              userId: reviewerId,
              action: `COMPLIANCE_DOCUMENT_${dto.status}`,
              oldStatus: 'PENDING',
              newStatus: dto.status,
              reviewNotes: dto.reviewNotes ?? null,
            },
          });

          // Step 9: Return response
          return {
            message: `Compliance document ${dto.status.toLowerCase()} successfully`,
            data: updatedDocument,
          };
        },
        {
          isolationLevel: 'Serializable',
        },
      );
    } catch (error) {
      // Step 10: Retry only Prisma P2034 errors
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034'
      ) {
        if (attempt === maxRetries) {
          throw error;
        }

        // Small delay before retry
        await new Promise((resolve) =>
          setTimeout(resolve, 100 * attempt),
        );

        continue;
      }

      // Do not retry other errors
      throw error;
    }
  }

  throw new Error('Transaction retry attempts exhausted');
}



async getAuditLogs(
  documentId: string,
  userId: string,
  role: string,
) {
  // Step 1: Find document
  const document =
    await this.prisma.complianceDocument.findUnique({
      where: { id: documentId },
      include: {
        complianceCase: true,
      },
    });

  if (!document) {
    throw new NotFoundException(
      'Compliance document not found',
    );
  }

  // Step 2: Check issuer ownership
  if (
    role === 'ISSUER' &&
    document.complianceCase.submittedById !== userId
  ) {
    throw new NotFoundException(
      'Compliance document not found',
    );
  }

  // Step 3: Retrieve audit logs
  const auditLogs =
    await this.prisma.complianceDocumentAuditLog.findMany({
      where: { documentId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

  return {
    message: 'Compliance document audit logs retrieved successfully',
    data: auditLogs,
  };
}




async uploadFile(
  complianceCaseId: string,
  uploadedById: string,
  role: string,
  file: Express.Multer.File,
  fileHash: string,
) {
  // Step 1: Check uploaded file
  if (!file) {
    throw new BadRequestException('PDF file is required');
  }

  // Step 2: Check hash
  if (!fileHash) {
    throw new BadRequestException('File hash is required');
  }

  // Step 3: Check user role
  if (!['ISSUER', 'ADMIN'].includes(role)) {
    throw new ForbiddenException(
      'You are not allowed to upload compliance documents',
    );
  }

  // Step 4: Find compliance case
  const complianceCase =
    await this.prisma.complianceCase.findUnique({
      where: { id: complianceCaseId },
    });

  if (!complianceCase) {
    throw new NotFoundException('Compliance case not found');
  }

  // Step 5: Check ISSUER ownership
  if (
    role === 'ISSUER' &&
    complianceCase.submittedById !== uploadedById
  ) {
    throw new ForbiddenException(
      'You are not allowed to upload documents to this compliance case',
    );
  }

  // Step 6: Only pending cases accept documents
  if (complianceCase.status !== 'PENDING') {
    throw new BadRequestException(
      'Documents can only be uploaded to pending compliance cases',
    );
  }

  // Step 7: Check duplicate file hash
  const existingDocument =
    await this.prisma.complianceDocument.findUnique({
      where: { fileHash },
    });

  if (existingDocument) {
    throw new ConflictException(
      'This file has already been uploaded',
    );
  }

  // Step 8: Save file metadata and hash
  try {
    const document =
      await this.prisma.complianceDocument.create({
        data: {
          complianceCaseId,
          uploadedById,
          documentType: 'COMPLIANCE',
          fileName: file.originalname,
          fileUrl: `/uploads/${file.filename}`,
          mimeType: file.mimetype,
          fileSize: file.size,
          fileHash,
        },
      });

    // Step 9: Return response
    return {
      message: 'Compliance document uploaded successfully',
      data: document,
    };
  } catch (error) {
    // Handle simultaneous duplicate uploads
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'This file has already been uploaded',
      );
    }

    throw error;
  }
}



async getDownloadInfo(
  documentId: string,
  userId: string,
  role: string,
) {
  const document =
    await this.prisma.complianceDocument.findUnique({
      where: { id: documentId },
      include: {
        complianceCase: true,
      },
    });

  if (!document) {
    throw new NotFoundException(
      'Compliance document not found',
    );
  }

  // ISSUER can only access documents
  // belonging to their own compliance cases.
  if (
    role === 'ISSUER' &&
    document.complianceCase.submittedById !== userId
  ) {
    throw new ForbiddenException(
      'You are not allowed to download this document',
    );
  }

  // Only these roles are allowed.
  if (
    !['ISSUER', 'ADMIN', 'COMPLIANCE_OFFICER'].includes(role)
  ) {
    throw new ForbiddenException(
      'You are not allowed to download this document',
    );
  }

  return {
    fileName: document.fileName,
    fileUrl: document.fileUrl,
  };
}
}



