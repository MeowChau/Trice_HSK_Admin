import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { User } from '../../src/users/domain/user';
import { UserEntity } from '../../src/users/infrastructure/persistence/relational/entities/user.entity';
import { UsersRelationalRepository } from '../../src/users/infrastructure/persistence/relational/repositories/user.repository';
import { RoleEntity } from '../../src/roles/infrastructure/persistence/relational/entities/role.entity';
import { StatusEntity } from '../../src/statuses/infrastructure/persistence/relational/entities/status.entity';
import { PracticeSetsService } from '../../src/practice-sets/practice-sets.service';
import { PracticeSetEntity } from '../../src/practice-sets/infrastructure/persistence/relational/entities/practice-set.entity';
import { PracticeSetQuestionEntity } from '../../src/practice-sets/infrastructure/persistence/relational/entities/practice-set-question.entity';
import { VocabularyEntity } from '../../src/offline-games/infrastructure/persistence/relational/entities/vocabulary.entity';
import { QuestionEntity } from '../../src/questions/infrastructure/persistence/relational/entities/question.entity';
import {
  QuestionSkillEnum,
  QuestionTypeEnum,
} from '../../src/questions/infrastructure/persistence/relational/entities/question.enum';
import { AuditLogEntity } from '../../src/audit-logs/infrastructure/persistence/relational/entities/audit-log.entity';
import { AuditLogsService } from '../../src/audit-logs/audit-logs.service';
import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExamEntity } from '../../src/exams/infrastructure/persistence/relational/entities/exam.entity';
import { ExamPaymentEntity } from '../../src/exams/infrastructure/persistence/relational/entities/exam-payment.entity';
import { ExamPurchaseEntity } from '../../src/exams/infrastructure/persistence/relational/entities/exam-purchase.entity';
import { ExamPaymentsService } from '../../src/exams/exam-payments.service';
import { assertExamAccess, examAccess } from '../../src/exams/exam-access';
import { PayosService } from '../../src/exams/payos.service';
import type { CreatePaymentLinkRequest } from '@payos/node';
import { GameLeaderboardService } from '../../src/leaderboard/game-leaderboard.service';
import { LeaderboardService } from '../../src/leaderboard/leaderboard.service';
import { StudySessionLogEntity } from '../../src/study-sessions/infrastructure/persistence/relational/entities/study-session-log.entity';
import { GameService } from '../../src/game/game.service';
import { GameSessionEntity } from '../../src/game/infrastructure/persistence/relational/entities/game-session.entity';
import { GamificationService } from '../../src/gamification/gamification.service';
import { PetsService } from '../../src/pets/pets.service';

describe('PostgreSQL migrations, transactions and concurrent writes', () => {
  const databaseName = `backend_review_${randomUUID().replace(/-/g, '')}`;
  let admin: DataSource;
  let database: DataSource;
  let createdDatabase = false;
  let users: UsersRelationalRepository;
  let practice: PracticeSetsService;

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL;
    if (!url)
      throw new Error(
        'TEST_DATABASE_URL is required; use a test PostgreSQL account with CREATEDB permission.',
      );
    admin = new DataSource({ type: 'postgres', url, logging: false });
    await admin.initialize();
    await admin.query(
      `CREATE DATABASE "${databaseName}" WITH TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`,
    );
    createdDatabase = true;
    const isolatedUrl = new URL(url);
    isolatedUrl.pathname = `/${databaseName}`;
    database = new DataSource({
      type: 'postgres',
      url: isolatedUrl.toString(),
      logging: false,
      synchronize: false,
      dropSchema: false,
      entities: [path.join(__dirname, '../../src/**/*.entity.ts')],
      migrations: [path.join(__dirname, '../../src/database/migrations/*.ts')],
      extra: { max: 10 },
    });
    await database.initialize();
    await database.runMigrations({ transaction: 'all' });
    await database.getRepository(RoleEntity).save([
      { id: 1, name: 'Admin' },
      { id: 2, name: 'User' },
      { id: 3, name: 'Teacher' },
    ]);
    await database.getRepository(StatusEntity).save([
      { id: 1, name: 'Active' },
      { id: 2, name: 'Inactive' },
      { id: 3, name: 'Pending' },
    ]);
    users = new UsersRelationalRepository(database.getRepository(UserEntity));
    practice = new PracticeSetsService(
      database.getRepository(PracticeSetEntity),
      database.getRepository(PracticeSetQuestionEntity),
      database.getRepository(VocabularyEntity),
    );
  });

  afterAll(async () => {
    if (database?.isInitialized) await database.destroy();
    try {
      if (
        createdDatabase &&
        admin?.isInitialized &&
        /^backend_review_[a-f\d]{32}$/.test(databaseName)
      ) {
        // Only the unique database created by this suite is removed.
        await admin.query(`DROP DATABASE "${databaseName}" WITH (FORCE)`);
      }
    } finally {
      if (admin?.isInitialized) await admin.destroy();
    }
  });

  function user(status = 1): User {
    const username = randomUUID();
    return Object.assign(new User(), {
      username,
      email: `${username}@example.com`,
      role: { id: 2 },
      status: { id: status },
    });
  }

  async function setWithQuestions() {
    const set = await practice.create({
      title: 'Test set',
      topic: 'Test',
      skill: QuestionSkillEnum.READING,
      hskLevel: 1,
    });
    const questions = await database.getRepository(QuestionEntity).save(
      [1, 2].map((index) => ({
        type: QuestionTypeEnum.MULTIPLE_CHOICE,
        skill: QuestionSkillEnum.READING,
        difficulty: 1,
        hskLevel: 1,
        payload: { text: `Question ${index}` },
        isGameQuestion: false,
      })),
    );
    return { set, questions };
  }

  it('should create every entity table and column from migrations without synchronize', async () => {
    const runner = database.createQueryRunner();
    try {
      for (const metadata of database.entityMetadatas) {
        const table = await runner.getTable(metadata.tableName);
        expect(table).toBeDefined();
        for (const column of metadata.columns) {
          expect(table?.columns.map((entry) => entry.name)).toContain(
            column.databaseName,
          );
        }
      }
    } finally {
      await runner.release();
    }
  });

  it('should allocate unique codes under simultaneous account creation', async () => {
    const saved = await Promise.all(
      Array.from({ length: 10 }, () => users.create(user())),
    );
    expect(new Set(saved.map((entry) => entry.studentCode)).size).toBe(10);
    expect(saved.every((entry) => Number(entry.studentCode) > 0)).toBe(true);
  });

  it('should total awarded Spirit Stones from selected PK matches and ignore legacy EXP', async () => {
    const [winner, opponent] = await Promise.all([
      users.create(user()),
      users.create(user()),
    ]);
    const playerIds = [winner.id, opponent.id];
    const games = [
      {
        level: 9,
        rewards: [
          {
            userId: winner.id,
            spiritStonesAwarded: 14,
            spiritStoneBalance: 99,
          },
          { userId: opponent.id, spiritStonesAwarded: 8 },
        ],
      },
      { level: 9, rewards: [{ userId: opponent.id, expAwarded: 50 }] },
      { level: 8, rewards: [{ userId: winner.id, spiritStonesAwarded: 10 }] },
    ];
    for (const game of games) {
      await database.query(
        `INSERT INTO game_session ("userIds", "hskLevel", state, status, "completedAt")
         VALUES ($1, $2, $3::jsonb, 'finished', now())`,
        [
          playerIds,
          game.level,
          JSON.stringify({
            result: { winnerId: winner.id, rewards: game.rewards },
          }),
        ],
      );
    }

    const result = await new GameLeaderboardService(database).getLeaderboard({
      hskLevel: 9,
    });
    expect(result.summary).toMatchObject({
      totalMatches: 2,
      totalSpiritStones: 22,
    });
    expect(result.leaderboard).toMatchObject([
      { id: winner.id, rank: 1, totalSpiritStones: 14 },
      { id: opponent.id, rank: 2, totalSpiritStones: 8 },
    ]);
  });

  it('should count finished PK records and preserve tied ranks across pages', async () => {
    const [first, second, third, fourth, fifth, newcomer] = await Promise.all(
      Array.from({ length: 6 }, () => users.create(user())),
    );
    const matches = [
      { players: [first.id, fourth.id], winner: first.id },
      { players: [second.id, fifth.id], winner: second.id },
      { players: [third.id, fifth.id], winner: third.id },
      { players: [fourth.id, fifth.id], winner: fourth.id },
      { players: [fourth.id, fifth.id], winner: fifth.id },
      { players: [fourth.id, fifth.id], winner: fifth.id },
      { players: [first.id, second.id], winner: null },
      { players: [first.id, third.id], winner: third.id, status: 'cancelled' },
    ];
    for (const match of matches) {
      await database.query(
        `INSERT INTO game_session ("userIds", "hskLevel", state, status, "completedAt")
         VALUES ($1, 7, $2::jsonb, $3, now())`,
        [
          match.players,
          JSON.stringify({ result: { winnerId: match.winner } }),
          match.status ?? 'finished',
        ],
      );
    }

    const leaderboard = new GameLeaderboardService(database);
    const result = await leaderboard.getLeaderboard({ hskLevel: 7 });
    const tied = [Number(first.id), Number(second.id)].sort((a, b) => a - b);
    expect(result.leaderboard).toMatchObject([
      { id: fifth.id, rank: 1, wins: 2, losses: 3, draws: 0 },
      { id: tied[0], rank: 2, wins: 1, losses: 0, draws: 1 },
      { id: tied[1], rank: 2, wins: 1, losses: 0, draws: 1 },
      { id: third.id, rank: 4, wins: 1, losses: 0, draws: 0 },
      { id: fourth.id, rank: 5, wins: 1, losses: 3, draws: 0 },
    ]);
    const thirdPage = await leaderboard.getLeaderboard({
      hskLevel: 7,
      page: 3,
      limit: 1,
    });
    expect(thirdPage.leaderboard).toMatchObject([{ id: tied[1], rank: 2 }]);

    const recordPage = await leaderboard.getRecordLeaderboard({
      hskLevel: 7,
      page: 3,
      limit: 1,
    });
    expect(recordPage).toEqual({
      leaderboard: [
        {
          id: tied[1],
          rank: 2,
          fullName: thirdPage.leaderboard[0].fullName,
          wins: 1,
          losses: 0,
          draws: 1,
          totalMatches: 2,
        },
      ],
      page: 3,
      limit: 1,
      total: 5,
      totalPages: 5,
    });

    const game = new GameService(
      new ConfigService(),
      database.getRepository(QuestionEntity),
      database.getRepository(GameSessionEntity),
      new GamificationService(new PetsService(database)),
    );
    await expect(game.getRecord(Number(first.id))).resolves.toEqual({
      wins: 1,
      losses: 0,
      draws: 1,
      totalMatches: 2,
    });
    await expect(game.getRecord(Number(fifth.id))).resolves.toEqual({
      wins: 2,
      losses: 3,
      draws: 0,
      totalMatches: 5,
    });
    await expect(game.getRecord(Number(newcomer.id))).resolves.toEqual({
      wins: 0,
      losses: 0,
      draws: 0,
      totalMatches: 0,
    });
  });

  it('should rank lifetime Spirit Stones before limiting results and preserve the viewer total across HSK filters', async () => {
    const profiles = database.getRepository(UserEntity);
    const [spender, saver, newcomer] = await Promise.all([
      users.create(user()),
      users.create(user()),
      users.create(user()),
    ]);
    const spenderId = Number(spender.id);
    const saverId = Number(saver.id);
    const newcomerId = Number(newcomer.id);
    await profiles.update([spenderId, saverId], { currentHskLevel: 8 });
    await profiles.update(newcomerId, { currentHskLevel: 9 });
    await database.query(
      'INSERT INTO pet_account ("userId", balance) VALUES ($1, 0), ($2, 25)',
      [spenderId, saverId],
    );
    await database.query(
      `INSERT INTO pet_ledger ("userId", source, "sourceKey", "studyDate", amount, bonus) VALUES
       ($1, 'daily_checkin', 'day-1', CURRENT_DATE, 20, 3),
       ($1, 'pk', 'match-1', CURRENT_DATE, 10, 0),
       ($1, 'purchase', 'item-1', CURRENT_DATE, -30, 0),
       ($2, 'exam', 'exam-1', CURRENT_DATE, 25, 0)`,
      [spenderId, saverId],
    );

    const leaderboard = new LeaderboardService(
      profiles,
      database.getRepository(StudySessionLogEntity),
    );
    const ranking = await leaderboard.getStreakLeaderboard(
      { metric: 'spiritStones', hskLevel: 8, limit: 1 },
      saverId,
    );
    expect(ranking).toMatchObject({
      metric: 'spiritStones',
      leaderboard: [{ id: spenderId, totalSpiritStones: 30, rank: 1 }],
      myRank: 2,
      myTotalSpiritStones: 25,
    });

    const filtered = await leaderboard.getStreakLeaderboard(
      { metric: 'spiritStones', hskLevel: 9 },
      spenderId,
    );
    expect(filtered).toMatchObject({
      leaderboard: [{ id: newcomerId, totalSpiritStones: 0, rank: 1 }],
      myRank: null,
      myTotalSpiritStones: 30,
    });
  });

  it('should approve accounts concurrently while preserving partial profile fields', async () => {
    const saved = await Promise.all([
      users.create(user(3)),
      users.create(user(3)),
    ]);
    const approved = await Promise.all(
      saved.map((entry) =>
        users.update(entry.id, { status: { id: 1 }, currentHskLevel: 2 }),
      ),
    );
    expect(approved[0].studentCode).not.toBe(approved[1].studentCode);
    expect(
      approved.every(
        (entry) => entry.email && entry.username && entry.currentHskLevel === 2,
      ),
    ).toBe(true);
  });

  it('should reject duplicate codes even for direct database writes', async () => {
    const existing = await users.create(user());
    await expect(
      database
        .getRepository(UserEntity)
        .save({ username: randomUUID(), studentCode: existing.studentCode }),
    ).rejects.toMatchObject({ driverError: { code: '23505' } });
  });

  it('should reserve codes held by deleted accounts', async () => {
    const deleted = await users.create(user());
    await users.remove(deleted.id);
    const saved = await users.create(user());
    expect(Number(saved.studentCode)).toBeGreaterThan(
      Number(deleted.studentCode),
    );
  });

  it('should roll back old question deletion if replacement violates a foreign key', async () => {
    const { set, questions } = await setWithQuestions();
    await practice.setQuestions(set.id, [
      { questionId: questions[0].id, order: 0 },
    ]);
    await expect(
      practice.setQuestions(set.id, [{ questionId: 2147483647, order: 0 }]),
    ).rejects.toMatchObject({ driverError: { code: '23503' } });
    const links = await database
      .getRepository(PracticeSetQuestionEntity)
      .findBy({ practiceSetId: set.id });
    expect(links.map((entry) => entry.questionId)).toEqual([questions[0].id]);
  });

  it('should serialize concurrent question replacement without mixing lists', async () => {
    const { set, questions } = await setWithQuestions();
    await Promise.all(
      questions.map((question) =>
        practice.setQuestions(set.id, [{ questionId: question.id, order: 0 }]),
      ),
    );
    const links = await database
      .getRepository(PracticeSetQuestionEntity)
      .findBy({ practiceSetId: set.id });
    expect(links).toHaveLength(1);
    expect(questions.map((entry) => entry.id)).toContain(links[0].questionId);
  });

  it('should cascade linked row deletion while keeping the source question', async () => {
    const { set, questions } = await setWithQuestions();
    await practice.setQuestions(set.id, [
      { questionId: questions[0].id, order: 0 },
    ]);
    await practice.remove(set.id);
    expect(
      await database
        .getRepository(PracticeSetQuestionEntity)
        .countBy({ practiceSetId: set.id }),
    ).toBe(0);
    expect(
      await database
        .getRepository(QuestionEntity)
        .findOneBy({ id: questions[0].id }),
    ).not.toBeNull();
  });

  it('should persist audit snapshots and vocabulary topics on a migrated database', async () => {
    const entry = await database.getRepository(AuditLogEntity).save({
      action: 'UPDATE',
      entityType: 'QUESTION',
      entityId: '7',
      summary: 'Test audit',
      oldData: { text: 'old' },
      newData: { text: 'new' },
    });
    expect(entry.oldData).toEqual({ text: 'old' });
    const vocabulary = await database.getRepository(VocabularyEntity).save({
      hanzi: '你',
      pinyin: 'nǐ',
      meaning: 'Bạn',
      hskLevel: 1,
      topic: 'Test',
    });
    expect(vocabulary.topic).toBe('Test');
  });

  it('should list and count staff edits with their real actors only', async () => {
    const repository = database.getRepository(AuditLogEntity);
    const audit = new AuditLogsService(repository);
    const teacher = await users.create(
      Object.assign(user(), {
        role: { id: 3 },
        fullName: 'Giáo viên kiểm thử',
      }),
    );
    const learner = await users.create(user());
    const entry = {
      action: 'UPDATE',
      entityType: 'QUESTION',
      entityId: '7',
      summary: 'Edited a question',
      oldData: { text: 'old' },
      newData: { text: 'new' },
    };

    expect(await audit.createLog(learner, entry)).toBeUndefined();
    expect(await audit.createLog(undefined, entry)).toBeUndefined();
    const current = await audit.createLog(teacher, entry);
    const legacy = await repository.save({
      ...entry,
      userId: Number(teacher.id),
      userName: 'Admin',
    });
    await repository.save([
      { ...entry, userId: Number(learner.id), userName: 'Admin' },
      { ...entry, userName: 'Admin' },
    ]);

    const result = await audit.getLogs({ search: 'kiểm thử', limit: 1 });
    expect(result.total).toBe(2);
    expect(result.totalPages).toBe(2);
    const list = await audit.getLogs();
    expect(list.data.map((log) => log.id)).toEqual([legacy.id, current?.id]);
    for (const log of list.data) {
      expect(log).toMatchObject({
        userId: Number(teacher.id),
        userName: teacher.fullName,
        userEmail: teacher.email,
        userRole: 'teacher',
      });
    }
    expect(await audit.getSummaryStats()).toMatchObject({
      totalLogs: 2,
      todayLogs: 2,
      mostActiveUser: teacher.fullName,
      actionBreakdown: { UPDATE: 2 },
      entityBreakdown: { QUESTION: 2 },
    });
  });

  describe('Exam purchases without external payment requests', () => {
    let nextOrderCode = 1000000000;

    async function fixture() {
      const viewer = await users.create(user());
      const repository = database.getRepository(ExamEntity);
      const free = await repository.save({ title: 'Sample', hskLevel: 9 });
      const paid = await repository.save({ title: 'Paid', hskLevel: 9 });
      const paymentLinkId = randomUUID().replace(/-/g, '');
      const provider = {
        configured: () => true,
        returnOrigin: () => 'https://student.example.test',
        checkoutFor: () => `https://pay.payos.vn/web/${paymentLinkId}`,
        create: jest.fn((input: CreatePaymentLinkRequest) => ({
          ...input,
          paymentLinkId,
          checkoutUrl: `https://pay.payos.vn/web/${paymentLinkId}`,
          currency: 'VND',
          status: 'PENDING',
        })),
        get: jest.fn(),
        verify: jest.fn(),
      };
      const payments = new ExamPaymentsService(
        database,
        provider as unknown as PayosService,
      );
      return { viewer, free, paid, paymentLinkId, provider, payments };
    }

    async function pending(f: Awaited<ReturnType<typeof fixture>>) {
      return database.getRepository(ExamPaymentEntity).save({
        userId: Number(f.viewer.id),
        examId: f.paid.id,
        examTitle: f.paid.title,
        hskLevel: f.paid.hskLevel,
        orderCode: nextOrderCode++,
        amount: 2000,
        currency: 'VND',
        status: 'pending',
        paymentLinkId: f.paymentLinkId,
        expiresAt: new Date(Date.now() + 1800000),
      });
    }

    function paidInfo(order: ExamPaymentEntity) {
      return {
        id: order.paymentLinkId,
        orderCode: order.orderCode,
        amount: order.amount,
        amountPaid: order.amount,
        amountRemaining: 0,
        status: 'PAID',
      };
    }

    it('should keep the oldest sample free and reject unpurchased exam attempts', async () => {
      const f = await fixture();
      const access = await examAccess(
        database.manager,
        [f.free, f.paid],
        f.viewer,
      );
      expect(access.get(f.free.id)?.canAttempt).toBe(true);
      expect(access.get(f.paid.id)?.canAttempt).toBe(false);
      await expect(
        assertExamAccess(database.manager, f.paid.id, Number(f.viewer.id)),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('should not disclose or query another user payment', async () => {
      const f = await fixture();
      const order = await pending(f);
      const other = await users.create(user());
      await expect(
        f.payments.status(order.id, Number(other.id)),
      ).rejects.toMatchObject({ status: 404 });
      expect(f.provider.get).not.toHaveBeenCalled();
    });

    it('should reject invalid webhook signatures without granting access', async () => {
      const f = await fixture();
      await pending(f);
      f.provider.verify.mockRejectedValue(new BadRequestException());
      await expect(f.payments.webhook({})).rejects.toMatchObject({
        status: 400,
      });
      expect(f.provider.get).not.toHaveBeenCalled();
      expect(
        await database
          .getRepository(ExamPurchaseEntity)
          .countBy({ userId: Number(f.viewer.id), examId: f.paid.id }),
      ).toBe(0);
    });

    it('should not grant access when the provider amount differs from the order', async () => {
      const f = await fixture();
      const order = await pending(f);
      f.provider.verify.mockResolvedValue({
        code: '00',
        currency: 'VND',
        orderCode: order.orderCode,
        paymentLinkId: f.paymentLinkId,
      });
      f.provider.get.mockResolvedValue({
        ...paidInfo(order),
        amount: order.amount + 1,
      });
      await expect(f.payments.webhook({})).rejects.toMatchObject({
        status: 400,
      });
      expect(
        await database
          .getRepository(ExamPurchaseEntity)
          .countBy({ userId: Number(f.viewer.id), examId: f.paid.id }),
      ).toBe(0);
    });

    it('should grant exactly one purchase when status polling and duplicate webhooks race', async () => {
      const f = await fixture();
      const order = await pending(f);
      f.provider.verify.mockResolvedValue({
        code: '00',
        currency: 'VND',
        orderCode: order.orderCode,
        paymentLinkId: f.paymentLinkId,
      });
      f.provider.get.mockResolvedValue(paidInfo(order));
      await Promise.all([
        f.payments.webhook({}),
        f.payments.webhook({}),
        f.payments.status(order.id, Number(f.viewer.id)),
      ]);
      expect(
        await database
          .getRepository(ExamPurchaseEntity)
          .countBy({ userId: Number(f.viewer.id), examId: f.paid.id }),
      ).toBe(1);
      expect(
        await database.getRepository(ExamPaymentEntity).findOneByOrFail({
          id: order.id,
        }),
      ).toMatchObject({ status: 'paid', paidAt: expect.any(Date) });
      await expect(
        assertExamAccess(database.manager, f.paid.id, Number(f.viewer.id)),
      ).resolves.toBeUndefined();
    });

    it('should reuse the same persisted order code across concurrent checkout requests', async () => {
      const f = await fixture();
      f.provider.get.mockImplementation((orderCode: number) => ({
        id: f.paymentLinkId,
        orderCode,
        amount: 2000,
        amountPaid: 0,
        amountRemaining: 2000,
        status: 'PENDING',
      }));
      const results = await Promise.all([
        f.payments.checkout(f.paid.id, f.viewer),
        f.payments.checkout(f.paid.id, f.viewer),
      ]);
      const orders = await database.getRepository(ExamPaymentEntity).findBy({
        userId: Number(f.viewer.id),
        examId: f.paid.id,
      });
      expect(orders).toHaveLength(1);
      for (const result of results) {
        expect(result).toMatchObject({
          id: orders[0].id,
          status: 'pending',
          accessGranted: false,
        });
      }
      expect(f.provider.create).toHaveBeenCalled();
      expect(
        new Set(f.provider.create.mock.calls.map(([input]) => input.orderCode)),
      ).toEqual(new Set([orders[0].orderCode]));
    });
  });
});
