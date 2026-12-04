
# CreateConflictProblem

A `409` from a create that takes an `Idempotency-Key`. Without `code`, the object already
exists, and `currentValue` (when present) is its id. With `code` `IDEMPOTENCY_KEY_IN_FLIGHT`, a
request with the same `Idempotency-Key` is still running; send it again after a second or two.


## Properties

### `title`

`string`, optional

One of: `Conflict`. A value the SDK does not know yet is passed through as a plain string.

### `detail`

`string`, required

### `currentValue`

`string`, optional

The id of the object that already exists.

### `code`

`string`, optional

One of: `IDEMPOTENCY_KEY_IN_FLIGHT`. A value the SDK does not know yet is passed through as a plain string.

## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "title": "Conflict",
  "detail": "The network bulk feed already exists"
}
```

[Back to top](#) · [Back to README](../README.md)


