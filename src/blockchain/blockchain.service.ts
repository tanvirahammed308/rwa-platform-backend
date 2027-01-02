import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createPublicClient,
  http,
  type PublicClient,
} from 'viem';
import { sepolia } from 'viem/chains';

@Injectable()
export class BlockchainService {
  private readonly client: PublicClient;

  constructor(private readonly configService: ConfigService) {
    const rpcUrl = this.configService.getOrThrow<string>(
      'SEPOLIA_RPC_URL',
    );

    this.client = createPublicClient({
      chain: sepolia,
      transport: http(rpcUrl, {
        timeout: 10_000,
        retryCount: 1,
      }),
    });
  }

  async getHealth() {
    try {
      const chainId = await this.client.getChainId();

      if (chainId !== sepolia.id) {
        return {
          status: 'wrong_network',
          network: 'sepolia',
          expectedChainId: sepolia.id,
          actualChainId: chainId,
          rpcConnected: true,
        };
      }

      const latestBlock = await this.client.getBlockNumber();

      return {
        status: 'connected',
        network: 'sepolia',
        chainId,
        latestBlock: latestBlock.toString(),
        rpcConnected: true,
        checkedAt: new Date().toISOString(),
      };
    } catch {
      return {
        status: 'unavailable',
        network: 'sepolia',
        expectedChainId: sepolia.id,
        rpcConnected: false,
        checkedAt: new Date().toISOString(),
      };
    }
  }
}
