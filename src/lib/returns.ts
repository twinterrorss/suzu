/**
 * Returns: a sale returned by the buyer or goods returned to the supplier. The record keeps a positive
 * amount (PostgreSQL checks amount > 0) and is marked `isReturn`; for taxes, VAT, reports and contracts it
 * counts with a minus, reducing income, expenses and VAT of the period of the return.
 */
export interface Returnable { amount: number; vatAmount?: number; isReturn?: true }

/** The record as it counts: a return with negative amount and VAT. */
export function signed<T extends Returnable>(record: T): T {
  if (!record.isReturn) return record;
  return { ...record, amount: -record.amount, ...(typeof record.vatAmount === 'number' ? { vatAmount: -record.vatAmount } : {}) };
}

/** The amount as it counts: negative for a return. */
export const signedAmount = (record: Returnable) => record.isReturn ? -record.amount : record.amount;

export const RETURN_BADGE = 'ml-2 whitespace-nowrap rounded-full bg-rose-100 px-2 py-0.5 text-xs text-rose-700';
