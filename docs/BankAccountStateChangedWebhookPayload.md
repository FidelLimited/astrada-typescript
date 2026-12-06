
# BankAccountStateChangedWebhookPayload

Body of `bankaccount.state_changed`, sent when a bank account's connection state changes.

## Properties

### `bankAccountId`

`string`, required

The bank account whose state changed.

### `state`

`string`, required

The new state.

One of: `active`, `auth_required`, `disconnected`. A value the SDK does not know yet is passed through as a plain string. The `BankAccountState` constants hold these values.

### `previousState`

`string`, required

The state before the change, as stored on the bank account.

### `reason`

`string`, required, can be `null`

Why the state changed, such as `consent_expiring`. New values may be added. `null` when no reason applies.

### `expiresAt`

`Date`, required, can be `null`

When the bank consent expires, when known; `null` otherwise.

[Back to top](#) · [Back to README](../README.md)


