import { after } from 'next/server';
import { z } from 'zod';
import { ApiKeyScopes, SupportedCurrencies } from '@my-hub/shared/constants';
import { addBankPayments } from '@my-hub/shared/services';
import { route } from '@/lib/api/route';
import { settleChecks } from '@/lib/receipt-payments';
import { pastOrTodayDateSchema } from '@/lib/schemas/common';

export const runtime = 'nodejs';

/** A receipt that waited for this payment is linked to it just after it is added. */
const RECEIPT_LINK_MS = 5000;

const message = {
  id: z.string().min(1).max(64),
  bank: z.string().trim().min(1).max(40),
  date: pastOrTodayDateSchema,
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be HH:MM'),
  amount: z.number().positive().max(100_000_000),
  currency: z.enum(SupportedCurrencies),
};
const accountNumber = z.string().regex(/^\w{4,34}$/);

const paymentSchema = z.discriminatedUnion('kind', [
  z.object({
    ...message,
    kind: z.literal('card_purchase'),
    card: accountNumber,
    merchant: z.string().trim().min(1).max(120),
    cashback: z.string().max(40).optional(),
  }),
  z.object({ ...message, kind: z.literal('transfer_to_card'), fromAccount: accountNumber, toCard: accountNumber }),
  z.object({ ...message, kind: z.literal('cashback_payout'), account: accountNumber }),
]);

/** Adds payments parsed from bank messages. Sending the same `id` again changes nothing. */
export const POST = route({
  apiKey: ApiKeyScopes.BankPayments,
  body: z.object({ payments: z.array(paymentSchema).min(1).max(50) }),
})(async ({ user, body }) => {
  const results = await addBankPayments(user.id, body.payments);
  if (results.some(r => r.status === 'added')) {
    after(async () => {
      await new Promise(resolve => setTimeout(resolve, RECEIPT_LINK_MS));
      await settleChecks(user.id);
    });
  }
  return { results };
});
