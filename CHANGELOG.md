# Changelog

## 3.6.1 (2026-12-16)

- fix(auth): samples list card-subscriptions:create only

## 3.6.0 (2026-12-16)

- feat(links): `returnUrl` on an enrollment link gives the hosted page's last screen a button back to your app
- feat(links): `startingPoint` on an enrollment link: `bank-setup` connects a company's bank, `card-and-bank` connects a card and then its bank
- docs(auth): an SDK client enrolls cards with `card-subscriptions:create`, which can't deactivate a card or change a bank account
- docs(banking): `PATCH /bank-accounts/{bankAccountId}` needs `card-subscriptions:write` as well as `banking:write`

## 3.5.5 (2026-12-16)

- Maintenance release.

## 3.5.4 (2026-12-11)

- fix(retry): add up to 25% jitter on top of Retry-After

## 3.5.3 (2026-12-11)

- Maintenance release.

## 3.5.2 (2026-12-11)

- Maintenance release.

## 3.5.1 (2026-12-11)

- Maintenance release.

## 3.5.0 (2026-12-08)

- fix: send expand as one comma-separated value
- feat: read message links and expanded resources without parsing

## 3.4.1 (2026-12-08)

- Maintenance release.

## 3.4.0 (2026-12-06)

- feat: type every webhook event's payload

## 3.3.2 (2026-12-06)

- fix: update SDK from api-spec 2f61cd127e8d

## 3.3.1 (2026-12-06)

- fix: read data without regular expressions

## 3.3.0 (2026-12-06)

- feat: update SDK from api-spec 6edfb7759bde

## 3.2.3 (2026-12-06)

- Maintenance release.

## 3.2.2 (2026-12-05)

- Maintenance release.

## 3.2.1 (2026-12-05)

- Maintenance release.

## 3.2.0 (2026-12-04)

- feat: retry 7 creates under one Idempotency-Key; new 400/409 body types

## 3.1.0 (2026-12-02)

- feat: enums for every API value set, idempotency keys (3.1.0)

## 3.0.4 (2026-12-01)

- fix: strict link and date checks; release notes since last public
- fix: read real webhook and message shapes; README structure

## 3.0.2 (2026-12-01)

First public 3.x release (earlier 3.x versions were not published).

- fix: release intro, webhook sibling types, raw-byte signatures

### Breaking changes

What to change is in [Upgrading from 2.x](https://github.com/FidelLimited/astrada-typescript/blob/v3.0.2/README.md#upgrading-from-2x). In short:

- Start from the client
- null stays null
- The types say a field can be null
- Date-only fields are strings
- Enums are open
- Other changed types
- Error names follow the naming table the three Astrada SDKs share
- Error messages end with the request's ids
- Webhooks
- `constructWebhookEvent` refuses a body that does not fit its type header
- Hyphenated keys
- Required parameters are checked before sending
- Requests say who sent them

## 2.0.2 (2026-11-30)

- fix(docs): llms link checks, split llms-full into parts
- fix: read real API responses; methods work when passed on their own

## 2.0.1 (2026-11-25)

- fix(docs): serve llms.txt and markdown pages with the reference site

## 2.0.0 (2026-11-25)

- feat!: TypeScript SDK 2.0.0, environments, typed errors, public release
- feat!: build the TypeScript SDK from the spec, add banking and webhooks
