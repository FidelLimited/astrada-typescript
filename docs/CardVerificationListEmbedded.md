
# CardVerificationListEmbedded

The raw response shape that list calls unwrap: the `_embedded` object of a CardVerificationList answer, which holds the `cardVerifications` array. The client's `list` and `listAll` return those items as `items`, so code that uses them does not need this type. It stays exported so code that names it keeps compiling.

## Properties

### `cardVerifications`

[Array<CardVerification>](CardVerification.md), required

[Back to top](#) · [Back to README](../README.md)


