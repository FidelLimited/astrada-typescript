
# CardVerificationUnlockResult

## Properties

### `unlocked`

`boolean`, required

Always `true` on success.

### `cleared`

`boolean`, required

`true` when the card had failed attempts on record (locked or not)
and they were cleared. `false` when there was nothing to clear (the
idempotent no-op case).


## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "unlocked": true,
  "cleared": true
}
```

[Back to top](#) · [Back to README](../README.md)


