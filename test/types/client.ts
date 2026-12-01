// Type tests of the Astrada client, checked by `npm run test:snippets` against the packed package.
// Each `@ts-expect-error` must sit on a line that does not compile.
import { Astrada, networkOf, type Page, type types } from '@astrada.co/ts-astrada-sdk';
import type { NetworkBulkFeedCreateParams, Subaccount, Transaction } from '@astrada.co/ts-astrada-sdk/types';

declare const astrada: Astrada;

export async function checks(): Promise<void> {
    // C4: plain arguments, no wrapper keys.
    const sub: Subaccount = await astrada.subaccounts.get('id');
    const page: Page<types.Subaccount> = await astrada.subaccounts.list({ limit: 5 });
    await astrada.cardSubscriptions.get('id', { expand: ['card'] });
    // @ts-expect-error the old wrapper key is not a parameter
    await astrada.subaccounts.list({ listSubaccountsRequest: { limit: 5 } });

    // Required parameters are required in the types too.
    // @ts-expect-error enrollmentLinks.list needs { subaccountId }
    await astrada.enrollmentLinks.list();
    // @ts-expect-error subaccountId is required
    await astrada.enrollmentLinks.list({});
    // @ts-expect-error a webhook needs url, eventTypes and subaccountId
    await astrada.webhooks.create({ url: 'https://example.com' });

    // E16: creating a subaccount needs a body.
    // @ts-expect-error no body
    await astrada.subaccounts.create();

    // C5: a nullable field can be null.
    const amex: typeof sub.amexProduct = null;
    void amex;

    // C6: a date-only field is a string.
    const tx: Transaction = await astrada.transactions.get('id');
    const day: string | null = tx.transactionOccurrenceDate;
    void day;

    // C10 and E7: enums are open (a value newer than the SDK type-checks), and so is a card's country.
    const card = await astrada.cards.get('id');
    const network: typeof card.network = 'discover';
    const country: typeof card.country = 'DNK';
    void network; void country;
    // ...while the known values still autocomplete and narrow.
    if (card.network === 'visa') { /* narrowed */ }

    // E16: one network spelling.
    const same: boolean = networkOf(card.network) === networkOf(tx.network);
    void same;

    // C16: a oneOf with a discriminator narrows on it, no wrapper to unwrap.
    const params = {} as NetworkBulkFeedCreateParams;
    if (params.network === 'VISA') {
        const visaType: typeof params.type = 'VCF';
        void visaType;
    }

    // C1: pages and iteration.
    for await (const s of astrada.subaccounts.listAll({ limit: 100 })) {
        const id: string = s.id;
        void id;
    }
    void page;

    // C12: typed per-event webhook handlers.
    astrada.webhooks.on('transaction.created', (event) => {
        const hold: number = event.data.transactionHoldAmount;
        void hold;
    });
    astrada.webhooks.on('transactionmessage.created', (event) => {
        const id: string = event.data.id;
        void id;
    });
}
