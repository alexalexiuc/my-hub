import { describe, expect, it } from 'vitest';
import { findBankAccounts } from './bank-message';

const account = (id: number, bankName: string, cardLastFour: string) => ({ id, details: { bankName, cardLastFour } });
const accounts = [account(1, 'MICB', '1111'), account(2, 'maib', '2222, 3333'), account(3, 'maib', '10000000001')];
const ids = (number: string, bank?: string) => findBankAccounts(accounts, number, bank).map(a => a.id);

describe('findBankAccounts', () => {
  it('finds a card among several, and an account number', () => {
    expect(ids('3333', 'MAIB')).toEqual([2]);
    expect(ids('10000000001', 'maib')).toEqual([3]);
  });

  it('needs the whole number and the right bank', () => {
    expect(ids('0001', 'maib')).toEqual([]);
    expect(ids('1111', 'maib')).toEqual([]);
    expect(ids('1111')).toEqual([1]);
  });

  it('ignores accounts without details', () => {
    expect(findBankAccounts([{ details: null }], '1111')).toEqual([]);
  });
});
