import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { ActiveGuard } from '../auth/guards/active.guard';
import type { JwtPayloadType } from '../auth/strategies/types/jwt-payload.type';
import { Roles } from '../roles/roles.decorator';
import { RoleEnum } from '../roles/roles.enum';
import { RolesGuard } from '../roles/roles.guard';
import type { RequestWithUser } from '../utils/types/request-with-user.type';
import { PetLearningService } from './pet-learning.service';
import { PetsService } from './pets.service';

class IdempotentPetRequest {
  @IsUUID('4')
  requestId: string;
}

class ItemRequest extends IdempotentPetRequest {
  @Matches(/^[a-z0-9][a-z0-9-]{0,63}$/)
  code: string;
}

class PurchaseRequest extends ItemRequest {
  @IsIn(['egg', 'food', 'skin'])
  kind: 'egg' | 'food' | 'skin';
}

class PetConfigRequest {
  @IsInt()
  @Min(0)
  version: number;

  @IsObject()
  catalog: Record<string, unknown>;
}

class ExamReviewRequest {
  @IsBoolean()
  approved: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100000)
  score?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.01)
  @Max(100000)
  maxScore?: number;
}

class ExamGroupRequest {
  @Matches(/^[a-zA-Z0-9_-]{1,128}$/)
  groupKey: string;
}

type SignedIn = RequestWithUser<JwtPayloadType>;

@ApiTags('Linh thú')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), ActiveGuard, ThrottlerGuard)
@Controller({ path: 'pets', version: '1' })
export class PetsController {
  constructor(
    private readonly pets: PetsService,
    private readonly learning: PetLearningService,
  ) {}

  @Get('catalog')
  async catalog() {
    const { catalog, version } = await this.pets.config();
    return {
      version,
      ...catalog,
      species: catalog.species.filter((entry) => entry.enabled),
      eggs: catalog.eggs.filter((entry) => entry.enabled),
      foods: catalog.foods.filter((entry) => entry.enabled),
      skins: catalog.skins.filter((entry) => entry.enabled),
    };
  }

  @Get('me')
  @Header('Cache-Control', 'private, no-store')
  overview(
    @Req() req: SignedIn,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
  ) {
    return this.pets.overview(
      Number(req.user.id),
      Math.max(1, Math.min(10000, page)),
    );
  }

  @Post('purchases')
  @HttpCode(200)
  buy(@Req() req: SignedIn, @Body() body: PurchaseRequest) {
    return this.pets.execute(req.user, body.requestId, {
      type: 'buy',
      kind: body.kind,
      code: body.code,
    });
  }

  @Post('gacha')
  @HttpCode(200)
  spin(@Req() req: SignedIn, @Body() body: IdempotentPetRequest) {
    return this.pets.execute(req.user, body.requestId, { type: 'spin' });
  }

  @Post('eggs/:id/incubation')
  @HttpCode(200)
  incubate(
    @Req() req: SignedIn,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: IdempotentPetRequest,
  ) {
    return this.pets.execute(req.user, body.requestId, {
      type: 'incubate',
      id,
    });
  }

  @Post('eggs/:id/hatch')
  @HttpCode(200)
  hatch(
    @Req() req: SignedIn,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: IdempotentPetRequest,
  ) {
    return this.pets.execute(req.user, body.requestId, { type: 'hatch', id });
  }

  @Put('companions/:id/active')
  activate(
    @Req() req: SignedIn,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: IdempotentPetRequest,
  ) {
    return this.pets.execute(req.user, body.requestId, {
      type: 'activate',
      id,
    });
  }

  @Delete('companions/:id')
  remove(
    @Req() req: SignedIn,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: IdempotentPetRequest,
  ) {
    return this.pets.execute(req.user, body.requestId, { type: 'remove', id });
  }

  @Post('companions/:id/feeding')
  @HttpCode(200)
  feed(
    @Req() req: SignedIn,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ItemRequest,
  ) {
    return this.pets.execute(req.user, body.requestId, {
      type: 'feed',
      id,
      code: body.code,
    });
  }

  @Put('companions/:id/skin')
  equip(
    @Req() req: SignedIn,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ItemRequest,
  ) {
    return this.pets.execute(req.user, body.requestId, {
      type: 'equip',
      id,
      code: body.code,
    });
  }

  @Post('exams/:id/access')
  @HttpCode(200)
  redeem(
    @Req() req: SignedIn,
    @Param('id', ParseIntPipe) examId: number,
    @Body() body: IdempotentPetRequest,
  ) {
    return this.pets.execute(req.user, body.requestId, {
      type: 'redeem',
      examId,
    });
  }

  @Get('exams/:id/reward')
  examReward(@Req() req: SignedIn, @Param('id', ParseIntPipe) examId: number) {
    return this.learning.examStatus(Number(req.user.id), examId);
  }

  @Get('admin/catalog')
  @Roles(RoleEnum.admin)
  @UseGuards(RolesGuard)
  adminCatalog() {
    return this.pets.config();
  }

  @Put('admin/catalog')
  @Roles(RoleEnum.admin)
  @UseGuards(RolesGuard)
  updateCatalog(@Req() req: SignedIn, @Body() body: PetConfigRequest) {
    return this.pets.updateConfig(
      Number(req.user.id),
      body.version,
      body.catalog,
    );
  }

  @Get('admin/catalog/revisions')
  @Roles(RoleEnum.admin)
  @UseGuards(RolesGuard)
  revisions() {
    return this.pets.revisions();
  }

  @Get('admin/exam-rewards')
  @Roles(RoleEnum.admin, RoleEnum.teacher)
  @UseGuards(RolesGuard)
  pendingExams() {
    return this.learning.pendingExams();
  }

  @Put('admin/exam-rewards/:id')
  @Roles(RoleEnum.admin, RoleEnum.teacher)
  @UseGuards(RolesGuard)
  reviewExam(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ExamReviewRequest,
  ) {
    return this.learning.reviewExam(
      id,
      body.approved,
      body.score,
      body.maxScore,
    );
  }

  @Put('admin/exams/:id/reward-group')
  @Roles(RoleEnum.admin)
  @UseGuards(RolesGuard)
  setExamGroup(
    @Param('id', ParseIntPipe) examId: number,
    @Body() body: ExamGroupRequest,
  ) {
    return this.learning.setExamGroup(examId, body.groupKey);
  }
}
