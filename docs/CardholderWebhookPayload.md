
# CardholderWebhookPayload

Body of `cardholder.updated`: the card's current cardholder details, with the ids they belong to.
Fields the producer adds later are passed through, so ignore unknown keys.


## Properties

### `_links`

[CardholderWebhookPayloadLinks](CardholderWebhookPayloadLinks.md), required

### `accountId`

`string`, required

The account the card belongs to.

### `subaccountId`

`string`, required

The subaccount the card belongs to.

### `cardId`

`string`, required

The card whose cardholder changed.

### `corporate`

[CardholderWebhookPayloadCorporate](CardholderWebhookPayloadCorporate.md), required

### `firstName`

`string`, required, can be `null`

### `lastName`

`string`, required, can be `null`

### `email`

`string`, required, can be `null`

### `postalCode`

`string`, required, can be `null`

### `createdAt`

`Date`, required

Date and time when the cardholder was created, in UTC, following ISO 8601 format.

### `updatedAt`

`Date`, required

Date and time when the cardholder was last updated, in UTC, following ISO 8601 format.

[Back to top](#) · [Back to README](../README.md)


