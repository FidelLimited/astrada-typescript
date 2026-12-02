
# EnrollmentMethodsProblem

A `400 Bad Request` body from `POST /enrollment-methods`: a validation problem, or a problem with
`errorCode` `card_subscription.card_network_not_supported` when the BIN's card network is not
supported.


## Properties

### `status`

`number`, optional

The HTTP status code of the response, repeated in the body.

### `detail`

`string`, required

### `title`

`string`, required

### `errors`

[Array<ValidationProblemItem>](ValidationProblemItem.md), optional

### `type`

`string`, required

### `errorCode`

`string`, required

## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "title": "Bad Request",
  "detail": "Request object failed validation."
}
```

[Back to top](#) · [Back to README](../README.md)


