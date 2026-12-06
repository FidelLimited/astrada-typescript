
# TransactionMessageWebhookPayload

Body of `transactionmessage.created`: the Transaction Message resource without `_links`.


## Properties

### `acceptor`

[TransactionMessageAcceptor](TransactionMessageAcceptor.md), required

### `accountId`

`string`, required

The unique identifier of the account related to this entity.

### `approvalCode`

`string`, required, can be `null`

Unique code that authorizes a transaction message, sent by the card issuer/issuer-processor when approving a transaction. `UNKNOWN` when the network sent no usable code. Always absent on bank-only messages; no card authorization occurred (its absence, together with the `bank_`-prefixed transactionReference, is the marker of a bank-only message).

### `bankData`

[TransactionMessageBankData](TransactionMessageBankData.md), required, can be `null`

### `cardId`

`string`, required, can be `null`

The unique identifier of the card related to this entity. Null only for bank-sourced messages from a bank account with no linked cards (the card-less unified feed).

### `cardType`

`string`, required, can be `null`

The type of card used in the transaction. The only value is `virtual`; `null` otherwise.

### `cardholderBillingAmount`

`number`, required

The amount in the currency of the country of issuance. The transactionAmount and cardholderBillingAmount values may differ in case of international transactions. A decimal amount in the currency's main unit (for example `45.00` USD), not cents.

### `cardholderBillingCurrency`

`string`, required

The currency of the country of issuance following ISO 4217 alpha-3 format.

### `createdDateTime`

`Date`, required

Date and time when this resource was created, in UTC, following ISO 8601 format.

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


### `discountAmount`

`number`, required, can be `null`

The issuer-reported discount that the merchant netted from the settled amount. Today this is populated for Corpay fleet fuel coupons on Mastercard SmartData clearings. It is a positive decimal amount in the message's `cardholderBillingCurrency`, in its main unit, not cents. The parent transaction's `cardholderBillingSettledAmount` is grossed up to the pre-discount statement figure, so `discountAmount` is informational. Use it to reconcile the settled amount against the receipt or fuel-card statement, which shows the discounted figure. Null on every other message, including authorizations and clearings with no coupon. Treat null as normal, not as an error.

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

### `subaccountId`

`string`, required

The unique identifier of the subaccount related to this entity.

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

### `transactionType`

`string`, required, can be `null`

Types provide additional information about the transaction message, describing the effect that it had on the customer account and the type of accounts affected. [Learn More](https://docs.astrada.co/docs/transaction-message)

One of: `DEBIT_01`, `DEBIT_02`, `DEBIT_19`, `CREDIT_01`, `CREDIT_02`, `CREDIT_08`, `INQUIRY_01`, `TRANSFER_01`, `ADMIN_01`, `ADMIN_02`. A value the SDK does not know yet is passed through as a plain string. The `TransactionType` constants hold these values.

### `transmissionDateTime`

`Date`, required, can be `null`

The timestamp of when the transaction message was received by the data source (i.e. Mastercard or Visa), in UTC, following ISO 8601 format.

[Back to top](#) · [Back to README](../README.md)


