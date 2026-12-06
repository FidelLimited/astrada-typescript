
# BankLinkCompletedWebhookPayloadBankAccount

## Properties

### `id`

`string`, required

The bank account id.

### `name`

`string`, required

The account name from the bank.

### `mask`

`string`, required, can be `null`

The last digits of the account number; for a `credit` account, the card's last 4.

### `type`

`string`, required, can be `null`

The normalized account type, such as `credit`.

### `cardIds`

`Array<string>`, required

Every card linked to the account at completion. Empty when there is none.

### `cards`

[Array<BankLinkCompletedWebhookPayloadBankAccountCard>](BankLinkCompletedWebhookPayloadBankAccountCard.md), optional

The `bank-feed` cards created from the account at completion. Absent when none was created.

[Back to top](#) · [Back to README](../README.md)


