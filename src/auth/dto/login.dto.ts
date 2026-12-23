
import {
  IsEmail,
  IsString,
  IsNotEmpty,
  MaxLength,
  Matches,
} from 'class-validator';

export class LoginDto {
  @IsEmail()
  @IsNotEmpty()
  @MaxLength(254)
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(72)
  @Matches(/\S/, {
    message: 'Password cannot contain only whitespace',
  })
  password: string;
}
