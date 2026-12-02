// Type tests of the named enums (src/client/enums.ts), checked by `npm run test:snippets` against the
// packed package. Each `@ts-expect-error` must sit on a line that does not compile.
import {
    Astrada,
    CardSubscriptionDeactivationReason,
    CardSubscriptionState,
    EventType,
    MessageType,
    Network,
    NetworkCode,
    SimulationTransactionType,
    TransactionMessageMessageTypeEnum,
    WebhookCreateParamsEventTypesEnum,
    WebhookEventType,
    networkOf,
    type types,
} from '@astrada.co/ts-astrada-sdk';

declare const astrada: Astrada;
declare const message: types.TransactionMessage;

export async function checks(): Promise<void> {
    // A constant goes wherever the API takes a string: filters, bodies, the sandbox.
    await astrada.cardSubscriptions.list({ subaccountId: 's', state: CardSubscriptionState.ACTIVE });
    await astrada.webhooks.create({ url: 'https://example.com', eventTypes: [EventType.TRANSACTION_CREATED], subaccountId: 's' });
    await astrada.networkBulkFeeds.create({ network: NetworkCode.VISA, type: 'VCF', networkReference: 'r', subaccountId: 's' });
    await astrada.sandbox.simulateTransaction({ cardId: 'c', type: SimulationTransactionType.AUTHORIZATION, amount: 100 });

    // A field compares with a constant, and a handler registered with one gets the typed data.
    const isAuth: boolean = message.messageType === MessageType.AUTH_REQU;
    astrada.webhooks.on(EventType.TRANSACTION_CREATED, (event) => {
        const status: string | undefined = event.data.status;
        void status;
    });

    // The older names and the new ones are assignable both ways (same values).
    const fromOld: MessageType = TransactionMessageMessageTypeEnum.AuthRequ;
    const fromNew: TransactionMessageMessageTypeEnum = MessageType.AUTH_REQU;
    const event: WebhookEventType = EventType.BANK_LINK_COMPLETED;
    const eventBack: EventType = WebhookEventType.BanklinkCompleted;
    const eventField: WebhookCreateParamsEventTypesEnum = EventType.TRANSACTION_MATCH_DELETED;
    const reason: CardSubscriptionDeactivationReason = CardSubscriptionDeactivationReason.CARD_LOST;
    const legacyReason: CardSubscriptionDeactivationReason = CardSubscriptionDeactivationReason.CardLost;
    const network: Network = networkOf('VISA');
    const visa: Network = Network.VISA;
    const deprecatedMember: MessageType = MessageType.CBCK_ADVC;

    // Open: a value newer than this SDK is still a value of the type.
    const newer: MessageType = 'NEW_MESSAGE_TYPE';

    // @ts-expect-error not a member
    void MessageType.NOT_A_MEMBER;

    void [isAuth, fromOld, fromNew, event, eventBack, eventField, reason, legacyReason, network, visa, deprecatedMember, newer];
}
