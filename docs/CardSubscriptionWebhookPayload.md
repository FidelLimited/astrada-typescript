
# CardSubscriptionWebhookPayload

Body of `cardsubscription.created` and `cardsubscription.updated`: the card subscription as the event
recorded it. Unlike `GET /card-subscriptions/{subscriptionId}`, it never carries `deactivationReason` or
`_embedded`, and `_links` has no `verifications`.


## Properties

### `_links`

[CardSubscriptionWebhookPayloadLinks](CardSubscriptionWebhookPayloadLinks.md), required

### `id`

`string`, required

The unique identifier of this subscription entity.

### `subaccountId`

`string`, required

The unique identifier of the subaccount related to this entity.

### `cardId`

`string`, required

The unique identifier of the card related to this entity.

### `customerReferenceId`

`string`, required, can be `null`

The id the customer passed to associate a context with the subscription, or `null`.

### `state`

`string`, required

State of the subscription, one of the `state` values of the Card Subscription resource. Passed through
from the event, so treat an unknown value as not enrolled.


### `effectiveDate`

`Date`, required

Date and time when this card subscription will be activated and start receiving data, in UTC, following ISO 8601 format.

### `expirationDate`

`Date`, required

The card's expiry (the end of its expiry month), in UTC, following ISO 8601 format. A `pending` subscription moves to `expired` when it passes; an `active` one keeps receiving data. On a deactivated subscription it is the time of deactivation.

### `networkBulkFeedId`

`string`, required, can be `null`

The network bulk feed of a `network-bulk` subscription, `null` otherwise.

### `bankAccountId`

`string`, required, can be `null`

The bank account the card was linked to or created from, `null` when there is none.

### `enrollmentType`

`string`, required

The flow that led to the creation of the card subscription. `cardholder-single` refers to enrollments where cardholders themselves are responsible for inputting card data and where a single card is attempted at a time. `network-bulk` refers to enrollments where card data will be captured by Astrada using network data sources (eg Mastercard Smart Data) and where many cards may be attempted at once. `bank-feed` refers to cards materialized from a bank connection (e.g. American Express via the hosted bank-linking flow); the bank-side analog of `network-bulk`, with `bankAccountId` as the back-reference. A `cardholder-single` Visa or Mastercard subscription becomes `network-bulk`, keeping its id, when the same card later arrives in a network bulk feed on its subaccount; it can then no longer be deactivated with `PATCH`.

One of: `cardholder-single`, `network-bulk`, `bank-feed`. A value the SDK does not know yet is passed through as a plain string. The `EnrollmentType` constants hold these values.

### `createdAt`

`Date`, required

Date and time when this resource was created, in UTC, following ISO 8601 format.

### `updatedAt`

`Date`, required

Date and time when this resource was last updated, in UTC, following ISO 8601 format.

[Back to top](#) · [Back to README](../README.md)


