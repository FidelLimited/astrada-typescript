
# TransactionMatchDeletedWebhookPayload

Body of `transaction.match.deleted`, sent when a match announced by `transaction.match.created` is removed.

## Properties

### `matchId`

`string`, required

### `bankTransactionId`

`string`, required

### `cardTransactionId`

`string`, required

### `reason`

`string`, required

One of: `bank_transaction_retired`, `rematch_superseded`. A value the SDK does not know yet is passed through as a plain string. The `TransactionMatchDeletedReason` constants hold these values.

[Back to top](#) · [Back to README](../README.md)


