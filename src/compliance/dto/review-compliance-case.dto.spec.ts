import { describe, it, expect } from 'vitest';
import { validate } from 'class-validator';
import { ReviewComplianceCaseDto } from './review-compliance-case.dto.js';

describe('ReviewComplianceCaseDto', () => {
  it('should accept valid review notes', async () => {
    const dto = Object.assign(new ReviewComplianceCaseDto(), {
      status: 'APPROVED',
      reviewNotes: 'Documents verified successfully',
    });

    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
  });

  it('should reject null reviewNotes', async () => {
    const dto = Object.assign(new ReviewComplianceCaseDto(), {
      status: 'APPROVED',
      reviewNotes: null,
    });

    const errors = await validate(dto);

    expect(errors.length).toBeGreaterThan(0);
  });

  it('should reject empty reviewNotes', async () => {
    const dto = Object.assign(new ReviewComplianceCaseDto(), {
      status: 'APPROVED',
      reviewNotes: '',
    });

    const errors = await validate(dto);

    expect(errors.length).toBeGreaterThan(0);
  });

  it('should reject whitespace-only reviewNotes', async () => {
    const dto = Object.assign(new ReviewComplianceCaseDto(), {
      status: 'APPROVED',
      reviewNotes: '   ',
    });

    const errors = await validate(dto);

    expect(errors.length).toBeGreaterThan(0);
  });

  it('should accept exactly 1000 characters', async () => {
    const dto = Object.assign(new ReviewComplianceCaseDto(), {
      status: 'APPROVED',
      reviewNotes: 'A'.repeat(1000),
    });

    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
  });

  it('should reject more than 1000 characters', async () => {
    const dto = Object.assign(new ReviewComplianceCaseDto(), {
      status: 'APPROVED',
      reviewNotes: 'A'.repeat(1001),
    });

    const errors = await validate(dto);

    expect(errors.length).toBeGreaterThan(0);
  });
});