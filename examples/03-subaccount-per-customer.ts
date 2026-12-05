/*
 * Recipe 3: give each of your customers their own subaccount.
 *
 * Cards, transactions and webhooks belong to a subaccount, so one subaccount per end customer
 * keeps each customer's data apart. This finds the customer's subaccount, or makes it on first
 * use, and can be called again and again with the same customer: it never makes a second one.
 *
 * How it stays at one subaccount per customer:
 * - Your database maps your customer reference to the subaccount id. That is checked first.
 * - The subaccount's name is your customer reference. If a run made the subaccount but stopped
 *   before saving the mapping, the next run finds it by name instead of making another. The
 *   subaccount list has no name filter, so that search reads every subaccount: it runs only
 *   when the mapping is missing.
 * - The mapping is saved last, after `prepare` (register the webhook there: recipe 2), so a
 *   subaccount in your database always has its webhook.
 * - Two calls for the same new customer at the same moment could each make one. Hold a lock on
 *   the customer in your database around this call (a row lock, or a unique pending row).
 *
 * Astrada checks access per account, not per subaccount: your API client can read every
 * subaccount. Before you act for a signed-in user, check in your own database that the
 * subaccount is theirs (recipe 4 does).
 *
 * Scopes: subaccounts:read, subaccounts:write (and webhooks:read, webhooks:write for recipe 2).
 * Environment: sandbox or production.
 *
 * Run it:  npx tsx examples/03-subaccount-per-customer.ts
 * Needs:   ASTRADA_ACCOUNT_ID, ASTRADA_CLIENT_ID, ASTRADA_CLIENT_SECRET, ASTRADA_ENVIRONMENT
 *          (sandbox or production, default sandbox), CUSTOMER_REFERENCE (your own id for the
 *          customer, such as northwind-travel).
 */
import { pathToFileURL } from 'node:url';
import { Astrada } from '@astrada.co/ts-astrada-sdk';
import type { Subaccount } from '@astrada.co/ts-astrada-sdk/types';

// cookbook:start directory
/** Your table of customer reference to subaccount id. */
export interface CustomerDirectory {
  subaccountFor(customerReference: string): Promise<string | undefined>;
  saveSubaccount(customerReference: string, subaccountId: string): Promise<void>;
}

// cookbook:end directory
// cookbook:start subaccount-for-customer
/** Returns the customer's subaccount id, making the subaccount the first time. */
export async function subaccountForCustomer(
  astrada: Astrada,
  directory: CustomerDirectory,
  customerReference: string,
  prepare: (subaccountId: string) => Promise<void> = async () => {},
): Promise<string> {
  const saved = await directory.subaccountFor(customerReference);
  if (saved !== undefined) return saved;

  // Not in your database: an earlier run may have made it and stopped before saving.
  let subaccount: Subaccount | undefined;
  for await (const candidate of astrada.subaccounts.listAll({ limit: 50 })) {
    if (candidate.name === customerReference) {
      subaccount = candidate;
      break; // stops reading pages
    }
  }

  if (subaccount === undefined) {
    // The SDK retries this create under one Idempotency-Key, so a lost answer does not make two.
    subaccount = await astrada.subaccounts.create({
      name: customerReference,
      // "*" takes every country your account is set up for on that network. List only the
      // networks your account has: add `AMEX: { countries: '*' }` if Amex is set up for it.
      configurations: {
        VISA: { countries: '*' },
        MASTERCARD: { countries: '*' },
      },
    });
  }

  await prepare(subaccount.id);
  await directory.saveSubaccount(customerReference, subaccount.id);
  return subaccount.id;
}
// cookbook:end subaccount-for-customer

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
  const astrada = clientFromEnv();
  // In memory for the demo: a second run finds the subaccount by name. Use your database.
  const mapping = new Map<string, string>();
  const directory: CustomerDirectory = {
    subaccountFor: async (reference) => mapping.get(reference),
    saveSubaccount: async (reference, id) => {
      mapping.set(reference, id);
    },
  };
  const subaccountId = await subaccountForCustomer(astrada, directory, requireEnv('CUSTOMER_REFERENCE'), async (id) => {
    console.log('register the webhook for', id, 'here (recipe 2: ensureWebhook)');
  });
  console.log('subaccount', subaccountId);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
