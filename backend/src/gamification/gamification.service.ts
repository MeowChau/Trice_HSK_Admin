import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { UserEntity } from '../users/infrastructure/persistence/relational/entities/user.entity';
import type { ExpAwardSource } from './infrastructure/persistence/relational/entities/exp-award.entity';
import { totalExperience } from './experience';
import { PetsService } from '../pets/pets.service';

export { totalExperience } from './experience';

export interface ExpAwardResult {
  expAwarded: number;
  level: number;
  currentExp: number;
  totalExp: number;
  spiritStonesAwarded?: number;
  spiritStoneBalance?: number;
}

@Injectable()
export class GamificationService {
  constructor(private readonly pets: PetsService) {}

  totalExperience(user: { level: number; currentExp: number }): number {
    return totalExperience(user);
  }

  async awardOnce(
    manager: EntityManager,
    userId: number,
    source: ExpAwardSource,
    sourceId: string,
    amount: number,
    now = new Date(),
  ): Promise<ExpAwardResult> {
    if (!manager.queryRunner?.isTransactionActive)
      throw new Error('Activity awards require an active transaction.');
    if (
      !Number.isSafeInteger(amount) ||
      amount < 0 ||
      amount > 2147483647 ||
      !Number.isSafeInteger(userId) ||
      userId < 1 ||
      !['daily_checkin', 'pk'].includes(source) ||
      !sourceId.trim() ||
      sourceId.length > 128
    )
      throw new BadRequestException('Ngu?n th??ng kh?ng h?p l?.');
    const user = await manager.getRepository(UserEntity).findOne({
      where: { id: userId },
      select: { id: true, level: true, currentExp: true },
      loadEagerRelations: false,
    });
    if (!user) throw new NotFoundException('Kh?ng t?m th?y h?c vi?n.');
    const reward = await this.pets.awardActivity(
      manager,
      userId,
      source,
      sourceId,
      amount,
      now,
    );
    return {
      ...reward,
      expAwarded: 0,
      level: user.level,
      currentExp: user.currentExp,
      totalExp: totalExperience(user),
    };
  }
}
