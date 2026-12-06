// Type tests of the typed webhook events, checked by `npm run test:snippets` against the packed
// package. Each `@ts-expect-error` must sit on a line that does not compile.
import { Astrada, EventType, type AstradaWebhookEvent, type WebhookData, type WebhookDelivery, type WebhookPayload } from '@astrada.co/ts-astrada-sdk';
import type {
    BankAccountStateChangedWebhookPayload,
    BankLinkCompletedWebhookPayload,
    MerchantEnrichmentWebhookPayload,
    NetworkBulkFeedWebhookPayload,
    WebhookEventPayloads,
} from '@astrada.co/ts-astrada-sdk/types';

declare const astrada: Astrada;

/** A function written for the untyped data these events had before (SDK 3.3 and earlier). */
declare function keepJson(data: { [key: string]: unknown }): void;

export function checks(): void {
    // Every event type has its payload type.
    astrada.webhooks.on('banklink.completed', (event) => {
        const linkId: string = event.data.bankLinkId;
        const accounts: number = event.data.bankAccounts.length;
        // @ts-expect-error bankLinkId is a string
        const wrong: number = event.data.bankLinkId;
        void linkId, accounts, wrong;
    });
    astrada.webhooks.on(EventType.BANK_ACCOUNT_STATE_CHANGED, (event) => {
        const id: string = event.data.bankAccountId;
        const reason: string | null = event.data.reason;
        // @ts-expect-error reason can be null
        const notNull: string = event.data.reason;
        void id, reason, notNull;
    });
    astrada.webhooks.on('networkbulkfeed.statechanged', (event) => {
        const state: string = event.data.newState;
        const self: string = event.data._links.self.href;
        void state, self;
    });
    astrada.webhooks.on('enrichment.merchant.created', (event) => {
        const created: string = event.data.createdAt;
        void created;
    });
    astrada.webhooks.on('cardsubscription.updated', (event) => {
        const state: string = event.data.state;
        void state;
    });
    astrada.webhooks.on('cardholder.updated', (event) => {
        const card: string = event.data.cardId;
        void card;
    });
    astrada.webhooks.on('banktransaction.created', (event) => {
        const amount: number = event.data.amount;
        void amount;
    });
    astrada.webhooks.on('banktransaction.deleted', (event) => {
        const at: string = event.data.deletedAt;
        void at;
    });
    astrada.webhooks.on('transaction.match.created', (event) => {
        const score: number = event.data.score;
        void score;
    });
    astrada.webhooks.on('transaction.match.deleted', (event) => {
        const bank: string = event.data.bankTransactionId;
        void bank;
    });

    // Not a breaking change: code written for the untyped data still compiles. A key the payload
    // does not list reads as unknown, and the data still fits a JSON object.
    astrada.webhooks.on('banklink.completed', (event) => {
        const extra: unknown = event.data.someFieldAddedLater;
        keepJson(event.data);
        void extra;
    });
    const untyped = (event: WebhookDelivery<'bankaccount.state_changed', { [key: string]: unknown }>): void => keepJson(event.data);
    astrada.webhooks.on('bankaccount.state_changed', untyped);

    // The three events typed first keep their types.
    astrada.webhooks.on('transaction.created', (event) => {
        const hold: number = event.data.transactionHoldAmount;
        void hold;
    });
    astrada.webhooks.on('transactionmessage.created', (event) => {
        const type: string = event.data.messageType;
        void type;
    });

    // A type newer than this SDK still has a JSON object; '*' has the data of any type.
    astrada.webhooks.on('some.future.event', (event) => {
        const data: { [key: string]: unknown } = event.data;
        void data;
    });
    astrada.webhooks.on('*', (event) => {
        const data: object = event.data;
        void data;
    });

    // The payload map, WebhookData and WebhookPayload agree with the generated types.
    const link: WebhookPayload<BankLinkCompletedWebhookPayload> = {} as WebhookEventPayloads['banklink.completed'];
    const account: BankAccountStateChangedWebhookPayload = {} as WebhookData<'bankaccount.state_changed'>;
    const feed: NetworkBulkFeedWebhookPayload = {} as WebhookData<'networkbulkfeed.statechanged'>;
    const enrichment: MerchantEnrichmentWebhookPayload = {} as WebhookData<'enrichment.merchant.created'>;
    void link, account, feed, enrichment;

    // The value verify returns still fits the variant written for untyped events.
    const delivery: AstradaWebhookEvent = astrada.webhooks.verify('', {});
    const old: WebhookDelivery<string, unknown> = delivery;
    void old;

    // verify() does not narrow data by type: after checking the event's type, data is still the
    // union of every event's data (typed data comes through on). Pinned so a change to this is
    // deliberate.
    if (delivery.type === 'banklink.completed') {
        // @ts-expect-error data is still the union, so bankLinkId reads as unknown
        const linkId: string = delivery.data.bankLinkId;
        const whole: typeof delivery.data = {} as AstradaWebhookEvent['data'];
        void linkId, whole;
    }
    if (delivery.type === 'transaction.created') {
        // @ts-expect-error data is still the union, so id reads as unknown
        const id: string = delivery.data.id;
        const whole: typeof delivery.data = {} as AstradaWebhookEvent['data'];
        void id, whole;
    }
}
