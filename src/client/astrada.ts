/* Hand-written (not generated): the Astrada client, the SDK's one starting point since 3.0.
 *
 *   const astrada = new Astrada({ environment: 'sandbox', accountId, clientId, clientSecret });
 *   const page = await astrada.subaccounts.list({ limit: 10 });
 *   for await (const card of astrada.cards.listAll()) { ... }
 *
 * Each namespace is generated from the API definitions (src/client/resources.ts); its names are
 * the shared naming table of the three SDKs (vocabulary.json). Answers are the JSON the API sent,
 * typed by src/client/types.ts.
 */
import { Configuration, type ConfigurationParameters } from '../runtime.js';
import type * as S from './sandbox-types.js';
import type * as T from './types.js';
import { ClientCore, type RequestOptions } from './core.js';
import { messageIds } from './helpers.js';
import {
    BankAccountsResource,
    BankLinksResource,
    BankSubscriptionsResource,
    BankTransactionsResource,
    BinLookupResource,
    CardsResource,
    CardSubscriptionsResource,
    CardVerificationsResource,
    EnrollmentLinksResource,
    EnrollmentMethodsResource,
    NetworkBulkEnrollmentsResource,
    NetworkBulkFeedsResource,
    SandboxResource as GeneratedSandbox,
    SubaccountsResource,
    TransactionMatchesResource,
    TransactionMessagesResource,
    TransactionsResource as GeneratedTransactions,
} from './resources.js';
import { WebhooksResource } from './webhooks.js';

/** The options of `new Astrada({...})`: the environment and credentials, plus the client's own settings. */
export type AstradaOptions = ConfigurationParameters & {
    /**
     * Throw ResponseValidationError (or WebhookPayloadError for a delivery) when an answer is not
     * the shape the API definition gives, naming the field. Default false: the answer is returned
     * as sent, never emptied or changed. Extra fields and new enum values never throw.
     */
    strict?: boolean;
    /** The webhook secret `astrada.webhooks.handle` and `verify` use when none is passed. */
    webhookSecret?: string;
};

/** A bulk feed's delivery rail, as in the network bulk feed's `type`. */
export type BulkFeedFileType = 'GL' | 'SMARTDATA' | 'VBDS' | 'VCF';

/** The file simulation for one feed type: `type` picks the simulation, the rest is its body. */
export type SimulateBulkFeedFileParams =
    | ({ type: 'GL' } & S.SimulateBulkFeedFileGlRequest)
    | ({ type: 'SMARTDATA' } & S.SimulateBulkFeedFileSmartdataRequest)
    | ({ type: 'VBDS' } & S.SimulateBulkFeedFileVbdsRequest)
    | ({ type: 'VCF' } & S.SimulateBulkFeedFileVcfRequest);

/**
 * `astrada.sandbox`: the simulations and the deletes that clear test data. Every call throws
 * SandboxOnlyError before any request (the login included) unless the client points at the
 * sandbox. The deletes are never retried and wait up to SANDBOX_DELETE_TIMEOUT_MS.
 */
export class SandboxResource extends GeneratedSandbox {
    /**
     * Delivers a simulated file (or, for VBDS, a starter-data fetch) for an existing bulk feed, by
     * the feed's type: GL (American Express), SMARTDATA (Mastercard), VBDS or VCF (Visa).
     */
    readonly simulateBulkFeedFile = (params: SimulateBulkFeedFileParams, options?: RequestOptions): Promise<unknown> => {
        const { type, ...body } = params;
        switch (type) {
            case 'GL': return this.simulateBulkFeedFileGl(body as S.SimulateBulkFeedFileGlRequest, options);
            case 'SMARTDATA': return this.simulateBulkFeedFileSmartdata(body as S.SimulateBulkFeedFileSmartdataRequest, options);
            case 'VBDS': return this.simulateBulkFeedFileVbds(body as S.SimulateBulkFeedFileVbdsRequest, options);
            case 'VCF': return this.simulateBulkFeedFileVcf(body as S.SimulateBulkFeedFileVcfRequest, options);
            default:
                throw new RangeError(`Unknown bulk feed type "${String(type)}": use GL, SMARTDATA, VBDS or VCF`);
        }
    };
}

/** The time a message was recorded, for sorting; a time that cannot be read sorts last. */
function recordedAt(message: T.TransactionMessage): number {
    const time = typeof message?.createdDateTime === 'string' ? Date.parse(message.createdDateTime) : NaN;
    return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

/** `astrada.transactions`: the transaction calls, plus `messages` to read a transaction's messages. */
export class TransactionsResource extends GeneratedTransactions {
    private readonly messageReads = new TransactionMessagesResource(this.client);

    /**
     * Reads the messages a transaction's `_links.messages` lists (see `messageIds`), one call to
     * `transactionMessages.get` per message, one at a time so a long list stays clear of rate limits.
     * Returns them in the order Astrada recorded them (`createdDateTime`, oldest first); a message
     * whose time cannot be read goes last, and messages with the same time keep their link order. An
     * error from a read is thrown as it is, and the remaining messages are not read. A link with no
     * readable id is skipped and makes no call, so the result can hold fewer messages than
     * `_links.messages` has links.
     *
     * `options` goes to each read, so `timeoutMs` and retries apply per message, not to the whole
     * call: N links can take up to N times the timeout. To stop the whole call, pass a `signal`.
     *
     * Needs the `transaction-messages:read` scope.
     *
     * ```ts
     * const transaction = await astrada.transactions.get(id);
     * for (const message of await astrada.transactions.messages(transaction)) {
     *   console.log(message.messageType, message.transactionAmount);
     * }
     * ```
     */
    // An arrow property on purpose: `const { messages } = astrada.transactions` keeps working.
    readonly messages = async (
        transaction: Pick<T.Transaction, '_links'>,
        options?: RequestOptions,
    ): Promise<T.TransactionMessage[]> => {
        const messages: T.TransactionMessage[] = [];
        for (const id of messageIds(transaction)) {
            messages.push(await this.messageReads.get(id, options));
        }
        // Array.prototype.sort is stable, so equal times keep their link order.
        return messages
            .map((message) => ({ message, at: recordedAt(message) }))
            .sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? -1 : 1))
            .map(({ message }) => message);
    };
}

/** The Astrada API client. One per set of credentials; it caches the login token. */
export class Astrada {
    /** The configuration behind this client (environment, credentials, timeouts, retries). */
    readonly configuration: Configuration;

    readonly subaccounts: SubaccountsResource;
    readonly cards: CardsResource;
    readonly cardSubscriptions: CardSubscriptionsResource;
    readonly cardVerifications: CardVerificationsResource;
    readonly enrollmentMethods: EnrollmentMethodsResource;
    readonly enrollmentLinks: EnrollmentLinksResource;
    readonly networkBulkFeeds: NetworkBulkFeedsResource;
    readonly networkBulkEnrollments: NetworkBulkEnrollmentsResource;
    readonly transactions: TransactionsResource;
    readonly transactionMessages: TransactionMessagesResource;
    readonly webhooks: WebhooksResource;
    readonly binLookup: BinLookupResource;
    readonly bankLinks: BankLinksResource;
    readonly bankAccounts: BankAccountsResource;
    readonly bankSubscriptions: BankSubscriptionsResource;
    readonly bankTransactions: BankTransactionsResource;
    readonly transactionMatches: TransactionMatchesResource;
    readonly sandbox: SandboxResource;

    /**
     * @throws RangeError for a configuration mistake: no environment (or basePath), an unknown
     *   environment, missing credentials, or a negative timeout
     */
    constructor(options: AstradaOptions) {
        const { strict, webhookSecret, ...configuration } = options;
        this.configuration = new Configuration(configuration as ConfigurationParameters);
        const core = new ClientCore(this.configuration, { strict: strict === true });
        this.subaccounts = new SubaccountsResource(core);
        this.cards = new CardsResource(core);
        this.cardSubscriptions = new CardSubscriptionsResource(core);
        this.cardVerifications = new CardVerificationsResource(core);
        this.enrollmentMethods = new EnrollmentMethodsResource(core);
        this.enrollmentLinks = new EnrollmentLinksResource(core);
        this.networkBulkFeeds = new NetworkBulkFeedsResource(core);
        this.networkBulkEnrollments = new NetworkBulkEnrollmentsResource(core);
        // TransactionsResource is the subclass above (it adds `messages`), not the generated
        // class, which is imported as GeneratedTransactions.
        this.transactions = new TransactionsResource(core);
        this.transactionMessages = new TransactionMessagesResource(core);
        this.webhooks = new WebhooksResource(core, { secret: webhookSecret, strict: strict === true });
        this.binLookup = new BinLookupResource(core);
        this.bankLinks = new BankLinksResource(core);
        this.bankAccounts = new BankAccountsResource(core);
        this.bankSubscriptions = new BankSubscriptionsResource(core);
        this.bankTransactions = new BankTransactionsResource(core);
        this.transactionMatches = new TransactionMatchesResource(core);
        this.sandbox = new SandboxResource(core);
    }

    /**
     * A short-lived token for the Unified Enrollment SDK in the browser, minted with your SDK
     * client's credentials. See Configuration.mintSdkAccessToken.
     */
    mintSdkAccessToken(sdkClient: { clientId: string; clientSecret: string; allowedScopes?: readonly string[] }): Promise<string> {
        return this.configuration.mintSdkAccessToken(sdkClient);
    }
}
