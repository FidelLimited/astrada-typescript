
# IdempotencyProblem

An `Idempotency-Key` error. `code` says which:

- `IDEMPOTENCY_KEY_IN_FLIGHT` (`409`): a request with this key is still running. Send the
  same request again after a second or two; once the first one finishes, you get its
  response.
- `IDEMPOTENCY_KEY_INVALID` (`400`): the header is empty, longer than 255 characters, or
  holds a space or a character outside printable ASCII. Nothing was run.
- `IDEMPOTENCY_KEY_REUSED` (`422`): this key was already used, within the last 24 hours,
  for a request with a different body. Nothing was created. Use a new key for a new create.


## Properties

### `title`

`string`, required

### `detail`

`string`, required

### `status`

`number`, optional

The HTTP status code of the response, repeated in the body.

### `code`

`string`, required

One of: `IDEMPOTENCY_KEY_INVALID`, `IDEMPOTENCY_KEY_IN_FLIGHT`, `IDEMPOTENCY_KEY_REUSED`. A value the SDK does not know yet is passed through as a plain string. The `IdempotencyProblemCode` constants hold these values.

## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "title": "Unprocessable Entity",
  "detail": "This Idempotency-Key was already used with a different request body.",
  "code": "IDEMPOTENCY_KEY_REUSED"
}
```

[Back to top](#) · [Back to README](../README.md)


