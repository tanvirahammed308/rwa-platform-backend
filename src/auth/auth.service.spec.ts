
import { Test, TestingModule } from '@nestjs/testing';

import {
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';

import { AuthService } from './auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtService } from '@nestjs/jwt';

import * as bcrypt from 'bcrypt';
import { Prisma } from '../generated/prisma/client.js';

import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

vi.mock('bcrypt', () => ({
  hash: vi.fn(),
  compare: vi.fn(),
}));

describe('AuthService', () => {
  let service: AuthService;

  let prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
  };

  let jwtService: {
    signAsync: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: vi.fn(),
        create: vi.fn(),
      },
    };

    jwtService = {
      signAsync: vi.fn(),
    };

    vi.clearAllMocks();

    const module: TestingModule =
      await Test.createTestingModule({
        providers: [
          AuthService,
          {
            provide: PrismaService,
            useValue: prisma,
          },
          {
            provide: JwtService,
            useValue: jwtService,
          },
        ],
      }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('register', () => {
    const registerDto = {
      name: 'Test User',
      email: 'test@example.com',
      password: 'Password123!',
    };

    it('should successfully register a new user', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      vi.mocked(bcrypt.hash).mockImplementation(
        async () => 'hashed-password',
      );

      const createdUser = {
        id: 'user-123',
        name: 'Test User',
        email: 'test@example.com',
        role: 'ISSUER',
        createdAt: new Date(),
      };

      prisma.user.create.mockResolvedValue(createdUser);

      const result = await service.register(registerDto);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: {
          email: 'test@example.com',
        },
      });

      expect(bcrypt.hash).toHaveBeenCalledWith(
        'Password123!',
        12,
      );

      expect(prisma.user.create).toHaveBeenCalledWith({
        data: {
          name: 'Test User',
          email: 'test@example.com',
          passwordHash: 'hashed-password',
        },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          createdAt: true,
        },
      });

      expect(result).toEqual({
        message: 'User registered successfully',
        data: createdUser,
      });

      expect(result.data).not.toHaveProperty('passwordHash');
    });

    it('should normalize email before registration', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      vi.mocked(bcrypt.hash).mockImplementation(
        async () => 'hashed-password',
      );

      prisma.user.create.mockResolvedValue({
        id: 'user-123',
        name: 'Test User',
        email: 'test@example.com',
        role: 'ISSUER',
        createdAt: new Date(),
      });

      await service.register({
        ...registerDto,
        email: '  TEST@EXAMPLE.COM  ',
      });

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: {
          email: 'test@example.com',
        },
      });

      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'test@example.com',
          }),
        }),
      );
    });

    it('should reject an already registered email', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'existing-user',
        email: 'test@example.com',
      });

      await expect(
        service.register(registerDto),
      ).rejects.toThrow(ConflictException);

      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(bcrypt.hash).not.toHaveBeenCalled();
    });

    it('should reject duplicate email race condition', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      vi.mocked(bcrypt.hash).mockImplementation(
        async () => 'hashed-password',
      );

      prisma.user.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError(
          'Unique constraint failed',
          {
            code: 'P2002',
            clientVersion: '7.10.1',
          },
        ),
      );

      await expect(
        service.register(registerDto),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    const email = 'test@example.com';
    const password = 'Password123!';

    const user = {
      id: 'user-123',
      name: 'Test User',
      email: 'test@example.com',
      passwordHash: 'hashed-password',
      role: 'ISSUER',
    };

    it('should successfully login and generate JWT', async () => {
      prisma.user.findUnique.mockResolvedValue(user);

      vi.mocked(bcrypt.compare).mockImplementation(
        async () => true,
      );

      jwtService.signAsync.mockResolvedValue(
        'test-access-token',
      );

      const result = await service.login(email, password);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: {
          email: 'test@example.com',
        },
      });

      expect(bcrypt.compare).toHaveBeenCalledWith(
        password,
        'hashed-password',
      );

      expect(jwtService.signAsync).toHaveBeenCalledWith({
        sub: 'user-123',
        email: 'test@example.com',
        role: 'ISSUER',
      });

      expect(result).toEqual({
        message: 'Login successful',
        accessToken: 'test-access-token',
        tokenType: 'Bearer',
        expiresIn: '1d',
        user: {
          id: 'user-123',
          name: 'Test User',
          email: 'test@example.com',
          role: 'ISSUER',
        },
      });

      expect(result.user).not.toHaveProperty('passwordHash');
    });

    it('should normalize email before login', async () => {
      prisma.user.findUnique.mockResolvedValue(user);

      vi.mocked(bcrypt.compare).mockImplementation(
        async () => true,
      );

      jwtService.signAsync.mockResolvedValue(
        'test-access-token',
      );

      await service.login(
        '  TEST@EXAMPLE.COM  ',
        password,
      );

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: {
          email: 'test@example.com',
        },
      });
    });

    it('should reject an unknown email', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login(email, password),
      ).rejects.toThrow(UnauthorizedException);

      expect(bcrypt.compare).not.toHaveBeenCalled();
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('should reject an incorrect password', async () => {
      prisma.user.findUnique.mockResolvedValue(user);

      vi.mocked(bcrypt.compare).mockImplementation(
        async () => false,
      );

      await expect(
        service.login(email, 'WrongPassword123!'),
      ).rejects.toThrow(UnauthorizedException);

      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });
  });
});


