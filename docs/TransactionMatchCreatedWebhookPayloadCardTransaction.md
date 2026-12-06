
# TransactionMatchCreatedWebhookPayloadCardTransaction

## Properties

### `id`

`string`, required

The card transaction id.

### `cardId`

`string`, required, can be `null`

### `date`

`string`, required

The card transaction date (YYYY-MM-DD), or an empty string when unknown.

### `amount`

`number`, required

The amount, `0` when unknown.

### `currency`

`string`, required

ISO 4217 alpha-3 currency code, or an empty string when unknown.

### `descriptor`

`string`, required

The merchant name on the card transaction, or an empty string when unknown.

### `source`

`string`, required

One of: `Card`. A value the SDK does not know yet is passed through as a plain string.

[Back to top](#) · [Back to README](../README.md)


