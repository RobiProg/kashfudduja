import "server-only";

import { Prisma } from "@/generated/prisma";
import { AppHttpError } from "@/lib/http/responses";

export type MoneyInput = string | number | Prisma.Decimal;

export const BDT_ZERO = new Prisma.Decimal("0.00");
export const BDT_COMMITTEE_THRESHOLD = new Prisma.Decimal("5000.00");

const MONEY_STRING_PATTERN = /^-?\d+(?:\.\d{1,2})?$/;

/**
 * Parses and normalizes an authoritative BDT money value into `Prisma.Decimal`
 * with at most 2 decimal places (`NUMERIC(14,2)`), never relying on binary floating point.
 */
export function parseMoney(
  raw: MoneyInput,
  options: { allowZero?: boolean; allowNegative?: boolean; fieldName?: string } = {},
): Prisma.Decimal {
  const field = options.fieldName ?? "amount";

  let normalizedStr: string;
  if (raw instanceof Prisma.Decimal) {
    if (!raw.isFinite()) {
      throw new AppHttpError(400, "INVALID_MONEY_AMOUNT", `${field} must be a finite decimal`);
    }
    normalizedStr = raw.toFixed(2);
  } else if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      throw new AppHttpError(400, "INVALID_MONEY_AMOUNT", `${field} must be a finite number`);
    }
    normalizedStr = String(raw);
  } else {
    normalizedStr = raw.trim();
  }

  if (!MONEY_STRING_PATTERN.test(normalizedStr)) {
    throw new AppHttpError(
      400,
      "INVALID_MONEY_AMOUNT",
      `${field} must be a valid decimal with at most 2 decimal places`,
    );
  }

  const decimal = new Prisma.Decimal(normalizedStr);
  if (decimal.decimalPlaces() > 2) {
    throw new AppHttpError(
      400,
      "INVALID_MONEY_AMOUNT",
      `${field} cannot have more than 2 decimal places`,
    );
  }
  if (!options.allowNegative && decimal.isNegative()) {
    throw new AppHttpError(400, "INVALID_MONEY_AMOUNT", `${field} cannot be negative`);
  }
  if (!options.allowZero && decimal.isZero()) {
    throw new AppHttpError(400, "INVALID_MONEY_AMOUNT", `${field} must be greater than zero`);
  }
  if (decimal.abs().greaterThan("999999999999.99")) {
    throw new AppHttpError(400, "INVALID_MONEY_AMOUNT", `${field} exceeds maximum NUMERIC(14,2)`);
  }

  return new Prisma.Decimal(decimal.toFixed(2));
}

export function formatMoney(value: Prisma.Decimal | string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return "0.00";
  }
  return new Prisma.Decimal(value).toFixed(2);
}

export function addMoney(a: Prisma.Decimal, b: Prisma.Decimal): Prisma.Decimal {
  return a.plus(b);
}

export function subMoney(a: Prisma.Decimal, b: Prisma.Decimal): Prisma.Decimal {
  return a.minus(b);
}
