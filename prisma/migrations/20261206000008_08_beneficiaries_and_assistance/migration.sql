-- KWOMS Milestone 1 Migration 08: Beneficiaries, Assistance Records (POL-04 1:1 Expense FK), Documents, and Media

-- CreateTable
CREATE TABLE "beneficiaries" (
    "id" UUID NOT NULL,
    "beneficiary_code" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "national_id_ref" TEXT,
    "notes" TEXT,
    "status" "BeneficiaryStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "beneficiaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistance_records" (
    "id" UUID NOT NULL,
    "beneficiary_id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "assistance_date" DATE NOT NULL,
    "purpose" TEXT NOT NULL,
    "private_notes" TEXT,
    "recorded_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "assistance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "beneficiary_documents" (
    "id" UUID NOT NULL,
    "beneficiary_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "document_type" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "beneficiary_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "beneficiary_media" (
    "id" UUID NOT NULL,
    "beneficiary_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "media_type" "MediaType" NOT NULL,
    "caption" TEXT,
    "is_published" BOOLEAN NOT NULL DEFAULT false,
    "consent_recorded" BOOLEAN NOT NULL DEFAULT false,
    "approved_by_user_id" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "beneficiary_media_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "beneficiaries_beneficiary_code_key" ON "beneficiaries"("beneficiary_code");

-- CreateIndex
CREATE INDEX "beneficiaries_status_idx" ON "beneficiaries"("status");

-- CreateIndex
CREATE UNIQUE INDEX "assistance_records_expense_id_key" ON "assistance_records"("expense_id");

-- CreateIndex
CREATE INDEX "assistance_records_beneficiary_id_assistance_date_idx" ON "assistance_records"("beneficiary_id", "assistance_date");

-- CreateIndex
CREATE INDEX "beneficiary_documents_beneficiary_id_idx" ON "beneficiary_documents"("beneficiary_id");

-- CreateIndex
CREATE INDEX "beneficiary_media_beneficiary_id_is_published_idx" ON "beneficiary_media"("beneficiary_id", "is_published");

-- AddForeignKey
ALTER TABLE "assistance_records" ADD CONSTRAINT "assistance_records_beneficiary_id_fkey" FOREIGN KEY ("beneficiary_id") REFERENCES "beneficiaries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistance_records" ADD CONSTRAINT "assistance_records_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistance_records" ADD CONSTRAINT "assistance_records_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "beneficiary_documents" ADD CONSTRAINT "beneficiary_documents_beneficiary_id_fkey" FOREIGN KEY ("beneficiary_id") REFERENCES "beneficiaries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "beneficiary_documents" ADD CONSTRAINT "beneficiary_documents_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "beneficiary_media" ADD CONSTRAINT "beneficiary_media_beneficiary_id_fkey" FOREIGN KEY ("beneficiary_id") REFERENCES "beneficiaries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "beneficiary_media" ADD CONSTRAINT "beneficiary_media_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "beneficiary_media" ADD CONSTRAINT "beneficiary_media_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
