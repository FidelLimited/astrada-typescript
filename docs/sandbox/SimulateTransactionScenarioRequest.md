
# SimulateTransactionScenarioRequest

## Properties

### `scenario`

`string`, required

The predefined scenario to simulate.

One of: `simple_purchase`, `split_shipment`, `tip_adjustment`, `expired_auth`, `refund`, `hotel_preauth`, `car_rental`, `gas_pump`, `partial_clearing`, `recurring_subscription`, `fx_conversion`, `amex_auth_baseline`, `amex_auth_adjustment`, `amex_auth_reversal`, `uber_canada_reversal`, `uber_netherlands_positive_advice`, `uber_turkey_dual_auth`, `uber_brazil_cancelled`, `uber_korea_settle_at_auth`, `uber_turkey_fx_reversal`, `uber_india_fx_clearing`. A value the SDK does not know yet is passed through as a plain string. The `SimulationScenario` constants hold these values.

### `cardId`

`string`, required

The identifier of the enrolled card to transact against.

### `subaccountId`

`string`, required

The subaccount identifier the card belongs to.

### `amount`

`number`, optional

Optional transaction amount in minor units, by the currency's ISO 4217
exponent (cents for USD; JPY and KRW have none, so `450` is 450 JPY).
When omitted, the scenario's default amount is used. Amounts you read
back are decimals in the main unit (`4500` USD reads back as `45.00`).


### `currency`

`string`, optional

Optional ISO 4217 three-letter currency code, case insensitive.
A code that is not a currency transactions can be made in is
rejected with `400`. When omitted, the scenario's default
currency is used.


### `network`

`string`, optional

Optional card network to run the scenario on. When omitted, the
card's own network is used, read from the card with your access
token. The scenario's own default network is used instead when the
card's network cannot be read: the token lacks `cards:read`, the
card is not found, the read fails, or its network is not one of
these values.

The network shapes message times the way production does for that
network. Visa times are in UTC and end in `Z`. Mastercard times are
the merchant's local time with no time zone. Settlement messages on
both networks carry their date at `23:59:59`.


One of: `VISA`, `MASTERCARD`, `AMEX`. A value the SDK does not know yet is passed through as a plain string. The `NetworkCode` constants hold these values.

### `source`

`string`, optional

Optional ingestion-source tag applied to every message the
scenario emits, so simulated activity can be attributed to a
given network feed. When omitted, defaults to the scenario's own
source if it sets one (the `amex_auth_*` scenarios default to
`amexrta`), else `tns`, or `amexgl` when the resolved network is
AMEX.


One of: `amexgl`, `amexrta`, `smartdata`, `tns`, `vbds`, `vcf`, `vop`. A value the SDK does not know yet is passed through as a plain string. The `SimulationSource` constants hold these values.

## Example

As sent by the API (the SDK turns date-time strings into `Date`, except a transaction message's `dateTime`, which becomes a `TransactionDateTime`):

```json
{
  "scenario": "simple_purchase",
  "cardId": "24c4f90d-ab3b-4f6e-8a1d-d251a4fcf34c",
  "subaccountId": "f297d659-c13d-4219-aeaa-e10a845140a5",
  "amount": 1500,
  "currency": "USD"
}
```

[Back to top](#) · [Back to README](../../README.md)


