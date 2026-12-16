/*
 * Recipe 4: give the browser enrollment SDK a token for one signed-in user's subaccount.
 *
 * The Unified Enrollment SDK v2 in your page asks your backend for a token (its getAccessToken
 * option). This is that backend route. It:
 * - answers only a signed-in user, and only for a subaccount that user owns in your database;
 * - mints a new token each time with your SDK client: the separate client id and secret Astrada
 *   gives you for the browser. Never hand the browser a token of your backend API client: that
 *   token carries every scope your backend holds, writes included;
 * - refuses to return a token that carries a scope outside ALLOWED_SCOPES;
 * - answers the token as plain text, with Cache-Control: no-store.
 *
 * Know what the token can do: it is not tied to one subaccount. For its few minutes it works on
 * every subaccount of your account, within the SDK client's scopes. The check that the user owns
 * the subaccount happens here, on your server, and a user who copies the token can call the API
 * with it until it expires. When one subaccount must be the limit, send an enrollment link
 * instead (astrada.enrollmentLinks.create), which opens one subaccount only.
 *
 * Your page (not run here):
 *
 *   UnifiedEnrollmentSdk.open({
 *     subaccountId,                 // the same id the page sends below
 *     companyName: 'Northwind Travel',
 *     getAccessToken: async () => {
 *       const response = await fetch('/your-backend/astrada-sdk-token?subaccountId=' + encodeURIComponent(subaccountId));
 *       if (!response.ok) throw new Error('the token route answered ' + response.status);
 *       return response.text();
 *     },
 *     persona: 'cardholder',
 *   });
 *
 * Scopes: the SDK client needs the browser's scopes only (ALLOWED_SCOPES below). The backend
 * client needs none for this route.
 * Environment: sandbox or production. Self sign-up sandbox accounts have one client for both
 * uses, so there leave ALLOWED_SCOPES out (see allowedScopesFor below); never in production.
 *
 * Run it:  npx tsx examples/04-browser-token-for-enrollment.ts
 * Needs:   ASTRADA_ACCOUNT_ID, ASTRADA_CLIENT_ID, ASTRADA_CLIENT_SECRET (your backend client),
 *          ASTRADA_SDK_CLIENT_ID, ASTRADA_SDK_CLIENT_SECRET (your SDK client),
 *          ASTRADA_ENVIRONMENT (sandbox or production, default sandbox), PORT (default 3000),
 *          and ASTRADA_SELF_SIGNUP_SANDBOX=true only on a self sign-up sandbox account.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import { Astrada, UnexpectedScopesError } from '@astrada.co/ts-astrada-sdk';

// cookbook:start inputs
/**
 * The scopes the browser calls need: card enrollment and bank sign-in. Drop the two banking scopes
 * if you do not offer bank sign-in, and ask Astrada to remove any scope your SDK client holds
 * beyond this list. Never banking:admin or webhooks:write.
 */
export const ALLOWED_SCOPES = [
  'subaccounts:read',
  'card-subscriptions:read',
  'card-subscriptions:create',
  'card-subscriptions:write', // only until Astrada has switched your SDK client to :create
  'card-verifications:read',
  'card-verifications:write',
  'enrollment-methods:write',
  'network-bulk-enrollments:write', // bulk enrollment requests on admin pages
  'banking:read',
  'banking:write',
] as const;

/** Your login and your table of who owns which subaccount. */
export interface Sessions {
  /** The signed-in user of this request, or undefined. */
  userOf(req: IncomingMessage): Promise<string | undefined>;
  /** True when your database says this user may use this subaccount. */
  owns(userId: string, subaccountId: string): Promise<boolean>;
}

/** The SDK client's credentials, and the scopes its token may carry (undefined: not checked). */
export interface SdkClient {
  clientId: string;
  clientSecret: string;
  allowedScopes: readonly string[] | undefined;
}

// cookbook:end inputs
// cookbook:start token-route
/** The token route, `GET /your-backend/astrada-sdk-token?subaccountId=...`. */
export function sdkTokenRoute(astrada: Astrada, sdkClient: SdkClient, sessions: Sessions) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method !== 'GET' || url.pathname !== '/your-backend/astrada-sdk-token') {
      res.writeHead(404).end();
      return;
    }
    try {
      const userId = await sessions.userOf(req);
      if (userId === undefined) {
        res.writeHead(401).end();
        return;
      }
      const subaccountId = url.searchParams.get('subaccountId');
      if (!subaccountId || !(await sessions.owns(userId, subaccountId))) {
        res.writeHead(403).end();
        return;
      }
      // A new token on every call: the browser SDK asks again after a 401, and a cached token
      // would be the one Astrada just refused.
      const token = await astrada.mintSdkAccessToken(sdkClient);
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end(token);
    } catch (error) {
      if (error instanceof UnexpectedScopesError) {
        // The SDK client holds a scope the browser must not get. Nothing was handed out.
        console.error('SDK client has extra scopes; ask Astrada to remove them:', error.message);
      } else {
        console.error('could not mint the SDK token', error);
      }
      // Once an answer has started (the token was being written when the browser went away), a
      // second one would throw: close the connection instead.
      if (res.headersSent) res.destroy();
      else res.writeHead(502).end();
    }
  };
}
// cookbook:end token-route

// cookbook:start scopes-for-environment
/** The scopes to check: all of ALLOWED_SCOPES, except on a self sign-up sandbox account. */
export function allowedScopesFor(environment: 'sandbox' | 'production', selfSignUpSandbox: boolean): readonly string[] | undefined {
  if (environment === 'sandbox' && selfSignUpSandbox) return undefined;
  return ALLOWED_SCOPES;
}
// cookbook:end scopes-for-environment

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

function main(): void {
  const environment = process.env.ASTRADA_ENVIRONMENT ?? 'sandbox';
  if (environment !== 'sandbox' && environment !== 'production') {
    throw new Error('ASTRADA_ENVIRONMENT must be sandbox or production');
  }
  const astrada = new Astrada({
    environment,
    accountId: requireEnv('ASTRADA_ACCOUNT_ID'),
    clientId: requireEnv('ASTRADA_CLIENT_ID'),
    clientSecret: requireEnv('ASTRADA_CLIENT_SECRET'),
  });
  const sdkClient: SdkClient = {
    clientId: requireEnv('ASTRADA_SDK_CLIENT_ID'),
    clientSecret: requireEnv('ASTRADA_SDK_CLIENT_SECRET'),
    allowedScopes: allowedScopesFor(environment, process.env.ASTRADA_SELF_SIGNUP_SANDBOX === 'true'),
  };
  // Replace with your own login and ownership table. Until you do, this refuses everyone, so the
  // route never hands a token to an anonymous caller.
  const sessions: Sessions = {
    userOf: async () => undefined,
    owns: async () => false,
  };
  const port = Number(process.env.PORT ?? 3000);
  createServer(sdkTokenRoute(astrada, sdkClient, sessions)).listen(port, () => {
    console.log(`Token route on http://localhost:${port}/your-backend/astrada-sdk-token`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
