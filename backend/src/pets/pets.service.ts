import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomInt } from 'node:crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { examAccess } from '../exams/exam-access';
import { UserEntity } from '../users/infrastructure/persistence/relational/entities/user.entity';
import { ExamPaymentEntity } from '../exams/infrastructure/persistence/relational/entities/exam-payment.entity';
import { ExamEntity } from '../exams/infrastructure/persistence/relational/entities/exam.entity';
import type { ExamViewer } from '../exams/exam-access';
import { studyDate } from '../utils/study-date';
import {
  defaultCatalog,
  drawWeighted,
  GROUPS,
  petLevel,
  petTier,
  TIERS,
  validateCatalog,
  weekStart,
} from './pet-rules';
import type { EggProduct, PetCatalog, Species, Tier } from './pet-rules';

interface AccountState {
  food?: Record<string, number>;
  skins?: string[];
  pity?: number;
  switchedWeek?: string;
  fedDay?: string;
  studyDay?: string;
  studySeconds?: number;
  lastPingAt?: string;
  streakDay?: string;
  streak?: number;
  streakRun?: string;
}

export interface PetAccount {
  userId: number;
  balance: number;
  state: AccountState;
}

export interface Design {
  product: string;
  tier: Tier;
  image: string;
  animation?: string;
  hours: number;
  species: Species;
}

export interface Companion {
  id: string;
  design: Design;
  exp: number;
  active: boolean;
  skin: string | null;
  skill: {
    readyAt?: string;
    activeSince?: string;
    usedByMonth?: Record<string, number>;
  };
  createdAt: Date;
}

interface Egg {
  id: string;
  design: Design;
  hatchAt: Date | null;
  openedAt: Date | null;
  createdAt: Date;
}

export interface SpiritReward {
  spiritStonesAwarded: number;
  spiritStoneBalance: number;
}

type RewardSource = 'daily_checkin' | 'pk' | 'streak' | 'exam';

export type PetCommand =
  | { type: 'buy'; kind: 'egg' | 'food' | 'skin'; code: string }
  | { type: 'spin' }
  | { type: 'incubate' | 'hatch' | 'activate' | 'remove'; id: string }
  | { type: 'feed' | 'equip'; id: string; code: string }
  | { type: 'redeem'; examId: number };

type ActionContext = {
  manager: EntityManager;
  account: PetAccount;
  catalog: PetCatalog;
  version: number;
  now: Date;
  requestId: string;
};

@Injectable()
export class PetsService {
  constructor(private readonly db: DataSource) {}

  async config(
    manager = this.db.manager,
  ): Promise<{ version: number; catalog: PetCatalog }> {
    const [row] = await manager.query<
      { version: number; catalog: PetCatalog }[]
    >('SELECT version, catalog FROM pet_config WHERE id = 1');
    return row || { version: 0, catalog: defaultCatalog };
  }

  async updateConfig(actorId: number, version: number, input: unknown) {
    const catalog = validateCatalog(input);
    return this.db.transaction(async (manager) => {
      await manager.query(
        'INSERT INTO pet_config (id, version, catalog) VALUES (1, 0, $1::jsonb) ON CONFLICT DO NOTHING',
        [JSON.stringify(defaultCatalog)],
      );
      const [previous] = await manager.query<
        { version: number; catalog: PetCatalog }[]
      >('SELECT version, catalog FROM pet_config WHERE id = 1 FOR UPDATE');
      if (previous.version !== version)
        throw new ConflictException(
          'Danh mục đã thay đổi. Hãy tải lại trước khi lưu.',
        );
      for (const key of ['species', 'eggs', 'foods', 'skins'] as const) {
        if (
          previous.catalog[key].some(
            (old) => !catalog[key].some((entry) => entry.code === old.code),
          )
        )
          throw new BadRequestException(
            'Hãy tắt danh mục cũ để giữ các vật phẩm đã sở hữu.',
          );
      }
      const nextVersion = version + 1;
      const serialized = JSON.stringify(catalog);
      await manager.query(
        'UPDATE pet_config SET version = $1, catalog = $2::jsonb WHERE id = 1',
        [nextVersion, serialized],
      );
      await manager.query(
        'INSERT INTO pet_config_revision (version, "actorId", catalog) VALUES ($1, $2, $3::jsonb)',
        [nextVersion, actorId, serialized],
      );
      return { version: nextVersion, catalog };
    });
  }

  revisions() {
    return this.db.query(
      'SELECT version, "actorId", "changedAt", catalog FROM pet_config_revision ORDER BY version DESC LIMIT 20',
    );
  }

  async lockAccount(
    manager: EntityManager,
    userId: number,
  ): Promise<PetAccount> {
    await manager.query(
      'INSERT INTO pet_account ("userId") VALUES ($1) ON CONFLICT DO NOTHING',
      [userId],
    );
    const [account] = await manager.query<PetAccount[]>(
      'SELECT "userId", balance, state FROM pet_account WHERE "userId" = $1 FOR UPDATE',
      [userId],
    );
    return account;
  }

  async saveAccount(
    manager: EntityManager,
    account: PetAccount,
  ): Promise<void> {
    await manager.query(
      'UPDATE pet_account SET balance = $2, state = $3::jsonb WHERE "userId" = $1',
      [account.userId, account.balance, JSON.stringify(account.state)],
    );
  }

  activePet(
    manager: EntityManager,
    userId: number,
  ): Promise<Companion | undefined> {
    return manager
      .query<
        Companion[]
      >('SELECT * FROM pet_companion WHERE "userId" = $1 AND active', [userId])
      .then(([pet]) => pet);
  }

  effect(
    pet: Companion | undefined,
    catalog: PetCatalog,
    key: Species['skill'],
  ): number {
    if (pet?.design.species.skill !== key) return 0;
    const tier = petTier(pet.design.tier, pet.exp);
    return tier === 'baby' ? 0 : catalog.rules[key][TIERS.indexOf(tier)];
  }

  grantFood(account: PetAccount, code: string, quantity: number): void {
    const food = account.state.food ?? {};
    food[code] =
      (Object.prototype.hasOwnProperty.call(food, code) ? food[code] : 0) +
      quantity;
    account.state.food = food;
  }

  async grantEgg(
    manager: EntityManager,
    account: PetAccount,
    products: PetCatalog,
    item: EggProduct,
  ) {
    const species = products.species.find(
      (entry) => entry.code === item.species && entry.enabled,
    );
    if (!species || !item.enabled)
      throw new ConflictException('Trứng này hiện chưa khả dụng.');
    const design: Design = {
      product: item.code,
      hours: item.hours,
      image: item.image,
      animation: item.animation,
      species,
      tier: item.tier,
    };
    const [egg] = await manager.query<Egg[]>(
      'INSERT INTO pet_egg ("userId", design) VALUES ($1, $2::jsonb) RETURNING id, design, "hatchAt", "openedAt", "createdAt"',
      [account.userId, JSON.stringify(design)],
    );
    return egg;
  }

  async awardActivity(
    manager: EntityManager,
    userId: number,
    source: 'daily_checkin' | 'pk',
    key: string,
    amount: number,
    now = new Date(),
  ): Promise<SpiritReward> {
    const account = await this.lockAccount(manager, userId);
    const reward = await this.award(
      manager,
      account,
      source,
      key,
      amount,
      studyDate(now),
    );
    if (reward.spiritStonesAwarded) await this.saveAccount(manager, account);
    return reward;
  }

  async award(
    manager: EntityManager,
    account: PetAccount,
    source: RewardSource,
    key: string,
    amount: number,
    day: string,
  ): Promise<SpiritReward> {
    const [previous] = await manager.query<{ found: boolean }[]>(
      'SELECT true AS found FROM pet_ledger WHERE "userId" = $1 AND source = $2 AND "sourceKey" = $3',
      [account.userId, source, key],
    );
    let awarded = 0;
    if (!previous && amount > 0) {
      const [usage] = await manager.query<{ count: number; bonus: number }[]>(
        'SELECT count(*) FILTER (WHERE source = $3)::int AS count, COALESCE(sum(bonus), 0)::int AS bonus FROM pet_ledger WHERE "userId" = $1 AND "studyDate" = $2::date',
        [account.userId, day, source],
      );
      if (source !== 'pk' || usage.count < 3) {
        const { catalog } = await this.config(manager);
        const pet =
          source === 'streak'
            ? undefined
            : await this.activePet(manager, account.userId);
        const bonus = Math.min(
          Math.max(0, catalog.rules.bonusLimit - usage.bonus),
          Math.floor((amount * this.effect(pet, catalog, 'resource')) / 100),
        );
        awarded = amount + bonus;
        await this.ledger(manager, account, source, key, awarded, day, bonus);
      }
    }
    return {
      spiritStonesAwarded: awarded,
      spiritStoneBalance: account.balance,
    };
  }

  private async ledger(
    manager: EntityManager,
    account: PetAccount,
    source: string,
    key: string,
    amount: number,
    day: string,
    bonus = 0,
  ): Promise<void> {
    if (account.balance + amount < 0)
      throw new ConflictException('Không đủ Linh Thạch.');
    await manager.query(
      'INSERT INTO pet_ledger ("userId", source, "sourceKey", "studyDate", amount, bonus) VALUES ($1, $2, $3, $4::date, $5, $6)',
      [account.userId, source, key, day, amount, bonus],
    );
    account.balance += amount;
  }

  async overview(userId: number, page: number) {
    const [accounts, pets, eggs, { catalog, version }] = await Promise.all([
      this.db.query<PetAccount[]>(
        'SELECT "userId", balance, state FROM pet_account WHERE "userId" = $1',
        [userId],
      ),
      this.db.query<Companion[]>(
        'SELECT * FROM pet_companion WHERE "userId" = $1 AND "removedAt" IS NULL ORDER BY "createdAt", id',
        [userId],
      ),
      this.db.query<Egg[]>(
        'SELECT id, design, "hatchAt", "openedAt", "createdAt" FROM pet_egg WHERE "userId" = $1 AND "openedAt" IS NULL ORDER BY ("hatchAt" IS NULL), "createdAt", id LIMIT 26 OFFSET $2',
        [userId, (page - 1) * 25],
      ),
      this.config(),
    ]);
    const account = accounts[0];
    const now = new Date();
    return {
      balance: account?.balance ?? 0,
      food: account?.state.food ?? {},
      skins: account?.state.skins ?? [],
      pity: account?.state.pity ?? 0,
      streak: account?.state.streak ?? 0,
      canSwitch: account?.state.switchedWeek !== weekStart(now),
      hasFedToday: account?.state.fedDay === studyDate(now),
      companions: pets.map((pet) => this.viewPet(pet, catalog)),
      eggs: eggs.slice(0, 25).map((egg) => {
        const artwork = catalog.eggs.find(
          (item) => item.code === egg.design.product,
        );
        return {
          ...egg,
          design: artwork
            ? {
                ...egg.design,
                image: artwork.image,
                animation: artwork.animation,
              }
            : egg.design,
          status: !egg.hatchAt
            ? 'stored'
            : egg.hatchAt > now
              ? 'incubating'
              : 'ready',
        };
      }),
      page,
      hasMoreEggs: eggs.length > 25,
      catalogVersion: version,
      serverNow: now.toISOString(),
    };
  }

  private viewPet(pet: Companion, catalog: PetCatalog) {
    const tier = petTier(pet.design.tier, pet.exp);
    const species =
      catalog.species.find((item) => item.code === pet.design.species.code) ??
      pet.design.species;
    const image = species.images?.[tier] || species.image;
    return {
      ...pet,
      level: petLevel(pet.exp),
      tier,
      image,
      animation: species.animations[tier] || image,
    };
  }

  async execute(viewer: ExamViewer, requestId: string, command: PetCommand) {
    const userId = Number(viewer.id);
    const fingerprint = createHash('sha256')
      .update(JSON.stringify(command))
      .digest('hex');
    return this.db.transaction(async (manager) => {
      if (command.type === 'redeem') {
        await manager.getRepository(UserEntity).findOneOrFail({
          where: { id: userId },
          select: { id: true },
          loadEagerRelations: false,
          lock: { mode: 'pessimistic_write' },
        });
      }
      const account = await this.lockAccount(manager, userId);
      const [prior] = await manager.query<
        { fingerprint: string; response: object }[]
      >(
        'SELECT fingerprint, response FROM pet_action WHERE "userId" = $1 AND "requestId" = $2',
        [userId, requestId],
      );
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ConflictException(
            'Mã giao dịch đã được dùng cho thao tác khác.',
          );
        return prior.response;
      }
      const ctx = {
        manager,
        account,
        ...(await this.config(manager)),
        now: new Date(),
        requestId,
      };
      const result = await this.perform(ctx, command, viewer);
      await this.saveAccount(manager, account);
      const response = {
        ...result,
        balance: account.balance,
        catalogVersion: ctx.version,
      };
      await manager.query(
        'INSERT INTO pet_action ("userId", "requestId", fingerprint, response) VALUES ($1, $2, $3, $4::jsonb)',
        [userId, requestId, fingerprint, JSON.stringify(response)],
      );
      return response;
    });
  }

  private async perform(
    ctx: ActionContext,
    command: PetCommand,
    viewer: ExamViewer,
  ): Promise<object> {
    switch (command.type) {
      case 'buy':
        return this.buy(ctx, command.kind, command.code);
      case 'spin':
        return this.spin(ctx);
      case 'incubate':
        return this.incubate(ctx, command.id);
      case 'hatch':
        return this.hatch(ctx, command.id);
      case 'activate':
        return this.activate(ctx, command.id);
      case 'remove':
        return this.remove(ctx, command.id);
      case 'feed':
        return this.feed(ctx, command.id, command.code);
      case 'equip':
        return this.equip(ctx, command.id, command.code);
      case 'redeem':
        return this.redeem(ctx, viewer, command.examId);
    }
  }

  private async buy(
    ctx: ActionContext,
    kind: 'egg' | 'food' | 'skin',
    code: string,
  ) {
    const { manager, account, catalog, now } = ctx;
    const goods =
      kind === 'egg'
        ? catalog.eggs
        : kind === 'skin'
          ? catalog.skins
          : catalog.foods;
    const product = goods.find((entry) => entry.enabled && entry.code === code);
    if (!product || product.price === null)
      throw new NotFoundException('Vật phẩm đang không bán.');
    if (kind === 'skin' && account.state.skins?.includes(code))
      throw new ConflictException('Bạn đã sở hữu trang phục này.');
    const pet =
      kind === 'egg'
        ? undefined
        : await this.activePet(manager, account.userId);
    const ready = pet?.skill.readyAt
      ? Date.parse(pet.skill.readyAt) <= now.getTime()
      : true;
    const discount = ready
      ? Math.min(
          catalog.rules.discountLimit,
          Math.floor(
            (product.price * this.effect(pet, catalog, 'discount')) / 100,
          ),
        )
      : 0;
    await this.ledger(
      manager,
      account,
      'purchase',
      ctx.requestId,
      discount - product.price,
      studyDate(now),
    );
    if (pet && discount > 0)
      await this.cooldown(ctx, pet, catalog.rules.discountDays);
    const egg =
      kind === 'egg'
        ? await this.grantEgg(manager, account, catalog, product as EggProduct)
        : undefined;
    if (kind === 'food') this.grantFood(account, code, 1);
    if (kind === 'skin')
      account.state.skins = [...(account.state.skins ?? []), code];
    return { kind, code, egg, paid: product.price - discount, discount };
  }

  private async spin(ctx: ActionContext) {
    const { catalog, account, manager, now } = ctx;
    const guaranteed = (account.state.pity ?? 0) >= 14;
    const group = guaranteed
      ? 'shiny'
      : drawWeighted(GROUPS.slice(), (key) => catalog.rates[key], randomInt);
    const prize = drawWeighted(
      catalog.prizes[group].filter((entry) => entry.enabled),
      (entry) => entry.weight,
      randomInt,
    );
    await this.ledger(
      manager,
      account,
      'gacha',
      ctx.requestId,
      -catalog.spinPrice,
      studyDate(now),
    );
    const egg =
      group === 'food'
        ? undefined
        : await this.grantEgg(
            manager,
            account,
            catalog,
            catalog.eggs.find((item) => item.code === prize.code)!,
          );
    if (group === 'food') this.grantFood(account, prize.code, prize.quantity);
    account.state.pity = group === 'shiny' ? 0 : (account.state.pity ?? 0) + 1;
    return {
      group,
      code: prize.code,
      quantity: prize.quantity,
      guaranteed,
      pity: account.state.pity,
      egg,
    };
  }

  private async room(ctx: ActionContext) {
    const [row] = await ctx.manager.query<{ count: number }[]>(
      'SELECT count(*)::int AS count FROM pet_companion WHERE "userId" = $1 AND "removedAt" IS NULL',
      [ctx.account.userId],
    );
    if (row.count >= 5)
      throw new ConflictException('Bộ sưu tập đã đủ 5 linh thú.');
    return row.count;
  }

  private async egg(ctx: ActionContext, id: string): Promise<Egg> {
    const [egg] = await ctx.manager.query<Egg[]>(
      'SELECT id, design, "hatchAt", "openedAt", "createdAt" FROM pet_egg WHERE id = $1 AND "userId" = $2',
      [id, ctx.account.userId],
    );
    if (!egg) throw new NotFoundException('Không tìm thấy trứng.');
    if (egg.openedAt) throw new ConflictException('Trứng đã được mở.');
    return egg;
  }

  private async incubate(ctx: ActionContext, id: string) {
    const egg = await this.egg(ctx, id);
    await this.room(ctx);
    const [occupied] = await ctx.manager.query(
      'SELECT id FROM pet_egg WHERE "userId" = $1 AND "hatchAt" IS NOT NULL AND "openedAt" IS NULL',
      [ctx.account.userId],
    );
    if (occupied) throw new ConflictException('Máy ấp đang có trứng.');
    egg.hatchAt = new Date(ctx.now.getTime() + egg.design.hours * 3600000);
    await ctx.manager.query('UPDATE pet_egg SET "hatchAt" = $2 WHERE id = $1', [
      id,
      egg.hatchAt,
    ]);
    return { egg };
  }

  private async hatch(ctx: ActionContext, id: string) {
    const egg = await this.egg(ctx, id);
    if (!egg.hatchAt || egg.hatchAt > ctx.now)
      throw new ConflictException('Trứng chưa sẵn sàng mở.');
    await this.room(ctx);
    const alreadyActive = await this.activePet(ctx.manager, ctx.account.userId);
    const [pet] = await ctx.manager.query<Companion[]>(
      'INSERT INTO pet_companion ("userId", design, active, skill) VALUES ($1, $2::jsonb, $3, $4::jsonb) RETURNING *',
      [
        ctx.account.userId,
        JSON.stringify(egg.design),
        !alreadyActive,
        JSON.stringify(
          alreadyActive ? {} : { activeSince: studyDate(ctx.now) },
        ),
      ],
    );
    await ctx.manager.query(
      'UPDATE pet_egg SET "openedAt" = $2 WHERE id = $1',
      [id, ctx.now],
    );
    return { companion: this.viewPet(pet, ctx.catalog) };
  }

  private async companion(ctx: ActionContext, id: string): Promise<Companion> {
    const [pet] = await ctx.manager.query<Companion[]>(
      'SELECT * FROM pet_companion WHERE id = $1 AND "userId" = $2 AND "removedAt" IS NULL',
      [id, ctx.account.userId],
    );
    if (!pet) throw new NotFoundException('Không tìm thấy linh thú.');
    return pet;
  }

  private async activate(ctx: ActionContext, id: string) {
    const pet = await this.companion(ctx, id);
    if (pet.active) return { companion: this.viewPet(pet, ctx.catalog) };
    const week = weekStart(ctx.now);
    if (ctx.account.state.switchedWeek === week)
      throw new ConflictException('Đã đổi linh thú trong tuần này.');
    await ctx.manager.query(
      'UPDATE pet_companion SET active = false WHERE "userId" = $1 AND active',
      [ctx.account.userId],
    );
    pet.skill.activeSince = studyDate(ctx.now);
    await ctx.manager.query(
      'UPDATE pet_companion SET active = true, skill = $2::jsonb WHERE id = $1',
      [id, JSON.stringify(pet.skill)],
    );
    pet.active = true;
    ctx.account.state.switchedWeek = week;
    return { companion: this.viewPet(pet, ctx.catalog) };
  }

  private async remove(ctx: ActionContext, id: string) {
    const pet = await this.companion(ctx, id);
    if (pet.active)
      throw new ConflictException('Hãy đổi linh thú đồng hành trước khi xóa.');
    await ctx.manager.query(
      'UPDATE pet_companion SET "removedAt" = $2 WHERE id = $1',
      [id, ctx.now],
    );
    return { removed: id };
  }

  private async feed(ctx: ActionContext, id: string, code: string) {
    const pet = await this.companion(ctx, id);
    const day = studyDate(ctx.now);
    if (!pet.active || ctx.account.state.fedDay === day || pet.exp >= 640)
      throw new ConflictException('Linh thú chưa thể nhận thêm EXP hôm nay.');
    const food = ctx.catalog.foods.find((item) => item.code === code);
    const inventory = ctx.account.state.food ?? {};
    if (
      !food ||
      !Object.prototype.hasOwnProperty.call(inventory, code) ||
      inventory[code] < 1
    )
      throw new ConflictException('Không có thức ăn này trong kho.');
    inventory[code]--;
    ctx.account.state.fedDay = day;
    pet.exp = Math.min(640, pet.exp + food.exp);
    await ctx.manager.query('UPDATE pet_companion SET exp = $2 WHERE id = $1', [
      id,
      pet.exp,
    ]);
    const examWait = this.effect(pet, ctx.catalog, 'exam');
    if (examWait && !pet.skill.readyAt) await this.cooldown(ctx, pet, examWait);
    return { companion: this.viewPet(pet, ctx.catalog), left: inventory[code] };
  }

  private async equip(ctx: ActionContext, id: string, code: string) {
    const pet = await this.companion(ctx, id);
    if (
      code !== 'default' &&
      (!ctx.account.state.skins?.includes(code) ||
        !ctx.catalog.skins.some(
          (item) =>
            item.code === code && item.species === pet.design.species.code,
        ))
    )
      throw new ConflictException(
        'Trang phục này không thuộc linh thú hoặc tài khoản.',
      );
    pet.skin = code === 'default' ? null : code;
    await ctx.manager.query(
      'UPDATE pet_companion SET skin = $2 WHERE id = $1',
      [id, pet.skin],
    );
    return { companion: this.viewPet(pet, ctx.catalog) };
  }

  private cooldown(ctx: ActionContext, pet: Companion, days: number) {
    pet.skill.readyAt = new Date(
      ctx.now.getTime() + days * 86400000,
    ).toISOString();
    return ctx.manager.query(
      'UPDATE pet_companion SET skill = $2::jsonb WHERE id = $1',
      [pet.id, JSON.stringify(pet.skill)],
    );
  }

  private async redeem(ctx: ActionContext, viewer: ExamViewer, examId: number) {
    const { manager, account, catalog, now } = ctx;
    const exam = await manager
      .getRepository(ExamEntity)
      .findOneBy({ id: examId });
    if (!exam) throw new NotFoundException('Không tìm thấy đề thi.');
    const access = (await examAccess(manager, [exam], viewer)).get(examId);
    if (
      await manager.getRepository(ExamPaymentEntity).existsBy({
        userId: account.userId,
        examId,
        status: In(['creating', 'pending']),
      })
    )
      throw new ConflictException(
        '?? thi ?ang c? giao d?ch thanh to?n ch?a ho?n t?t.',
      );
    if (access?.canAttempt)
      throw new ConflictException('Bạn đã có quyền làm đề này.');
    const pet = await this.activePet(manager, account.userId);
    const days = this.effect(pet, catalog, 'exam');
    if (
      !pet ||
      !days ||
      (pet.skill.readyAt && Date.parse(pet.skill.readyAt) > now.getTime())
    )
      throw new ConflictException('Vé Bạch Hổ chưa sẵn sàng.');
    await manager.query(
      'INSERT INTO pet_exam_access ("userId", "examId", "petId") VALUES ($1, $2, $3)',
      [account.userId, examId, pet.id],
    );
    await this.cooldown(ctx, pet, days);
    return { examId, canAttempt: true, readyAt: pet.skill.readyAt };
  }
}
