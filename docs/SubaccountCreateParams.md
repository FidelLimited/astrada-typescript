
# SubaccountCreateParams

## Properties

### `name`

`string`, required

The name of the subaccount

### `configurations`

[CreateSubaccountConfigurations](CreateSubaccountConfigurations.md), required

### `merchantEnrichmentEnabled`

`boolean`, optional

Turn merchant enrichment on or off for this subaccount. Turning it on works only when
Astrada has turned it on for your account (on request); otherwise the request is refused.
Turning it off always works. Leave it out to take the account's value.


## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "name": "Subaccount A",
  "configurations": {
    "VISA": {
      "countries": [
        "USA",
        "CAN"
      ]
    },
    "MASTERCARD": {
      "countries": [
        "USA"
      ]
    }
  }
}
```

[Back to top](#) · [Back to README](../README.md)


