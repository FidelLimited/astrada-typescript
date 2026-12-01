// Type tests of the 2.x API classes kept in 3.0 (checked by `npm run test:snippets`).
import { CardFromJSON, type Card, type CardCountryEnum, type CardNetworkEnum, type Transaction } from '@astrada.co/ts-astrada-sdk';

// E7 and E16: enums are open in the 2.x models too; a country outside the documented list type-checks.
const country: CardCountryEnum = 'DNK';
const network: CardNetworkEnum = 'discover';
const card: Card = CardFromJSON({});
void country; void network; void card;

// C6: a date-only field is a string, not a Date.
declare const transaction: Transaction;
const day: string | null = transaction.transactionOccurrenceDate;
// @ts-expect-error not a Date any more
const asDate: Date | null = transaction.transactionOccurrenceDate;
void day; void asDate;
