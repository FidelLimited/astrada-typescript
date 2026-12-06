/* Written by scripts/sandbox-routes.mjs from the sandbox-only API definition; do not edit. */

/** The sandbox-only operations: method and path template, matched in lower case against the decoded, lower-case path. */
export const SANDBOX_ROUTES: ReadonlyArray<{ method: string; path: string }> = [
    { method: 'DELETE', path: "/card-subscriptions/{subscriptionId}" },
    { method: 'DELETE', path: "/network-bulk-feeds/{networkBulkFeedId}" },
    { method: 'POST', path: "/simulate/ingestion/amex-gl" },
    { method: 'POST', path: "/simulate/ingestion/smartdata" },
    { method: 'POST', path: "/simulate/ingestion/vbds" },
    { method: 'POST', path: "/simulate/ingestion/vcf" },
    { method: 'POST', path: "/simulate/transaction/scenario" },
    { method: 'POST', path: "/simulate/transactions/{transactionId}" },
    { method: 'POST', path: "/simulate/transactions" },
    { method: 'DELETE', path: "/subaccounts/{subaccountId}" },
];
