
# NetworkBulkFeedWebhookPayload

Payload delivered when a network bulk feed changes state (`networkbulkfeed.statechanged`).


## Properties

### `_links`

[SelfLinks](SelfLinks.md), required

### `id`

`string`, required

The unique identifier of this network bulk feed entity.

### `subaccountId`

`string`, required

The unique identifier of the subaccount related to this entity.

### `network`

`string`, required

The network where the feed belongs.

One of: `AMEX`, `MASTERCARD`, `VISA`. A value the SDK does not know yet is passed through as a plain string. The `NetworkCode` constants hold these values.

### `networkReference`

`string`, required

The identifier associated with the card network's bulk enrollment feed. Its format depends on the network.
For Amex, the Recipient ID in the format 'R{RecipientId}', such as 'R123456', or the 6-digit Amex corporate ID (CID), such as '014640'.
For Mastercard, the Delivery ID, such as 'G1234567'; its format is not checked.
For Visa-VBDS, the RPIC: four numeric parts joined by underscores, 'RegionId_ProcessorId_IssuerId_CompanyId', such as '1_123_45_6789'.
For Visa-VCF, the same RPIC 'RegionId_ProcessorId_IssuerId_CompanyId', such as '1_123_45_6789' (the region segment is ignored), or the 3-segment PIC form 'ProcessorId_IssuerId_CompanyId', such as '123_45_6789'.
For Visa, a part that is not all digits is refused with `400`, naming the part. Spaces around each part and leading zeros are removed before the reference is stored.
For more details on our bulk enrollment process, refer to [this guide](https://docs.astrada.co/docs/network-bulk-enrollment).


### `type`

`string`, optional, can be `null`

The feed's delivery rail at the time of the transition. `null` while a `VISA` feed
created without a type is still discovering its rail; the `submitted` to `active`
transition carries the rail that confirmed (`VBDS` or `VCF`). Sent on every delivery
since late September 2026; a delivery from before then may not include it, for
example when it is resent.


One of: `GL`, `SMARTDATA`, `VBDS`, `VCF`. A value the SDK does not know yet is passed through as a plain string. The `NetworkBulkFeedType` constants hold these values.

### `oldState`

`string`, required

The previous state of the network bulk feed.

One of: `submitted`, `active`, `deactivated`, `failed`. A value the SDK does not know yet is passed through as a plain string. The `NetworkBulkFeedState` constants hold these values.

### `newState`

`string`, required

The new state of the network bulk feed.

One of: `submitted`, `active`, `deactivated`, `failed`. A value the SDK does not know yet is passed through as a plain string. The `NetworkBulkFeedState` constants hold these values.

### `errorReason`

`string`, optional, can be `null`

A human-readable reason explaining why the bulk feed failed. Only present when `newState` is `failed`; absent or `null` for all other state transitions.

> **Note**: Currently only applicable to VISA bulk feeds.


### `expectedCardCount`

`number`, optional

The expected number of cards that will be enrolled under this bulk feed, as provided at creation time.
Only present when the feed was created with this field.


### `createdAt`

`Date`, required

Date and time when the resource was created, in UTC, following ISO 8601 format.

### `updatedAt`

`Date`, required

Date and time when the resource was last updated, in UTC, following ISO 8601 format.

[Back to top](#) · [Back to README](../README.md)


