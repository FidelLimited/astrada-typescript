
# BankTransactionDeletedWebhookPayload

Body of `banktransaction.deleted`, sent when a bank transaction announced by `banktransaction.created` is removed.

## Properties

### `id`

`string`, required

The bank transaction id, as in `banktransaction.created`.

### `bankAccountId`

`string`, optional

The bank account the transaction belonged to.

### `deletedAt`

`Date`, required

When the deletion was sent.

### `reason`

`string`, required

One of: `provider_removed`, `duplicate_retired`. A value the SDK does not know yet is passed through as a plain string. The `BankTransactionDeletedReason` constants hold these values.

[Back to top](#) · [Back to README](../README.md)


