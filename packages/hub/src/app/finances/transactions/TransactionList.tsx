'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button, Divider, IconButton, Pill, SectionLabel, SubText, SwipeRow } from '@/components';
import { PencilIcon, TrashIcon, InfoCircleIcon } from '@/components/icons';
import { cn, apiFetch } from '@/lib/utils';
import { CategoryIcon } from '../ui';
import { categoryIconEmoji } from '../categoryIcons';
import { TransactionTypes } from '@my-hub/shared/constants';
import { formatTransactionDate } from '../finances.utils';
import { transactionEvents } from './transactionEvents';
import { TransactionModal } from './TransactionModal';
import { CorrectionEditModal } from './CorrectionEditModal';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { TransactionExtrasModal } from './TransactionExtrasModal';
import { TransactionAmount } from './TransactionAmount';
import type { TransactionDetails } from '@my-hub/shared/types';
import type { TransactionListItem, TransactionsListResponse } from '@/app/api/finances/transactions/route';
import type { TransactionType } from '@my-hub/shared/constants';

export type { TransactionListItem as TransactionItem };

type TransactionListProps = {
  month?: string;
  fromDate?: string;
  toDate?: string;
  type?: TransactionType;
  categoryId?: number;
  accountId?: number;
  payeeId?: number;
  label?: string;
  addedByUserId?: string;
  amountGte?: number;
  amountLte?: number;
  search?: string;
  limit?: number;
  emptyMessage?: string;
};

function UserAvatar({ initials }: { initials: string | null | undefined }) {
  if (!initials) return null;
  return (
    <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--card2)] text-[9px] font-semibold uppercase text-[var(--muted)]">
      {initials}
    </span>
  );
}

export function TransactionList({
  month,
  fromDate,
  toDate,
  type,
  categoryId,
  accountId,
  payeeId,
  label,
  addedByUserId,
  amountGte,
  amountLte,
  search,
  limit = 50,
  emptyMessage = 'No transactions yet',
}: TransactionListProps) {
  const [transactions, setTransactions] = useState<TransactionListItem[]>([]);
  const [budgetCurrency, setBudgetCurrency] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [editCorrectionTx, setEditCorrectionTx] = useState<TransactionListItem | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const [openRowId, setOpenRowId] = useState<number | null>(null);
  const [extrasModal, setExtrasModal] = useState<{ extras: TransactionDetails; currency: string } | null>(null);

  const fetchPage = useCallback(
    async (reset: boolean, currentOffset: number) => {
      if (reset) setLoading(true);
      else setLoadingMore(true);
      try {
        const result = await apiFetch<TransactionsListResponse>('/api/finances/transactions', {
          query: {
            type,
            categoryId,
            accountId,
            payeeId,
            label,
            month,
            fromDate,
            toDate,
            addedByUserId,
            amountGte,
            amountLte,
            search,
            limit,
            offset: currentOffset,
          },
          silentToast: true,
        });
        setBudgetCurrency(result.currency);
        if (reset) {
          setTransactions(result.transactions);
          setOffset(result.transactions.length);
        } else {
          setTransactions(prev => [...prev, ...result.transactions]);
          setOffset(currentOffset + result.transactions.length);
        }
        setHasMore(result.transactions.length >= limit);
      } finally {
        if (reset) setLoading(false);
        else setLoadingMore(false);
      }
    },
    [
      type,
      categoryId,
      accountId,
      payeeId,
      label,
      month,
      fromDate,
      toDate,
      addedByUserId,
      amountGte,
      amountLte,
      search,
      limit,
    ],
  );

  useEffect(() => {
    fetchPage(true, 0);
  }, [fetchPage]);

  useEffect(() => {
    const handler = () => fetchPage(true, 0);
    transactionEvents.on('changed', handler);
    return () => transactionEvents.off('changed', handler);
  }, [fetchPage]);

  if (loading) {
    return (
      <div className="flex flex-col gap-0">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="h-[52px]"
            style={{
              borderBottom: `1px solid var(--border)22`,
              background: i % 2 === 0 ? 'var(--card)' : 'transparent',
              opacity: 0.5,
            }}
          />
        ))}
      </div>
    );
  }

  if (transactions.length === 0) {
    return <div className="py-6 text-center text-[13px] text-[var(--subtle)]">{emptyMessage}</div>;
  }

  return (
    <>
      {/* Desktop column headers */}
      <div className="hidden md:flex items-center gap-3 pb-1.5 border-b border-[var(--border)]">
        <span className="size-6 shrink-0" />
        <SectionLabel className="mb-0! w-[110px] shrink-0">Category</SectionLabel>
        <SectionLabel className="mb-0! w-[88px] shrink-0 text-right">Date</SectionLabel>
        <SectionLabel className="mb-0! w-[140px] shrink-0">Payee</SectionLabel>
        <SectionLabel className="mb-0! flex-1">Memo</SectionLabel>
        <SectionLabel className="mb-0! w-[100px] shrink-0">Account</SectionLabel>
        <SectionLabel className="mb-0! w-[120px] shrink-0 text-right">Amount</SectionLabel>
        <span className="w-7 shrink-0" />
      </div>

      {transactions.map((tx, i) => {
        const isTransfer = tx.type === TransactionTypes.Transfer;
        const catColor = tx.categoryColor ?? (tx.isCorrection ? 'var(--amber)' : 'var(--muted)');

        const desktopPayee = tx.isCorrection
          ? (tx.notes ?? 'Balance Correction')
          : isTransfer && tx.accountName && tx.toAccountName
            ? `${tx.accountName} ↔ ${tx.toAccountName}`
            : (tx.payeeName ?? '—');

        const accountName = tx.accountName ?? '—';
        const desktopMemo = !tx.isCorrection ? (tx.notes ?? null) : null;

        const mobileLabel = tx.isCorrection
          ? (tx.notes ?? 'Balance Correction')
          : isTransfer && tx.accountName && tx.toAccountName
            ? `${tx.accountName} ↔ ${tx.toAccountName}`
            : (tx.payeeName ?? '—');

        const amountColorClass =
          tx.type === TransactionTypes.Income
            ? 'text-[var(--green)]'
            : isTransfer
              ? 'text-[var(--blue)]'
              : 'text-[var(--red)]';

        return (
          <div key={tx.id}>
            {i > 0 && <Divider />}

            {/* ── Mobile row (< md) — SwipeRow ── */}
            <div data-layout="mobile" className="md:hidden">
              <SwipeRow
                isOpen={openRowId === tx.id}
                onOpen={() => setOpenRowId(tx.id)}
                onClose={() => setOpenRowId(null)}
                onEdit={() => (tx.isCorrection ? setEditCorrectionTx(tx) : setEditId(tx.id))}
                onDelete={() => setPendingDeleteId(tx.id)}
              >
                <div className="flex items-center gap-2.5 py-2.5 pl-[14px] pr-[14px] md:pl-0 md:pr-2">
                  <CategoryIcon color={catColor} size="sm">
                    {tx.isCorrection ? '⚖' : isTransfer ? '↔' : categoryIconEmoji(tx.categoryIcon)}
                  </CategoryIcon>

                  <div className="min-w-0 flex-1">
                    <div
                      className={cn(
                        'truncate text-[13px] font-medium leading-snug',
                        tx.isCorrection ? 'text-[var(--amber)]' : 'text-[var(--text)]',
                      )}
                    >
                      {mobileLabel}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                      {tx.categoryName && <Pill label={tx.categoryName} color={catColor} />}
                      {tx.labels?.slice(0, 2).map(lbl => (
                        <Pill key={lbl} label={lbl} color="var(--accent)" />
                      ))}
                      {(tx.labels?.length ?? 0) > 2 && <SubText>+{(tx.labels?.length ?? 0) - 2}</SubText>}
                      <SubText className="truncate">{accountName}</SubText>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <TransactionAmount
                      transaction={tx}
                      budgetCurrency={budgetCurrency}
                      className={cn('text-[13px] font-semibold tabular-nums leading-snug', amountColorClass)}
                    />
                    <div className="flex items-center justify-end gap-1.5 mt-0.5">
                      {tx.extras && (
                        <IconButton
                          variant="ghost"
                          label="View transaction extras"
                          icon={<InfoCircleIcon className="size-3" />}
                          onClick={() =>
                            setExtrasModal({
                              extras: tx.extras as unknown as TransactionDetails,
                              currency: tx.accountCurrency,
                            })
                          }
                          className="p-1 text-[var(--muted)] hover:bg-[var(--card2)] hover:text-[var(--accent)]"
                        />
                      )}
                      <SubText>{formatTransactionDate(tx.date)}</SubText>
                      <UserAvatar initials={tx.addedByInitials} />
                    </div>
                  </div>
                </div>
              </SwipeRow>
            </div>

            {/* ── Desktop row (md+) ── */}
            <div data-layout="desktop" className="group relative hidden md:flex items-center gap-3 py-1.5">
              <CategoryIcon color={catColor} size="sm">
                {tx.isCorrection ? '⚖' : isTransfer ? '↔' : categoryIconEmoji(tx.categoryIcon)}
              </CategoryIcon>

              <div className="w-[110px] shrink-0">
                {tx.categoryName && <Pill label={tx.categoryName} color={catColor} />}
              </div>

              <SubText className="w-[88px] shrink-0 text-right">{formatTransactionDate(tx.date)}</SubText>

              <span
                className={cn(
                  'w-[140px] shrink-0 truncate text-[13px] font-medium',
                  tx.isCorrection ? 'text-[var(--amber)]' : 'text-[var(--text)]',
                )}
                title={desktopPayee}
              >
                {desktopPayee}
              </span>

              <div className="flex flex-1 min-w-0 items-center gap-1.5">
                {tx.labels?.slice(0, 2).map(lbl => (
                  <Pill key={lbl} label={lbl} color="var(--accent)" />
                ))}
                {(tx.labels?.length ?? 0) > 2 && <SubText>+{(tx.labels?.length ?? 0) - 2}</SubText>}
                <span className="min-w-0 truncate text-[12px] text-[var(--subtle)]" title={desktopMemo ?? ''}>
                  {desktopMemo}
                </span>
                {tx.extras && (
                  <>
                    <IconButton
                      variant="ghost"
                      label="View transaction extras"
                      icon={<InfoCircleIcon className="size-3" />}
                      onClick={() =>
                        setExtrasModal({
                          extras: tx.extras as unknown as TransactionDetails,
                          currency: tx.accountCurrency,
                        })
                      }
                      className="p-1 text-[var(--muted)] hover:bg-[var(--card2)] hover:text-[var(--accent)]"
                    />
                  </>
                )}
              </div>

              <SubText className="w-[100px] shrink-0 truncate" title={accountName}>
                {accountName}
              </SubText>

              <div className="w-[120px] shrink-0 text-right">
                <TransactionAmount
                  transaction={tx}
                  budgetCurrency={budgetCurrency}
                  className={cn('text-[13px] font-semibold tabular-nums', amountColorClass)}
                />
              </div>

              <div className="w-7 shrink-0 flex items-center justify-center">
                <UserAvatar initials={tx.addedByInitials} />
              </div>

              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-hover:pointer-events-auto">
                <div className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-1.5 py-1 shadow-xs">
                  <IconButton
                    label="Edit"
                    icon={<PencilIcon className="size-3.5" />}
                    onClick={() => (tx.isCorrection ? setEditCorrectionTx(tx) : setEditId(tx.id))}
                    className="bg-transparent p-1 text-[var(--muted)] hover:bg-[var(--card2)] hover:text-[var(--text)]"
                  />
                  <span className="h-3 w-px bg-[var(--border)]" />
                  <IconButton
                    label="Delete"
                    icon={<TrashIcon className="size-3.5" />}
                    onClick={() => setPendingDeleteId(tx.id)}
                    className="bg-transparent p-1 text-[var(--muted)] hover:bg-[var(--red)]/10 hover:text-[var(--red)]"
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {hasMore && (
        <div className="px-[14px] pb-[14px] md:px-0 md:pb-0">
          <Button
            variant="ghost"
            onClick={() => fetchPage(false, offset)}
            disabled={loadingMore}
            className={cn('mt-2.5 w-full p-2 text-xs text-[var(--muted)]', loadingMore && 'opacity-60')}
          >
            {loadingMore ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      )}

      {editId !== null && (
        <TransactionModal
          editId={editId}
          onCloseAction={() => setEditId(null)}
          onSavedAction={() => {
            setEditId(null);
            transactionEvents.emit('changed');
          }}
        />
      )}

      {editCorrectionTx && (
        <CorrectionEditModal
          transaction={editCorrectionTx}
          currency={editCorrectionTx.accountCurrency}
          onClose={() => setEditCorrectionTx(null)}
          onSaved={() => {
            setEditCorrectionTx(null);
            transactionEvents.emit('changed');
          }}
        />
      )}

      {pendingDeleteId !== null && (
        <ConfirmDeleteModal
          transactionId={pendingDeleteId}
          onClose={() => setPendingDeleteId(null)}
          onDeleted={() => {
            setPendingDeleteId(null);
            transactionEvents.emit('changed');
          }}
        />
      )}

      {extrasModal !== null && (
        <TransactionExtrasModal
          extras={extrasModal.extras}
          currency={extrasModal.currency}
          onClose={() => setExtrasModal(null)}
        />
      )}
    </>
  );
}
