
# TransactionMatchCreatedWebhookPayloadMatch

## Properties

### `id`

`string`, required

The bank transaction id, as in `banktransaction.created`.

### `bankAccountId`

`string`, required, can be `null`

### `bankAccountName`

`string`, required, can be `null`

### `date`

`string`, required

### `amount`

`number`, required

### `currency`

`string`, required

### `source`

`string`, required

The bank data provider the transaction came from.

One of: `Plaid`, `Upload`, `MastercardUs`, `MastercardEu`. A value the SDK does not know yet is passed through as a plain string. The `TransactionMatchSource` constants hold these values.

### `description`

`string`, required

The bank's description, or an empty string.

[Back to top](#) · [Back to README](../README.md)


