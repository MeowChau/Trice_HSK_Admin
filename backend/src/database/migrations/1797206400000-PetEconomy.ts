import { MigrationInterface, QueryRunner } from 'typeorm';

export class PetEconomy1797206400000 implements MigrationInterface {
  name = 'PetEconomy1797206400000';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      CREATE TABLE pet_config (
        id int PRIMARY KEY CHECK (id = 1),
        version int NOT NULL,
        catalog jsonb NOT NULL
      );
      CREATE TABLE pet_config_revision (
        version int PRIMARY KEY,
        "actorId" int REFERENCES "user"(id) ON DELETE SET NULL,
        catalog jsonb NOT NULL,
        "changedAt" timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE pet_account (
        "userId" int PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
        balance int NOT NULL DEFAULT 0 CHECK (balance >= 0),
        state jsonb NOT NULL DEFAULT '{}'::jsonb
      );
      CREATE TABLE pet_ledger (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        "userId" int NOT NULL REFERENCES pet_account("userId") ON DELETE CASCADE,
        source varchar(32) NOT NULL,
        "sourceKey" varchar(128) NOT NULL,
        "studyDate" date NOT NULL,
        amount int NOT NULL,
        bonus int NOT NULL DEFAULT 0 CHECK (bonus >= 0),
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        UNIQUE ("userId", source, "sourceKey")
      );
      CREATE INDEX pet_ledger_window_idx ON pet_ledger ("userId", "studyDate", source);
      CREATE TABLE pet_action (
        "userId" int NOT NULL REFERENCES pet_account("userId") ON DELETE CASCADE,
        "requestId" uuid NOT NULL,
        fingerprint text NOT NULL,
        response jsonb NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("userId", "requestId")
      );
      CREATE TABLE pet_egg (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" int NOT NULL REFERENCES pet_account("userId") ON DELETE CASCADE,
        design jsonb NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "hatchAt" timestamptz,
        "openedAt" timestamptz
      );
      CREATE INDEX pet_egg_user_idx ON pet_egg ("userId", "createdAt") WHERE "openedAt" IS NULL;
      CREATE UNIQUE INDEX pet_egg_incubator_idx ON pet_egg ("userId")
        WHERE "hatchAt" IS NOT NULL AND "openedAt" IS NULL;
      CREATE TABLE pet_companion (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" int NOT NULL REFERENCES pet_account("userId") ON DELETE CASCADE,
        design jsonb NOT NULL,
        exp int NOT NULL DEFAULT 0 CHECK (exp BETWEEN 0 AND 640),
        active boolean NOT NULL DEFAULT false,
        skin varchar(64),
        skill jsonb NOT NULL DEFAULT '{}'::jsonb,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "removedAt" timestamptz,
        CHECK ("removedAt" IS NULL OR NOT active)
      );
      CREATE INDEX pet_companion_user_idx ON pet_companion ("userId") WHERE "removedAt" IS NULL;
      CREATE UNIQUE INDEX pet_companion_active_idx ON pet_companion ("userId") WHERE active;
      CREATE TABLE pet_exam_access (
        "userId" int NOT NULL REFERENCES pet_account("userId") ON DELETE CASCADE,
        "examId" int NOT NULL REFERENCES exam(id) ON DELETE CASCADE,
        "petId" uuid REFERENCES pet_companion(id) ON DELETE SET NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("userId", "examId")
      );
      CREATE TABLE pet_exam_group (
        "examId" int PRIMARY KEY REFERENCES exam(id) ON DELETE CASCADE,
        "groupKey" varchar(128) NOT NULL
      );
      CREATE TABLE pet_exam_exposure (
        "userId" int NOT NULL REFERENCES pet_account("userId") ON DELETE CASCADE,
        "groupKey" varchar(128) NOT NULL,
        PRIMARY KEY ("userId", "groupKey")
      );
      CREATE TABLE pet_exam_reward (
        "userId" int NOT NULL REFERENCES pet_account("userId") ON DELETE CASCADE,
        "groupKey" varchar(128) NOT NULL,
        "attemptId" uuid NOT NULL UNIQUE REFERENCES learning_attempt_history(id) ON DELETE CASCADE,
        "studyDate" date NOT NULL,
        "hskLevel" int NOT NULL CHECK ("hskLevel" BETWEEN 1 AND 9),
        "wasExposed" boolean NOT NULL,
        status varchar(10) NOT NULL CHECK (status IN ('pending', 'granted')),
        PRIMARY KEY ("userId", "groupKey")
      );
      CREATE INDEX pet_exam_reward_window_idx ON pet_exam_reward ("userId", "studyDate");
      CREATE TABLE pet_study_day (
        "userId" int NOT NULL REFERENCES pet_account("userId") ON DELETE CASCADE,
        day date NOT NULL,
        protected boolean NOT NULL DEFAULT false,
        PRIMARY KEY ("userId", day)
      );
      CREATE TABLE pet_legacy_exp_snapshot (
        "userId" int PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
        exp int NOT NULL
      );
      INSERT INTO pet_legacy_exp_snapshot SELECT id, "currentExp" FROM "user" WHERE "currentExp" <> 0;
      UPDATE "user" SET "currentExp" = 0 WHERE "currentExp" <> 0;
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      UPDATE "user" u SET "currentExp" = s.exp
      FROM pet_legacy_exp_snapshot s WHERE u.id = s."userId" AND u."currentExp" = 0;
      DROP TABLE pet_legacy_exp_snapshot, pet_study_day, pet_exam_reward,
        pet_exam_exposure, pet_exam_group, pet_exam_access, pet_companion,
        pet_egg, pet_action, pet_ledger, pet_account, pet_config_revision, pet_config;
    `);
  }
}
