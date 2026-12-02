
# TransactionMatchReason

One scoring factor of a match and what it added to the score. `cardValue` and `bankValue` are the values compared, from the card transaction and from the bank transaction.

## Properties

### `type`

`string`, optional

The matching factor type.

One of: `Amount`, `Date`, `Merchant`, `ReferenceId`, `PreAuth`. A value the SDK does not know yet is passed through as a plain string. The `TransactionMatchReasonType` constants hold these values.

### `score`

`number`, optional

The individual score for this factor.

### `cardValue`

[TransactionMatchReasonValue](TransactionMatchReasonValue.md), optional

### `bankValue`

[TransactionMatchReasonValue](TransactionMatchReasonValue.md), optional

### `diff`

`number`, optional

The numeric difference between the card and bank values.

### `message`

`string`, optional

Human-readable explanation of the score for this factor.

[Back to top](#) · [Back to README](../../README.md)


