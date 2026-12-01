# Changelog

## 3.0.3 (2026-12-01)

- `transactionmessage.created` webhooks are read again. They arrive without `_links`, and 3.0.2 refused every one.
- Strict mode reads real transaction messages without `_links`, and accepts a `_links.self` sent as a plain string.
- Webhook type checks follow what Astrada sends: bank transaction events no longer need `bankAccountId`, and a created match is recognised by `matches`.
- Strict mode refuses an empty required date or date-time, and names the field.
- README: "Upgrading from 2.x" moved to the end, and long sections split into lists and tables.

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
