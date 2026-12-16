
# EnrollmentLinkCreateParams

## Properties

### `subaccountId`

`string`, required

The subaccount that cards and banks connected through the link join. It must be one of your subaccounts.

### `kind`

`string`, required

`cardholder` for a personal link, `team` for a team link. A `bank-setup` or `card-and-bank` link is always `cardholder`; with `team` it answers `400`.

One of: `cardholder`, `team`. A value the SDK does not know yet is passed through as a plain string. The `EnrollmentLinkKind` constants hold these values.

### `customerReferenceId`

`string`, optional

Your reference for the link, such as the employee a personal link is for. It
must be a UUID, as `customerReferenceId` on `POST /card-subscriptions` is;
any other value answers `400`. A session from the link can create card
subscriptions only with this reference. On a `bank-setup` link, which enrolls no card,
it answers `400`.


### `platformName`

`string`, optional

The platform's name, shown on the hosted page. Letters, digits, spaces and
`. , & ' ’ ( ) - _ + ! # @` only, with at least one letter or digit;
surrounding spaces are trimmed. Default: your account's name. A name
that is a well-known brand, such as a card network or a large bank, answers
`400` `LINK_NAME_NOT_ALLOWED`. Once Astrada has set a brand profile for your
account, the hosted pages show its name and ignore this one.


### `organizationName`

`string`, optional

The employer's name, shown on the hosted page. The same characters as
`platformName`, and the same `LINK_NAME_NOT_ALLOWED` refusal. Default: none;
the hosted page then names only the platform.


### `returnUrl`

`string`, optional

Where the button on the hosted page's last screen takes the person: an `https` address
on a domain name. One with a port, a user name, a password or an IP address is refused. Without a
`returnUrl` the last screen has no button.


### `startingPoint`

`string`, optional

What the link connects, and where the hosted page starts:

- `card`: a person enrolls their own card.
- `bank-setup`: an admin connects the company's bank. The page opens on the bank step
  and takes no card. The subaccount's `enrollmentPolicy.bankEnrollment` must be `on`.
- `card-and-bank`: an admin connects a company card and its bank. The page asks for the
  card's first digits, connects the bank that issued it, then offers to enroll the card,
  which the admin can skip. Card enrollment must not be off, and `bankEnrollment` must
  be `on`.

Any other value answers `400`.


One of: `card`, `bank-setup`, `card-and-bank`. A value the SDK does not know yet is passed through as a plain string. The `EnrollmentLinkStartingPoint` constants hold these values.

### `bankCountryCode`

`string`, optional

`bank-setup` links only: the country of the company's bank, as an ISO 3166-1 alpha-3
code. `USA` and `CAN` work on every account that uses the default bank provider, Plaid. A
country Astrada cannot connect for the subaccount answers `400`
`BANK_COUNTRY_NOT_AVAILABLE`. Default: the `defaultCountryCode` of the subaccount's
`bankLinkingPolicy`, or `USA` when it has none. On any other link it answers `400`; on a
`card-and-bank` link the card's country is the bank's.


### `expiresInHours`

`number`, optional

How long the link can start sessions. Default: 168 (7 days) for a personal
link, 336 (14 days) for a team link, 72 (3 days) for a
`bank-setup` or `card-and-bank` link.


### `maxUses`

`number`, optional

Team links only: the session starts the link allows. Default: 50. On a
personal link it answers `400`.


## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "subaccountId": "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b",
  "kind": "cardholder",
  "customerReferenceId": "2b7e9d14-5c3a-4f8e-9b21-0d6c4a8e7f35",
  "platformName": "Ledgerly",
  "organizationName": "Vertex Industries",
  "returnUrl": "https://app.ledgerly.example/cards"
}
```

[Back to top](#) · [Back to README](../README.md)


