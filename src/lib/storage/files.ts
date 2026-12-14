import "server-only";

import type { FileAccessClassification, Prisma } from "@/generated/prisma";
import { AppHttpError } from "@/lib/http/responses";

/**
 * Baseline upload constraints (`POL-16`, approved 2026-12-13).
 * Decouples finance/domain modules from any external object-storage vendor (`C-05`, `POL-17B`).
 */
export const POL16_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const POL16_VIDEO_MIME_TYPES = ["video/mp4", "video/webm"] as const;

export const POL16_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
export const POL16_VIDEO_MAX_BYTES = 25 * 1024 * 1024;

export interface ValidatedEvidenceFile {
  id: string;
  mimeType: string;
  sizeBytes: number;
  accessClassification: FileAccessClassification;
}

/**
 * Validates that an evidence `File` record exists, is `AVAILABLE` (uploaded/finalized),
 * complies with `POL-16` MIME and byte limits, and uses a private classification (`C-05`).
 */
export async function requireAvailableEvidenceFile(
  tx: Prisma.TransactionClient,
  fileId: string,
  options: {
    allowedClassifications?: FileAccessClassification[];
    fieldLabel?: string;
  } = {},
): Promise<ValidatedEvidenceFile> {
  const label = options.fieldLabel ?? "Evidence file";
  const allowedClassifications = options.allowedClassifications ?? [
    "PRIVATE_OPERATIONAL",
    "HIGHLY_SENSITIVE",
  ];

  const file = await tx.file.findUnique({
    where: { id: fileId },
    select: {
      id: true,
      mimeType: true,
      sizeBytes: true,
      status: true,
      accessClassification: true,
    },
  });

  if (!file) {
    throw new AppHttpError(404, "EVIDENCE_FILE_NOT_FOUND", `${label} record was not found`);
  }

  if (file.status !== "AVAILABLE") {
    throw new AppHttpError(
      409,
      "EVIDENCE_FILE_UNAVAILABLE",
      `${label} is not finalized/AVAILABLE for verification`,
    );
  }

  if (!allowedClassifications.includes(file.accessClassification)) {
    throw new AppHttpError(
      400,
      "INVALID_EVIDENCE_CLASSIFICATION",
      `${label} must use an authorized private access classification`,
    );
  }

  if (
    !POL16_DOCUMENT_MIME_TYPES.includes(file.mimeType as (typeof POL16_DOCUMENT_MIME_TYPES)[number])
  ) {
    throw new AppHttpError(
      400,
      "INVALID_EVIDENCE_MIME_TYPE",
      `${label} MIME type must be PDF, JPEG, PNG, or WEBP (POL-16)`,
    );
  }

  if (file.sizeBytes <= 0 || file.sizeBytes > POL16_DOCUMENT_MAX_BYTES) {
    throw new AppHttpError(
      400,
      "INVALID_EVIDENCE_SIZE",
      `${label} size must be between 1 byte and 5 MB (POL-16)`,
    );
  }

  return {
    id: file.id,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    accessClassification: file.accessClassification,
  };
}
