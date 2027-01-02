import { Controller, Get } from '@nestjs/common';
import { BlockchainService } from './blockchain.service.js';

@Controller('blockchain')
export class BlockchainController {
  constructor(
    private readonly blockchainService: BlockchainService,
  ) {}

  @Get('health')
  async getHealth() {
    return this.blockchainService.getHealth();
  }
}
