
# CardSubscriptionListEmbedded

The raw response shape that list calls unwrap: the `_embedded` object of a CardSubscriptionList answer, which holds the `cardSubscriptions` array. The client's `list` and `listAll` return those items as `items`, so code that uses them does not need this type. It stays exported so code that names it keeps compiling.

## Properties

### `cardSubscriptions`

[Array<CardSubscription>](CardSubscription.md), required

[Back to top](#) · [Back to README](../README.md)


