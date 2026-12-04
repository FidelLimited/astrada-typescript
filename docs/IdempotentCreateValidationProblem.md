
# IdempotentCreateValidationProblem

A `400 Bad Request` body from a create that takes an `Idempotency-Key`. `errors`, when
present, lists each problem found in the request. `code` `IDEMPOTENCY_KEY_INVALID` means the
`Idempotency-Key` header is not a valid key, and nothing was run.


## Properties

### `status`

`number`, optional

The HTTP status code of the response, repeated in the body.

### `detail`

`string`, required

### `title`

`string`, required

A short summary of the status, `Bad Request` on this response.

### `code`

`string`, optional

One of: `IDEMPOTENCY_KEY_INVALID`. A value the SDK does not know yet is passed through as a plain string.

### `errors`

[Array<ValidationProblemItem>](ValidationProblemItem.md), optional

## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "title": "Bad Request",
  "detail": "Request object failed validation."
}
```

[Back to top](#) · [Back to README](../README.md)


