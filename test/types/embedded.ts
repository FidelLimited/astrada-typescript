// Type tests of messageIds, transactions.messages, expanded and webhookMessages, checked by
// `npm run test:snippets` against the packed package. Each `@ts-expect-error` must sit on a line
// that does not compile.
import { Astrada, expanded, messageIds, webhookMessages, type AstradaWebhookEvent } from '@astrada.co/ts-astrada-sdk';
import type { Card, CardSubscription, Cardholder, Transaction, TransactionMessage, TransactionWebhookMessage } from '@astrada.co/ts-astrada-sdk/types';
import type { CardListEmbedded, TransactionListEmbedded } from '@astrada.co/ts-astrada-sdk/types';
import type { SubaccountListEmbedded } from '@astrada.co/ts-astrada-sdk';

declare const astrada: Astrada;

export async function checks(): Promise<void> {
    const transaction: Transaction = await astrada.transactions.get('id', { expand: ['card', 'cardSubscription', 'cardholder'] });

    // Item 1: message ids and the messages themselves.
    const ids: string[] = messageIds(transaction);
    const messages: TransactionMessage[] = await astrada.transactions.messages(transaction, { timeoutMs: 5000 });
    // @ts-expect-error messages takes a transaction, not an id
    await astrada.transactions.messages('id');
    void ids, messages;

    // Item 2: expanded resources are optional and typed by the resource.
    const card: Card | undefined = expanded(transaction).card;
    const subscription: CardSubscription | undefined = expanded(transaction).cardSubscription;
    const holder: Cardholder | undefined = expanded(transaction).cardholder;
    // @ts-expect-error a key can be absent, even when it was asked for
    const always: Card = expanded(transaction).card;
    const sub = await astrada.cardSubscriptions.get('id', { expand: ['card'] });
    const subCard: Card | undefined = expanded(sub).card;
    // @ts-expect-error a card subscription embeds no card subscription
    void expanded(sub).cardSubscription;
    const plainCard = await astrada.cards.get('id', { expand: ['cardholder'] });
    const cardHolder: Cardholder | undefined = expanded(plainCard).cardholder;
    // @ts-expect-error a card embeds only its cardholder
    void expanded(plainCard).card;
    void card, subscription, holder, always, subCard, cardHolder;

    // Item 3: messages on transaction webhooks, from a handler or from verify.
    astrada.webhooks.on('transaction.updated', (event) => {
        const list: TransactionWebhookMessage[] = webhookMessages(event);
        const first: string | undefined = list[0]?.id;
        void first;
    });
    const event: AstradaWebhookEvent = astrada.webhooks.verify('{}', {});
    const fromVerify: TransactionWebhookMessage[] = webhookMessages(event);
    const stored: TransactionWebhookMessage[] = webhookMessages({ type: 'transaction.created', data: {} });
    void fromVerify, stored;
}

// Item 4: the list wrappers left the README's model list but are still importable.
export const wrappers: [CardListEmbedded['cards'], TransactionListEmbedded['transactions'], SubaccountListEmbedded['subaccounts']] = [[], [], []];
