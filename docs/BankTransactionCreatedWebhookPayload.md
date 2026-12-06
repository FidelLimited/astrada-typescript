
# BankTransactionCreatedWebhookPayload

Body of `banktransaction.created`, sent when a posted bank transaction is synced from a linked account.

## Properties

### `id`

`string`, required

The bank transaction id, the join key across the bank-data events and `GET /bank-transactions/{subaccountId}/{id}`.

### `bankAccountId`

`string`, optional

The bank account the transaction belongs to.

### `bankAccountName`

`string`, required, can be `null`

The bank account's name, or `null`.

### `date`

`string`, required

The booking date (YYYY-MM-DD).

### `amount`

`number`, required

The amount, always positive. The direction is in `transactionType`.

### `currency`

`string`, required

ISO 4217 alpha-3 currency code.

### `description`

`string`, required, can be `null`

The bank's description of the transaction.

### `merchantName`

`string`, required, can be `null`

### `category`

`string`, required, can be `null`

The primary category, or `null`.

### `pending`

`boolean`, required

Always `false`; pending bank transactions are not sent.

### `transactionType`

`string`, required

One of: `debit`, `credit`. A value the SDK does not know yet is passed through as a plain string. The `BankTransactionType` constants hold these values.

[Back to top](#) · [Back to README](../README.md)


