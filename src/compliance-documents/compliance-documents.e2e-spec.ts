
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
import { AppModule } from '../app.module.js';

import request from 'supertest';
import { App } from 'supertest/types.js';

import { PDFDocument } from 'pdf-lib';

import {
  existsSync,
  mkdirSync,
  unlinkSync,
} from 'node:fs';

import {
  basename,
  join,
} from 'node:path';

describe('Compliance Documents API E2E Tests', () => {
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

  let originalDatabaseUrl: string | undefined;

  const createdCaseIds: string[] = [];
  const createdAssetIds: string[] = [];
  const uploadedFilePaths = new Set<string>();

  let validPdfBuffer: Buffer;

  // Every normal upload receives a unique PDF.
  const uniquePdfBuffers: Buffer[] = [];
  let pdfBufferIndex = 0;

  let counter = 0;

  // Generate a different test IP for every authenticated request.
  let requestIpCounter = 1;

  const auth = (token: string) => {
    const currentIp = requestIpCounter - 1;
    requestIpCounter++;

    const thirdOctet = Math.floor(currentIp / 256);
    const fourthOctet = currentIp % 256;

    return {
      Authorization: `Bearer ${token}`,
      'X-Forwarded-For': `198.18.${thirdOctet}.${fourthOctet}`,
    };
  };

  const createCase = async (
    submittedById: string,
    status = 'PENDING',
  ) => {
    counter++;

    const asset = await prisma.asset.create({
      data: {
        name: `E2E Compliance Asset ${counter}`,
        symbol: `E2E_DOC_${Date.now()}_${counter}`,
        assetType: 'REAL_ESTATE',
        description: 'Compliance document E2E test asset',
        totalSupply: 1000,
        status: 'APPROVED',
        ownerId: submittedById,
      },
    });

    createdAssetIds.push(asset.id);

    const complianceCase =
      await prisma.complianceCase.create({
        data: {
          assetId: asset.id,
          submittedById,
          status,
          reason: 'E2E compliance document testing',
        },
      });

    createdCaseIds.push(complianceCase.id);

    return complianceCase;
  };

  // Each uniqueId produces different PDF bytes and fileHash.
  const createPdf = async (
    uniqueId: string,
  ): Promise<Buffer> => {
    const pdf = await PDFDocument.create();

    pdf.addPage();

    pdf.setTitle(`Compliance E2E PDF ${uniqueId}`);

    const bytes = await pdf.save();

    return Buffer.from(bytes);
  };

  // IMPORTANT: Do not make this helper async.
  const createMetadataDocument = (
    complianceCaseId: string,
    token = issuerToken,
  ) => {
    return request(app.getHttpServer())
      .post(`/api/compliance-documents/${complianceCaseId}`)
      .set(auth(token))
      .send({
        documentType: 'IDENTITY',
        fileName: 'identity-document.pdf',
        mimeType: 'application/pdf',
        fileSize: 1024,
      });
  };

  // IMPORTANT: Do not make this helper async.
  // By default, every call gets a different PDF.
  const uploadPdf = (
    complianceCaseId: string,
    token = issuerToken,
    fileBuffer?: Buffer,
    fileName = 'compliance-document.pdf',
  ) => {
    const selectedBuffer =
      fileBuffer ?? uniquePdfBuffers[pdfBufferIndex++];

    if (!selectedBuffer) {
      throw new Error('No unique PDF buffer available');
    }

    return request(app.getHttpServer())
      .post(
        `/api/compliance-documents/${complianceCaseId}/upload`,
      )
      .set(auth(token))
      .attach('file', selectedBuffer, {
        filename: fileName,
        contentType: 'application/pdf',
      });
  };

  const trackUploadedFile = (fileUrl?: string) => {
    if (!fileUrl) {
      return;
    }

    const filePath = join(
      process.cwd(),
      'uploads',
      basename(fileUrl),
    );

    uploadedFilePaths.add(filePath);
  };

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

    if (!process.env.JWT_SECRET) {
      process.env.JWT_SECRET =
        'rwa-e2e-test-secret-at-least-32-characters-long';
    }

    mkdirSync(join(process.cwd(), 'uploads'), {
      recursive: true,
    });

    const moduleFixture: TestingModule =
      await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

    app = moduleFixture.createNestApplication();

    // E2E only: allow Supertest to supply a separate test IP.
    app.getHttpAdapter()
      .getInstance()
      .set('trust proxy', true);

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
        name: 'E2E Document Issuer',
        email: `e2e-doc-issuer-${Date.now()}@test.com`,
        passwordHash: 'e2e-test-password-hash',
        role: 'ISSUER',
      },
    });

    const secondIssuer = await prisma.user.create({
      data: {
        name: 'E2E Second Document Issuer',
        email: `e2e-doc-second-${Date.now()}@test.com`,
        passwordHash: 'e2e-test-password-hash',
        role: 'ISSUER',
      },
    });

    const complianceOfficer = await prisma.user.create({
      data: {
        name: 'E2E Document Compliance Officer',
        email: `e2e-doc-officer-${Date.now()}@test.com`,
        passwordHash: 'e2e-test-password-hash',
        role: 'COMPLIANCE_OFFICER',
      },
    });

    const admin = await prisma.user.create({
      data: {
        name: 'E2E Document Admin',
        email: `e2e-doc-admin-${Date.now()}@test.com`,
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

    // Create one PDF for invalid-extension testing.
    validPdfBuffer = await createPdf('base-pdf');

    // Pre-generate unique PDFs for normal successful uploads.
    for (let i = 0; i < 50; i++) {
      uniquePdfBuffers.push(
        await createPdf(`unique-${i}`),
      );
    }
  });

  afterAll(async () => {
    try {
      if (prisma) {
        // Find all documents belonging to test cases.
        const documents =
          await prisma.complianceDocument.findMany({
            where: {
              complianceCaseId: {
                in: createdCaseIds,
              },
            },
            select: {
              id: true,
              fileUrl: true,
            },
          });

        // Track uploaded files before deleting database records.
        for (const document of documents) {
          trackUploadedFile(
            document.fileUrl ?? undefined,
          );
        }

        const documentIds = documents.map(
          (document) => document.id,
        );

        // 1. Delete document audit logs.
        if (documentIds.length > 0) {
          await prisma.complianceDocumentAuditLog.deleteMany({
            where: {
              documentId: {
                in: documentIds,
              },
            },
          });
        }

        // 2. Delete documents.
        if (createdCaseIds.length > 0) {
          await prisma.complianceDocument.deleteMany({
            where: {
              complianceCaseId: {
                in: createdCaseIds,
              },
            },
          });
        }

        // 3. Delete compliance case audit logs and cases.
        if (createdCaseIds.length > 0) {
          await prisma.complianceAuditLog.deleteMany({
            where: {
              complianceCaseId: {
                in: createdCaseIds,
              },
            },
          });

          await prisma.complianceCase.deleteMany({
            where: {
              id: {
                in: createdCaseIds,
              },
            },
          });
        }

        // 4. Delete asset audit logs and assets.
        if (createdAssetIds.length > 0) {
          await prisma.auditLog.deleteMany({
            where: {
              assetId: {
                in: createdAssetIds,
              },
            },
          });

          await prisma.asset.deleteMany({
            where: {
              id: {
                in: createdAssetIds,
              },
            },
          });
        }

        // 5. Delete physical uploaded PDF files.
        for (const filePath of uploadedFilePaths) {
          if (existsSync(filePath)) {
            unlinkSync(filePath);
          }
        }

        // 6. Delete test users last.
        const testUserIds = [
          issuerId,
          secondIssuerId,
          complianceOfficerId,
          adminId,
        ].filter(Boolean);

        if (testUserIds.length > 0) {
          await prisma.user.deleteMany({
            where: {
              id: {
                in: testUserIds,
              },
            },
          });
        }
      }
    } finally {
      if (app) {
        await app.close();
      }

      if (originalDatabaseUrl) {
        process.env.DATABASE_URL = originalDatabaseUrl;
      }
    }
  });

  // 1. Authentication

  it('should reject requests without JWT', async () => {
    await request(app.getHttpServer())
      .get('/api/compliance-documents/nonexistent-case')
      .expect(401);
  });

  // 2. Create metadata

  it('should allow ISSUER to create document metadata', async () => {
    const complianceCase = await createCase(issuerId);

    const response = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    expect(response.body.data).toBeDefined();
    expect(response.body.data.documentType).toBe('IDENTITY');
    expect(response.body.data.fileUrl).toBeNull();
  });

  it('should allow ADMIN to create document metadata', async () => {
    const complianceCase = await createCase(issuerId);

    await createMetadataDocument(
      complianceCase.id,
      adminToken,
    ).expect(201);
  });

  it('should reject COMPLIANCE_OFFICER metadata creation', async () => {
    const complianceCase = await createCase(issuerId);

    await createMetadataDocument(
      complianceCase.id,
      complianceOfficerToken,
    ).expect(403);
  });

  it('should reject metadata creation by another ISSUER', async () => {
    const complianceCase = await createCase(issuerId);

    await createMetadataDocument(
      complianceCase.id,
      secondIssuerToken,
    ).expect(403);
  });

  it('should reject invalid metadata', async () => {
    const complianceCase = await createCase(issuerId);

    await request(app.getHttpServer())
      .post(
        `/api/compliance-documents/${complianceCase.id}`,
      )
      .set(auth(issuerToken))
      .send({
        documentType: '',
        fileName: '',
        fileSize: -10,
      })
      .expect(400);
  });

  it('should return 404 for metadata creation on a missing case', async () => {
    await request(app.getHttpServer())
      .post('/api/compliance-documents/nonexistent-case')
      .set(auth(issuerToken))
      .send({
        documentType: 'IDENTITY',
        fileName: 'identity.pdf',
      })
      .expect(404);
  });

  // 3. List documents

  it('should allow ISSUER to list own case documents', async () => {
    const complianceCase = await createCase(issuerId);

    await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    const response = await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${complianceCase.id}`,
      )
      .set(auth(issuerToken))
      .expect(200);

    expect(response.body.data).toHaveLength(1);
  });

  it('should reject another ISSUER from listing documents', async () => {
    const complianceCase = await createCase(issuerId);

    await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${complianceCase.id}`,
      )
      .set(auth(secondIssuerToken))
      .expect(404);
  });

  it('should allow COMPLIANCE_OFFICER to list documents', async () => {
    const complianceCase = await createCase(issuerId);

    await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${complianceCase.id}`,
      )
      .set(auth(complianceOfficerToken))
      .expect(200);
  });

  it('should allow ADMIN to list documents', async () => {
    const complianceCase = await createCase(issuerId);

    await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${complianceCase.id}`,
      )
      .set(auth(adminToken))
      .expect(200);
  });

  it('should return 404 when listing documents for a missing case', async () => {
    await request(app.getHttpServer())
      .get('/api/compliance-documents/nonexistent-case')
      .set(auth(issuerToken))
      .expect(404);
  });

  // 4. PDF upload

  it('should allow ISSUER to upload a valid PDF', async () => {
    const complianceCase = await createCase(issuerId);

    const response = await uploadPdf(
      complianceCase.id,
    ).expect(201);

    expect(response.body.data).toBeDefined();
    expect(response.body.data.fileUrl).toContain('/uploads/');
    expect(response.body.data.mimeType).toBe('application/pdf');
    expect(response.body.data.status).toBe('PENDING');

    trackUploadedFile(response.body.data.fileUrl);
  });

  it('should allow ADMIN to upload a valid PDF', async () => {
    const complianceCase = await createCase(issuerId);

    const response = await uploadPdf(
      complianceCase.id,
      adminToken,
      undefined,
      'admin-document.pdf',
    ).expect(201);

    trackUploadedFile(response.body.data.fileUrl);
  });

  it('should reject PDF upload by COMPLIANCE_OFFICER', async () => {
    const complianceCase = await createCase(issuerId);

    await uploadPdf(
      complianceCase.id,
      complianceOfficerToken,
    ).expect(403);
  });

  it('should reject PDF upload by another ISSUER', async () => {
    const complianceCase = await createCase(issuerId);

    await uploadPdf(
      complianceCase.id,
      secondIssuerToken,
    ).expect(403);
  });

  it('should reject upload to a missing compliance case', async () => {
    await uploadPdf(
      'nonexistent-case',
    ).expect(404);
  });

  it('should reject upload to a non-pending case', async () => {
    const complianceCase = await createCase(
      issuerId,
      'APPROVED',
    );

    await uploadPdf(
      complianceCase.id,
    ).expect(400);
  });

  it('should reject an invalid PDF signature', async () => {
    const complianceCase = await createCase(issuerId);

    const invalidPdf = Buffer.from(
      'This is not a valid PDF document',
    );

    await uploadPdf(
      complianceCase.id,
      issuerToken,
      invalidPdf,
      'invalid.pdf',
    ).expect(400);
  });

  it('should reject a file with an invalid extension', async () => {
    const complianceCase = await createCase(issuerId);

    await request(app.getHttpServer())
      .post(
        `/api/compliance-documents/${complianceCase.id}/upload`,
      )
      .set(auth(issuerToken))
      .attach('file', validPdfBuffer, {
        filename: 'document.txt',
        contentType: 'application/pdf',
      })
      .expect(400);
  });

  it('should reject duplicate PDF uploads', async () => {
    const complianceCase = await createCase(issuerId);

    // Both requests intentionally use exactly the same PDF.
    const duplicatePdf = await createPdf(
      `duplicate-${Date.now()}`,
    );

    const firstResponse = await uploadPdf(
      complianceCase.id,
      issuerToken,
      duplicatePdf,
    ).expect(201);

    trackUploadedFile(firstResponse.body.data.fileUrl);

    await uploadPdf(
      complianceCase.id,
      issuerToken,
      duplicatePdf,
    ).expect(409);

    const documents =
      await prisma.complianceDocument.findMany({
        where: {
          complianceCaseId: complianceCase.id,
        },
      });

    expect(documents).toHaveLength(1);
  });

  // 5. Review documents

  it('should reject document review by ISSUER', async () => {
    const complianceCase = await createCase(issuerId);

    const created = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    await request(app.getHttpServer())
      .patch(
        `/api/compliance-documents/${created.body.data.id}/review`,
      )
      .set(auth(issuerToken))
      .send({
        status: 'APPROVED',
        reviewNotes: 'Approved',
      })
      .expect(403);
  });

  it('should allow COMPLIANCE_OFFICER to approve a document', async () => {
    const complianceCase = await createCase(issuerId);

    const created = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    const documentId = created.body.data.id;

    const response = await request(app.getHttpServer())
      .patch(
        `/api/compliance-documents/${documentId}/review`,
      )
      .set(auth(complianceOfficerToken))
      .send({
        status: 'APPROVED',
        reviewNotes: 'Document verified successfully',
      })
      .expect(200);

    expect(response.body.data.status).toBe('APPROVED');

    const updated =
      await prisma.complianceDocument.findUnique({
        where: {
          id: documentId,
        },
      });

    expect(updated?.status).toBe('APPROVED');
    expect(updated?.reviewerId).toBe(complianceOfficerId);

    const auditLog =
      await prisma.complianceDocumentAuditLog.findMany({
        where: {
          documentId,
        },
      });

    expect(auditLog).toHaveLength(1);
    expect(auditLog[0].action).toBe(
      'COMPLIANCE_DOCUMENT_APPROVED',
    );
  });

  it('should allow ADMIN to reject a document', async () => {
    const complianceCase = await createCase(issuerId);

    const created = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    const documentId = created.body.data.id;

    const response = await request(app.getHttpServer())
      .patch(
        `/api/compliance-documents/${documentId}/review`,
      )
      .set(auth(adminToken))
      .send({
        status: 'REJECTED',
        reviewNotes: 'Document information is incorrect',
      })
      .expect(200);

    expect(response.body.data.status).toBe('REJECTED');

    const auditLog =
      await prisma.complianceDocumentAuditLog.findMany({
        where: {
          documentId,
        },
      });

    expect(auditLog).toHaveLength(1);
    expect(auditLog[0].action).toBe(
      'COMPLIANCE_DOCUMENT_REJECTED',
    );
  });

  it('should reject reviewing an already reviewed document', async () => {
    const complianceCase = await createCase(issuerId);

    const created = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    const documentId = created.body.data.id;

    await request(app.getHttpServer())
      .patch(
        `/api/compliance-documents/${documentId}/review`,
      )
      .set(auth(complianceOfficerToken))
      .send({
        status: 'APPROVED',
      })
      .expect(200);

    await request(app.getHttpServer())
      .patch(
        `/api/compliance-documents/${documentId}/review`,
      )
      .set(auth(adminToken))
      .send({
        status: 'REJECTED',
      })
      .expect(400);

    const auditLogs =
      await prisma.complianceDocumentAuditLog.findMany({
        where: {
          documentId,
        },
      });

    expect(auditLogs).toHaveLength(1);
  });

  it('should reject invalid review status', async () => {
    const complianceCase = await createCase(issuerId);

    const created = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    await request(app.getHttpServer())
      .patch(
        `/api/compliance-documents/${created.body.data.id}/review`,
      )
      .set(auth(complianceOfficerToken))
      .send({
        status: 'PENDING',
      })
      .expect(400);
  });

  it('should reject missing review status', async () => {
    const complianceCase = await createCase(issuerId);

    const created = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    await request(app.getHttpServer())
      .patch(
        `/api/compliance-documents/${created.body.data.id}/review`,
      )
      .set(auth(complianceOfficerToken))
      .send({
        reviewNotes: 'Missing status',
      })
      .expect(400);
  });

  it('should return 404 when reviewing a missing document', async () => {
    await request(app.getHttpServer())
      .patch(
        '/api/compliance-documents/nonexistent-document/review',
      )
      .set(auth(adminToken))
      .send({
        status: 'APPROVED',
      })
      .expect(404);
  });

  // 6. Audit logs

  it('should allow COMPLIANCE_OFFICER to view document audit logs', async () => {
    const complianceCase = await createCase(issuerId);

    const created = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    const documentId = created.body.data.id;

    await request(app.getHttpServer())
      .patch(
        `/api/compliance-documents/${documentId}/review`,
      )
      .set(auth(complianceOfficerToken))
      .send({
        status: 'APPROVED',
        reviewNotes: 'Verified',
      })
      .expect(200);

    const response = await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${documentId}/audit-logs`,
      )
      .set(auth(complianceOfficerToken))
      .expect(200);

    expect(response.body.data).toHaveLength(1);
  });

  it('should allow ADMIN to view document audit logs', async () => {
    const complianceCase = await createCase(issuerId);

    const created = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${created.body.data.id}/audit-logs`,
      )
      .set(auth(adminToken))
      .expect(200);
  });

  it('should reject another ISSUER from viewing document audit logs', async () => {
    const complianceCase = await createCase(issuerId);

    const created = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${created.body.data.id}/audit-logs`,
      )
      .set(auth(secondIssuerToken))
      .expect(404);
  });

  it('should return 404 for missing document audit logs', async () => {
    await request(app.getHttpServer())
      .get(
        '/api/compliance-documents/nonexistent-document/audit-logs',
      )
      .set(auth(adminToken))
      .expect(404);
  });

  // 7. Download documents

  it('should reject downloading a metadata-only document', async () => {
    const complianceCase = await createCase(issuerId);

    const created = await createMetadataDocument(
      complianceCase.id,
    ).expect(201);

    await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${created.body.data.id}/download`,
      )
      .set(auth(issuerToken))
      .expect(404);
  });

  it('should allow ISSUER to download own uploaded PDF', async () => {
    const complianceCase = await createCase(issuerId);

    const uploaded = await uploadPdf(
      complianceCase.id,
    ).expect(201);

    trackUploadedFile(uploaded.body.data.fileUrl);

    const response = await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${uploaded.body.data.id}/download`,
      )
      .set(auth(issuerToken))
      .expect(200);

    expect(response.headers['content-type']).toContain(
      'application/pdf',
    );

    expect(response.headers['content-disposition']).toContain(
      'attachment',
    );

    expect(response.headers['cache-control']).toContain(
      'no-store',
    );
  });

  it('should allow COMPLIANCE_OFFICER to download uploaded PDF', async () => {
    const complianceCase = await createCase(issuerId);

    const uploaded = await uploadPdf(
      complianceCase.id,
    ).expect(201);

    trackUploadedFile(uploaded.body.data.fileUrl);

    await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${uploaded.body.data.id}/download`,
      )
      .set(auth(complianceOfficerToken))
      .expect(200);
  });

  it('should allow ADMIN to download uploaded PDF', async () => {
    const complianceCase = await createCase(issuerId);

    const uploaded = await uploadPdf(
      complianceCase.id,
    ).expect(201);

    trackUploadedFile(uploaded.body.data.fileUrl);

    await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${uploaded.body.data.id}/download`,
      )
      .set(auth(adminToken))
      .expect(200);
  });

  it('should reject another ISSUER from downloading a PDF', async () => {
    const complianceCase = await createCase(issuerId);

    const uploaded = await uploadPdf(
      complianceCase.id,
    ).expect(201);

    trackUploadedFile(uploaded.body.data.fileUrl);

    await request(app.getHttpServer())
      .get(
        `/api/compliance-documents/${uploaded.body.data.id}/download`,
      )
      .set(auth(secondIssuerToken))
      .expect(403);
  });

  it('should return 404 when downloading a missing document', async () => {
    await request(app.getHttpServer())
      .get(
        '/api/compliance-documents/nonexistent-document/download',
      )
      .set(auth(adminToken))
      // Use a separate IP so earlier download tests
      // do not consume this test's rate-limit allowance.
      .set('X-Forwarded-For', '203.0.113.250')
      .expect(404);
  });
});
