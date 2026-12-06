
# TransactionMatchCreatedWebhookPayload

Body of `transaction.match.created`, sent when a bank transaction is matched to a card transaction.

## Properties

### `matchId`

`string`, required

The match id, the `id` of `GET /transaction-matches/{subaccountId}/{matchId}`.

### `confidence`

`string`, required

One of: `HIGH`, `MEDIUM`, `LOW`. A value the SDK does not know yet is passed through as a plain string. The `TransactionMatchConfidence` constants hold these values.

### `score`

`number`, required

### `cardTransaction`

[TransactionMatchCreatedWebhookPayloadCardTransaction](TransactionMatchCreatedWebhookPayloadCardTransaction.md), required

### `reasons`

[Array<TransactionMatchReason>](TransactionMatchReason.md), required

### `matches`

[Array<TransactionMatchCreatedWebhookPayloadMatch>](TransactionMatchCreatedWebhookPayloadMatch.md), required

The matched bank transaction. One entry today.

[Back to top](#) · [Back to README](../README.md)


