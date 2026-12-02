
# UnprocessableEntity

## Properties

### `detail`

`string`, required

### `title`

`string`, required

One of: `Unprocessable Entity`. A value the SDK does not know yet is passed through as a plain string.

### `status`

`number`, optional

The HTTP status code of the response, repeated in the body.

## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "title": "Unprocessable Entity",
  "detail": "The request is well formatted but it fails some business logic validation"
}
```

[Back to top](#) · [Back to README](../../README.md)


