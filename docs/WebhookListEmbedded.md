
# WebhookListEmbedded

The raw response shape that list calls unwrap: the `_embedded` object of a WebhookList answer, which holds the `items` array. The client's `list` and `listAll` return those items as `items`, so code that uses them does not need this type. It stays exported so code that names it keeps compiling.

## Properties

### `items`

[Array<Webhook>](Webhook.md), optional

[Back to top](#) · [Back to README](../README.md)


