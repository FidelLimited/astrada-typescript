/*
 * Recipe 5: list a subaccount's cards with their current state.
 *
 * A card's state lives on its card subscription (active, pending, deactivated, expired, ...). A
 * card enrolled more than once has more than one subscription, so this reads every subscription
 * of the subaccount with its card embedded (one list, no call per card) and keeps one per card:
 * an active one first, then a pending one, else the newest.
 *
 * Scopes: card-subscriptions:read, and cards:read for the embedded card.
 * Environment: sandbox or production.
 *
 * Run it:  npx tsx examples/05-list-cards-with-state.ts
 * Needs:   ASTRADA_ACCOUNT_ID, ASTRADA_CLIENT_ID, ASTRADA_CLIENT_SECRET, ASTRADA_ENVIRONMENT
 *          (sandbox or production, default sandbox), ASTRADA_SUBACCOUNT_ID.
 */
import { pathToFileURL } from 'node:url';
import { Astrada, expanded } from '@astrada.co/ts-astrada-sdk';
import type { CardSubscription } from '@astrada.co/ts-astrada-sdk/types';

// cookbook:start ranking
/** One card, as your page shows it. */
export interface CardRow {
  cardId: string;
  /** Absent when the subscription's card is missing or was deleted (`expanded(subscription).card` is then undefined). */
  last4?: string;
  network?: string | null;
  expiry?: string;
  state: string;
  subscriptionId: string;
  enrolledAt: string;
}

/** Higher wins when a card has several subscriptions. Other states, and states newer than this code, rank 0. */
function rank(state: string): number {
  if (state === 'active') return 2;
  if (state === 'pending') return 1;
  return 0;
}

function better(candidate: CardSubscription, current: CardSubscription): boolean {
  const byState = rank(candidate.state) - rank(current.state);
  if (byState !== 0) return byState > 0;
  return Date.parse(candidate.createdAt) > Date.parse(current.createdAt);
}

// cookbook:end ranking
// cookbook:start cards-with-state
/** Every card of the subaccount with the state of its current subscription. */
export async function cardsWithState(astrada: Astrada, subaccountId: string): Promise<CardRow[]> {
  const byCard = new Map<string, CardSubscription>();
  for await (const subscription of astrada.cardSubscriptions.listAll({ subaccountId, expand: ['card'], limit: 100 })) {
    const current = byCard.get(subscription.cardId);
    if (current === undefined || better(subscription, current)) byCard.set(subscription.cardId, subscription);
  }
  return [...byCard.values()].map((subscription) => {
    const { card } = expanded(subscription); // undefined when the card is missing or was deleted
    return {
      cardId: subscription.cardId,
      last4: card?.last4digits,
      network: card?.network,
      expiry: card ? `${String(card.expiryMonth).padStart(2, '0')}/${card.expiryYear}` : undefined,
      state: subscription.state,
      subscriptionId: subscription.id,
      enrolledAt: subscription.createdAt,
    };
  });
}
// cookbook:end cards-with-state

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

function clientFromEnv(): Astrada {
  const environment = process.env.ASTRADA_ENVIRONMENT ?? 'sandbox';
  if (environment !== 'sandbox' && environment !== 'production') {
    throw new Error('ASTRADA_ENVIRONMENT must be sandbox or production');
  }
  return new Astrada({
    environment,
    accountId: requireEnv('ASTRADA_ACCOUNT_ID'),
    clientId: requireEnv('ASTRADA_CLIENT_ID'),
    clientSecret: requireEnv('ASTRADA_CLIENT_SECRET'),
  });
}

async function main(): Promise<void> {
  const rows = await cardsWithState(clientFromEnv(), requireEnv('ASTRADA_SUBACCOUNT_ID'));
  console.table(rows);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
