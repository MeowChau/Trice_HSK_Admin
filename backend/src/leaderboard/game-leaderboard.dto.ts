import { ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { HskQueryDto } from '../utils/dto/content-query.dto';

export class GameLeaderboardQueryDto extends HskQueryDto {
  @ApiPropertyOptional({ enum: ['all', 'week', 'month'], default: 'all' })
  @IsOptional()
  @IsEnum({ all: 'all', week: 'week', month: 'month' })
  timeframe?: 'all' | 'week' | 'month';

  @ApiPropertyOptional({
    enum: ['score', 'wins', 'winRate'],
    default: 'wins',
    description:
      'The wins metric ranks by most wins, fewest losses, and most draws. Identical records share a rank.',
  })
  @IsOptional()
  @IsEnum({ score: 'score', wins: 'wins', winRate: 'winRate' })
  metric?: 'score' | 'wins' | 'winRate';
}

export class GameRecordLeaderboardQueryDto extends PickType(
  GameLeaderboardQueryDto,
  ['page', 'limit', 'hskLevel', 'timeframe'] as const,
) {}
