
# WebhookUpdateParams

## Properties

### `url`

`string`, optional

### `description`

`string`, optional

### `eventTypes`

`Array<string>`, optional

One of: `cardsubscription.created`, `cardsubscription.updated`, `cardholder.updated`, `transaction.created`, `transaction.updated`, `transactionmessage.created`, `networkbulkfeed.statechanged`, `enrichment.merchant.created`, `banklink.completed`, `bankaccount.state_changed`, `banktransaction.created`, `banktransaction.deleted`, `transaction.match.created`, `transaction.match.deleted`. A value the SDK does not know yet is passed through as a plain string. The `EventType` constants hold these values.

### `enabled`

`boolean`, optional

[Back to top](#) · [Back to README](../README.md)


