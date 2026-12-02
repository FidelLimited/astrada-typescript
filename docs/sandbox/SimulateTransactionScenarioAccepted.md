
# SimulateTransactionScenarioAccepted

## Properties

### `transactions`

[Array<SimulateTransactionScenarioTransaction>](SimulateTransactionScenarioTransaction.md), required

The transactions created by the scenario. Each entry lists the
ids of the transaction messages published for that transaction;
use `GET /transaction-messages/{transactionMessageId}` to
retrieve each message once it has been processed.


### `network`

`string`, optional

The card network the scenario ran on. Always returned by the
sandbox API; optional here so a client keeps working against a
server that does not send it.


One of: `VISA`, `MASTERCARD`, `AMEX`. A value the SDK does not know yet is passed through as a plain string. The `NetworkCode` constants hold these values.

### `networkSource`

`string`, optional

Where `network` came from. Always returned together with `network`.
- `request`: the `network` field of the request.
- `card`: the card's own network.
- `scenarioDefault`: the scenario's own default network, because the
  request had no `network` and the card's network could not be read:
  the access token lacks `cards:read`, the card is not found, the
  read fails, or the card's network is not one of the `network`
  values. The message times then follow the scenario's network,
  which may not be the card's.


One of: `request`, `card`, `scenarioDefault`. A value the SDK does not know yet is passed through as a plain string. The `SimulationNetworkSource` constants hold these values.

## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "transactions": [
    {
      "messageIds": [
        "9b2e6c4a-1f3d-4e8b-9a7c-2d5f8e1b4c6a",
        "1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d"
      ]
    }
  ],
  "network": "MASTERCARD",
  "networkSource": "card"
}
```

[Back to top](#) · [Back to README](../../README.md)


