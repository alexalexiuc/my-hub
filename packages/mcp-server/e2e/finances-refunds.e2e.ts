import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { getE2eEnv } from './helpers/env.js';
import { generateToken } from './helpers/token.js';
import { createMcpClient, parseToolResult, type McpClient } from './helpers/mcp-client.js';

interface ListContextResult {
  accounts: Array<{ id: number; currency: string }>;
}

interface AddTransactionsResult {
  results: Array<{ transactionId?: number; reportingAmount?: number; error?: string }>;
}

interface AggregatesResult {
  groups: Array<{ key: string; id?: number; total: number; transactionCount: number }>;
}

interface CashflowResult {
  totalIncome: number;
  totalExpenses: number;
}

interface QueryResult {
  transactions: Array<{
    id: number;
    reportingAmount: number;
    refundOfTransactionId?: number;
    refundedAmount?: number;
    netReportingAmount?: number;
  }>;
}

function toolText(result: Awaited<ReturnType<McpClient['callTool']>>): { isError: boolean; text: string } {
  const { content, isError } = result as { content: Array<{ text?: string }>; isError?: boolean };
  return { isError: isError === true, text: content[0]?.text ?? '' };
}

/**
 * Refunds: an income linked to an expense (refundOfTransactionId) is subtracted from that expense in reports — in
 * the expense's category and month — and left out of income. Unlinked income in the same category stays income.
 */
describe('finances — refunds', () => {
  let client: McpClient;
  let accountId: number | undefined;
  let categoryId: number | undefined;
  const createdIds: number[] = [];
  const runId = Date.now().toString(36);
  // Far-future months keep these rows clear of any other data in the budget.
  const expenseDate = '2097-02-10';
  const refundDate = '2097-03-05';
  const febRange = { dateFrom: '2097-02-01', dateTo: '2097-02-28' };
  const marRange = { dateFrom: '2097-03-01', dateTo: '2097-03-31' };

  async function add(transactions: Array<Record<string, unknown>>): Promise<AddTransactionsResult['results']> {
    const result = await client.callTool({
      name: 'finances_add_transactions',
      arguments: { accountId, createPayee: true, transactions },
    });
    const rows = parseToolResult<AddTransactionsResult>(result).results;
    for (const row of rows) if (row.transactionId !== undefined) createdIds.push(row.transactionId);
    return rows;
  }

  async function categoryTotal(range: { dateFrom: string; dateTo: string }, type: 'expense' | 'income') {
    const data = parseToolResult<AggregatesResult>(
      await client.callTool({
        name: 'finances_get_spending_aggregates',
        arguments: { ...range, groupBy: 'category', type, categoryId },
      }),
    );
    return data.groups.find(g => g.id === categoryId)?.total ?? 0;
  }

  beforeAll(async () => {
    const { baseUrl } = getE2eEnv();
    client = await createMcpClient(baseUrl, '/finances/mcp', await generateToken());
    const context = parseToolResult<ListContextResult>(
      await client.callTool({ name: 'finances_list_context', arguments: {} }),
    );
    accountId = context.accounts[0]?.id;
    const category = parseToolResult<{ id: number }>(
      await client.callTool({
        name: 'finances_upsert_category',
        arguments: { name: `[e2e:${runId}] Refund test`, icon: 'drama', color: '#888888' },
      }),
    );
    categoryId = category.id;
  });

  afterAll(async () => {
    // Refunds first: an expense with linked refunds cannot be deleted.
    for (const transactionId of [...createdIds].reverse()) {
      await client.callTool({ name: 'finances_delete_transaction', arguments: { transactionId } });
    }
    await client.close();
  });

  it('nets linked refunds from the expense, in its category and month, and leaves them out of income', async () => {
    if (!accountId) {
      console.log('No accounts found, skipping test');
      return;
    }

    const [expense] = await add([
      {
        type: 'expense',
        amount: 840,
        date: expenseDate,
        categoryId,
        payeeName: `[e2e:${runId}] Party`,
        notes: 'party',
      },
    ]);
    expect(expense!.error).toBeUndefined();
    const expenseId = expense!.transactionId!;

    const before = await categoryTotal(febRange, 'expense');
    const marIncomeBefore = parseToolResult<CashflowResult>(
      await client.callTool({ name: 'finances_get_cashflow_summary', arguments: marRange }),
    ).totalIncome;

    // Two friends repay their share in March (linked), plus a gift in the same category (not linked).
    const rows = await add([
      { type: 'income', amount: 360, date: refundDate, categoryId, refundOfTransactionId: expenseId, notes: 'share 1' },
      { type: 'income', amount: 360, date: refundDate, categoryId, refundOfTransactionId: expenseId, notes: 'share 2' },
      { type: 'income', amount: 50, date: refundDate, categoryId, notes: 'gift, not a refund' },
    ]);
    expect(rows.every(r => r.error === undefined)).toBe(true);

    // February spending drops by what came back (720 in the account currency → its reporting value).
    const after = await categoryTotal(febRange, 'expense');
    expect(after).toBeLessThan(before);
    expect(after / before).toBeCloseTo(120 / 840, 2);

    // March income counts only the gift, not the two refunds.
    const marIncomeAfter = parseToolResult<CashflowResult>(
      await client.callTool({ name: 'finances_get_cashflow_summary', arguments: marRange }),
    ).totalIncome;
    const giftReporting = marIncomeAfter - marIncomeBefore;
    expect(await categoryTotal(marRange, 'income')).toBeCloseTo(giftReporting, 2);
    expect(giftReporting / before).toBeCloseTo(50 / 840, 2);

    // The list shows both sides of the link.
    const list = parseToolResult<QueryResult>(
      await client.callTool({
        name: 'finances_query_transactions',
        arguments: { fromDate: expenseDate, toDate: refundDate, categoryId, accountId },
      }),
    );
    const listedExpense = list.transactions.find(t => t.id === expenseId)!;
    expect(listedExpense.refundedAmount! / listedExpense.reportingAmount).toBeCloseTo(720 / 840, 2);
    expect(listedExpense.netReportingAmount! / listedExpense.reportingAmount).toBeCloseTo(120 / 840, 2);
    expect(list.transactions.filter(t => t.refundOfTransactionId === expenseId)).toHaveLength(2);
  });

  it('rejects invalid links and protects an expense that has refunds', async () => {
    if (!accountId) return;

    const [expense] = await add([{ type: 'expense', amount: 10, date: expenseDate, categoryId, notes: 'protected' }]);
    const expenseId = expense!.transactionId!;

    // An expense cannot be a refund.
    const [badType] = await add([
      { type: 'expense', amount: 1, date: refundDate, categoryId, refundOfTransactionId: expenseId, notes: 'bad' },
    ]);
    expect(badType!.error).toMatch(/only an income/i);

    // A refund must point at an expense.
    const [refund] = await add([
      { type: 'income', amount: 5, date: refundDate, refundOfTransactionId: expenseId, notes: 'refund' },
    ]);
    const [badTarget] = await add([
      { type: 'income', amount: 1, date: refundDate, refundOfTransactionId: refund!.transactionId, notes: 'bad' },
    ]);
    expect(badTarget!.error).toMatch(/not an expense/i);

    // Deleting or retyping the refunded expense is blocked until the refund is unlinked.
    const del = toolText(
      await client.callTool({ name: 'finances_delete_transaction', arguments: { transactionId: expenseId } }),
    );
    expect(del.isError).toBe(true);
    expect(del.text).toMatch(/linked refund/i);

    const retype = toolText(
      await client.callTool({
        name: 'finances_update_transaction',
        arguments: { transactionId: expenseId, type: 'income' },
      }),
    );
    expect(retype.isError).toBe(true);

    const unlink = toolText(
      await client.callTool({
        name: 'finances_update_transaction',
        arguments: { transactionId: refund!.transactionId, refundOfTransactionId: null },
      }),
    );
    expect(unlink.isError).toBe(false);
  });
});
