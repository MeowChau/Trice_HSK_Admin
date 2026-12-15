import {
  Controller,
  Get,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  Request,
} from '@nestjs/common';
import { LeaderboardService } from './leaderboard.service';
import {
  ApiBearerAuth,
  ApiTags,
  ApiOperation,
  ApiOkResponse,
  ApiQuery,
} from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { ActiveGuard } from '../auth/guards/active.guard';
import {
  LeaderboardQueryDto,
  leaderboardMetrics,
} from '../utils/dto/content-query.dto';
import type { RequestWithUser } from '../utils/types/request-with-user.type';
import type { JwtPayloadType } from '../auth/strategies/types/jwt-payload.type';

@ApiTags('Leaderboard')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), ActiveGuard)
@Controller({
  path: 'leaderboard',
  version: '1',
})
export class LeaderboardController {
  constructor(private readonly leaderboardService: LeaderboardService) {}

  @ApiOperation({
    summary:
      'Rank learners by study streak or lifetime Spirit Stones, with HSK 1-9 filtering',
  })
  @ApiOkResponse({
    description:
      'Ranked results with study statistics. Spirit Stones includes totalSpiritStones per learner, myTotalSpiritStones and myRank.',
  })
  @ApiQuery({
    name: 'metric',
    required: false,
    enum: [...leaderboardMetrics],
    description:
      'Streak ranks the longest recorded study streak. Spirit Stones totals all awards and uses timeframe=all. The legacy exp metric also uses timeframe=all.',
  })
  @ApiQuery({
    name: 'hskLevel',
    required: false,
    type: Number,
    description: 'Filter by HSK Level (1 to 9)',
  })
  @ApiQuery({
    name: 'timeframe',
    required: false,
    enum: ['all', 'month', 'week'],
    description:
      'Streak window: all history, current Vietnam calendar month, or the latest seven Vietnam dates. Current streak is displayed separately from the ranking.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    description: 'Maximum number of students to return',
  })
  @Get('streak')
  @HttpCode(HttpStatus.OK)
  getStreakLeaderboard(
    @Query() query: LeaderboardQueryDto,
    @Request() req: RequestWithUser<JwtPayloadType>,
  ) {
    return this.leaderboardService.getStreakLeaderboard(
      query,
      Number(req.user.id),
    );
  }
}
