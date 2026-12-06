-- KWOMS Milestone 1 Migration 03: System Settings and Effective-Dated Setting History

-- CreateTable
CREATE TABLE "system_settings" (
    "id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT,
    "is_sensitive" BOOLEAN NOT NULL DEFAULT false,
    "updated_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_setting_history" (
    "id" UUID NOT NULL,
    "setting_id" UUID NOT NULL,
    "setting_key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "effective_from" TIMESTAMPTZ(6) NOT NULL,
    "effective_to" TIMESTAMPTZ(6),
    "change_reason" TEXT,
    "changed_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_setting_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "system_settings_key_key" ON "system_settings"("key");

-- CreateIndex
CREATE UNIQUE INDEX "system_settings_id_key_key" ON "system_settings"("id", "key");

-- CreateIndex
CREATE INDEX "system_setting_history_setting_key_effective_from_idx" ON "system_setting_history"("setting_key", "effective_from");

-- CreateIndex
CREATE INDEX "system_setting_history_setting_id_effective_from_idx" ON "system_setting_history"("setting_id", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "system_setting_history_setting_id_effective_from_key" ON "system_setting_history"("setting_id", "effective_from");

-- AddForeignKey
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_updated_by_user_id_fkey" FOREIGN KEY ("updated_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "system_setting_history" ADD CONSTRAINT "system_setting_history_setting_id_setting_key_fkey" FOREIGN KEY ("setting_id", "setting_key") REFERENCES "system_settings"("id", "key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "system_setting_history" ADD CONSTRAINT "system_setting_history_changed_by_user_id_fkey" FOREIGN KEY ("changed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
