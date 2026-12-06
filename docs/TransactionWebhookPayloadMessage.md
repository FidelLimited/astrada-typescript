
# TransactionWebhookPayloadMessage

One message of the transaction, as `transaction.created` and `transaction.updated` carry it in
`_embedded.messages`: a subset of the Transaction Message resource plus `superseded`.


## Properties

### `_links`

[SelfLinks](SelfLinks.md), required

### `_embedded`

[TransactionWebhookPayloadMessageEmbedded](TransactionWebhookPayloadMessageEmbedded.md), optional

### `approvalCode`

`string`, required, can be `null`

Unique code that authorizes a transaction message, sent by the card issuer/issuer-processor when approving a transaction. `UNKNOWN` when the network sent no usable code. Always absent on bank-only messages; no card authorization occurred (its absence, together with the `bank_`-prefixed transactionReference, is the marker of a bank-only message).

### `bankData`

[TransactionMessageBankData](TransactionMessageBankData.md), required, can be `null`

### `cardholderBillingAmount`

`number`, required

The amount in the currency of the country of issuance. The transactionAmount and cardholderBillingAmount values may differ in case of international transactions. A decimal amount in the currency's main unit (for example `45.00` USD), not cents.

### `cardholderBillingCurrency`

`string`, required

The currency of the country of issuance following ISO 4217 alpha-3 format.

### `dateTime`

`string`, required

The timestamp of the transaction message (e.g. authorization, movement of funds, etc) following ISO 8601 format. The timezone depends on the card network:
- **Visa/Amex**: UTC (suffixed with `Z`)
- **Mastercard**: Local time zone of the merchant/acquirer (no `Z` suffix, timezone offset not included)

The presence or absence of the `Z` suffix indicates whether the value is UTC or local time.

Some messages carry an end-of-day value rather than the moment they happened:
- **Mastercard clearings** (`FINL_ADVC`): the settlement date at `23:59:59` (no `Z`).
- **Visa clearings** (`FINL_ADVC`): the settlement date at `23:59:59Z`.
- **Visa refunds** (`FINL_ADVC` with a negative `transactionAmount`): `23:59:59Z` on the UTC day Astrada received them.
- **Amex clearings**: the business date at `23:59:59Z`.

Visa reversals (`AUTH_ADVC` with a negative `transactionAmount`) and Visa `FINL_REQU` messages carry the time they happened.

For the date of the purchase itself, use the transaction's `transactionOccurrenceDate`.


### `id`

`string`, required

The unique identifier of this transaction message entity.

### `messageType`

`string`, required

The type of operation this transaction message represents. [Learn More](https://docs.astrada.co/docs/transaction-message)

One of: `AUTH_ADVC`, `AUTH_REQU`, `FINL_ADVC`, `CBCK_ADVC`, `FINL_REQU`. A value the SDK does not know yet is passed through as a plain string. The `MessageType` constants hold these values.

### `network`

`string`, required

The rail that processed this payment. `OPEN_BANKING` marks a message built from a bank posting whose card network isn't known (the concrete provider is in `bankData.provider`). Not every bank-built message carries it; see [Bank-only transactions](https://docs.astrada.co/docs/bank-linking-webhooks-and-events#bank-only-transactions).

One of: `VISA`, `MASTERCARD`, `AMEX`, `OPEN_BANKING`. A value the SDK does not know yet is passed through as a plain string. The `TransactionNetwork` constants hold these values.

### `result`

`string`, required

The issuer's decision on whether the transaction message is authorized.

One of: `APPROVED`, `DECLINED`. A value the SDK does not know yet is passed through as a plain string. The `TransactionMessageResult` constants hold these values.

### `superseded`

`boolean`, required

True when the message's amount no longer counts toward the transaction's settled amounts; its id is then in `supersededMessageIds`.

### `traceId`

`string`, required, can be `null`

The American Express trace identifier for this transaction message. Populated only when `network` is `AMEX`, where it is the reconciliation handle used to match against Amex settlement data. Amex real-time authorizations are not observed to carry an `approvalCode`, so `traceId` is the identifier to reconcile on. The value is a numeric string and leading zeros are significant, so treat it as an opaque string and never parse it as a number; its width can vary by Amex feed, so do not assume a fixed length. Null on every other network; Visa and Mastercard authorizations correlate on `transactionReference` / `approvalCode` instead. Treat null as normal, not as an error.

### `transactionAmount`

`number`, required

The amount of the transaction message in the currency it was charged in. In the case of international transactions, the transactionAmount and cardholderBillingAmount may differ due to being in different currencies. A decimal amount in the currency's main unit (for example `45.00` USD), not cents.

### `transactionCurrency`

`string`, required

The currency in which the transaction took place following ISO 4217 alpha-3 format.

### `transactionReference`

`string`, required

Identification of the Transaction that has to be unique for a time period.

[Back to top](#) · [Back to README](../README.md)


