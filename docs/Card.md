
# Card

## Properties

### `_links`

[CardLinks](CardLinks.md), required

### `_embedded`

[CardEmbedded](CardEmbedded.md), optional

### `id`

`string`, required

The unique identifier of this card entity.

### `accountId`

`string`, optional

The unique identifier of the account related to this entity.

### `subaccountId`

`string`, required

The unique identifier of the subaccount related to this entity.

### `expiryMonth`

`number`, required

The month the card expires, 1 to 12. A card from a bank sign-in shows 12/2099 until the card is entered by number. When the issuer sends no expiry, Astrada sets a date 24 months after it first received the card.

### `expiryYear`

`number`, required

The year the card expires, in YYYY format. See `expiryMonth` for the values that stand in for a missing expiry.

### `first6digits`

`string`, optional, can be `null`

The first 6 digits of the card number (PAN). Nullable for bank-derived cards
(created from a bank connection, where the full PAN is never seen); populated when
known (e.g. the SDK captured the BIN before pivoting to the bank flow) and attached
when the card is later PAN-enrolled (upgrade-in-place keeps the same card id).


### `last4digits`

`string`, required

The last 4 digits of the card number (PAN).

### `network`

`string`, optional, can be `null`

The card network that processes payments for this card. `null` occurs only on
bank-derived cards whose institution cannot reveal the network from bank data, until
the card is PAN-enrolled (upgrade-in-place).


One of: `visa`, `mastercard`, `amex`. A value the SDK does not know yet is passed through as a plain string. The `Network` constants hold these values.

### `country`

`string`, required

The country of issuance for this card, as an ISO 3166-1 alpha-3 code. Any valid code can
appear, so read this as an open string and accept codes your integration does not know.


`CardCountryEnum` is deprecated: The API takes any value here now; this enum keeps the values the SDK released, until the next major version.

### `createdAt`

`Date`, required

Date and time when this resource was created, in UTC, following ISO 8601 format.

### `updatedAt`

`Date`, required

Date and time when this resource was last updated, in UTC, following ISO 8601 format.

## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "_links": {
    "self": {
      "href": "/cards/f744b691-bf05-4f2a-ab89-bb1afe4eb840"
    }
  },
  "id": "f744b691-bf05-4f2a-ab89-bb1afe4eb840",
  "expiryMonth": 11,
  "expiryYear": 2028,
  "network": "mastercard",
  "country": "USA",
  "createdAt": "2024-02-04T18:41:16.142Z",
  "updatedAt": "2024-02-04T18:41:16.142Z",
  "first6digits": "434343",
  "last4digits": "4343",
  "accountId": "8f3a1b2c-4d5e-6f7a-8b9c-0d1e2f3a4b5c",
  "subaccountId": "da6649a8-f0ea-4af0-b342-c0b5c3e024dd"
}
```

[Back to top](#) · [Back to README](../README.md)


