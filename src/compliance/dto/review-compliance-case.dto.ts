import {
  IsIn,
  IsString,
  MaxLength,
  Matches,
} from 'class-validator';

export class ReviewComplianceCaseDto {
  @IsIn(['APPROVED', 'REJECTED'])
  status: 'APPROVED' | 'REJECTED';

  @IsString()
  @MaxLength(1000)
  @Matches(/\S/, {
    message: 'Review notes cannot be empty or contain only whitespace',
  })
  reviewNotes: string;
}