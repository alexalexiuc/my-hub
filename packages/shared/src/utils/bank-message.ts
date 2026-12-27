/**
 * Matching parsed bank messages to accounts.
 *
 * @exports findBankAccounts - The accounts a card ending or account number belongs to.
 */
import { getAccountIdentity } from './finances';

/** Accounts of `bank` (any bank when left out) whose details list the card ending or account number. */
export function findBankAccounts<T extends { details: unknown }>(accounts: T[], number: string, bank?: string): T[] {
  return accounts.filter(({ details }) => {
    const { bankName, cardLastFour } = getAccountIdentity(details);
    if (bank !== undefined && bankName?.trim().toLowerCase() !== bank.trim().toLowerCase()) return false;
    return (cardLastFour ?? '').split(',').some(part => part.trim() === number);
  });
}
