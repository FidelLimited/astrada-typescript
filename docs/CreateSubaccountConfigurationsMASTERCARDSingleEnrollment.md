
# CreateSubaccountConfigurationsMASTERCARDSingleEnrollment

## Properties

### `blockedCardTypes`

`Array<string>`, optional

Card types blocked for Mastercard single enrollment. The account's defaults for this network and enrollment mode are always added, so the stored list can include values that were not sent.

One of: `CONSUMER`. A value the SDK does not know yet is passed through as a plain string. The `CardType` constants hold these values.

### `blockedFundingCardTypes`

`Array<string>`, optional

Funding card types blocked for Mastercard single enrollment. The account's defaults for this network and enrollment mode are always added, so the stored list can include values that were not sent.

One of: `DEBIT`. A value the SDK does not know yet is passed through as a plain string. The `FundingType` constants hold these values.

[Back to top](#) · [Back to README](../README.md)


