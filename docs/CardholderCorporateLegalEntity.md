
# CardholderCorporateLegalEntity

The legal entity the card belongs to in the card network's company hierarchy. What it is, and which fields it has, depends on the network. Visa VCF: the hierarchy node directly under the root, with an `id` and a `name`. Mastercard SmartData: the corporation (`CorporateEntity`) the card is filed under, by its registered name, with a `name` only. It never has an `id`: the corporation number is the company ID and is returned as `corporate.id`. American Express: the legal company the card is issued under, with a `name` only (the Basic Control Account is a division within a company, not a legal entity, and is not used here). Visa VBDS: not sent. Do not require `id`: to group or key cards by company, use `corporate.id`, which every network sends when the feed has a company ID (it is `null` otherwise), and use `name` as a label. Present only when the card network supplies one; absent otherwise, never null. `id` and `name` are each present only when the network supplies them, and at least one of them is always present. Once set it is kept until the network sends a new one. The same entity sent again with a field left out keeps that field: entities match on `id` when both have one, otherwise on `name`; a different entity replaces the stored one entirely. When the cardholder is embedded on a transaction, this is the value as of the transaction's date (see `corporate`).

## Properties

### `id`

`string`, optional

The network's identifier for the legal entity, an opaque string. Present only when the network supplies one: Visa VCF always does; Mastercard SmartData and American Express never do. Absent otherwise, never null. Filter by `legalEntityName` when it is absent.

### `name`

`string`, optional

The legal entity's name as provided by the card network: the hierarchy node's description for Visa VCF, the corporation's registered name for Mastercard SmartData, and the legal company name for American Express. Present only when the network supplies a name; absent otherwise, never null. Visa VCF, Mastercard SmartData and American Express currently always send it: when they have no name for the card, `legalEntity` is omitted entirely. Filter by `legalEntityId` when it is absent.

[Back to top](#) · [Back to README](../README.md)


