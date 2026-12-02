
# SubaccountConfigurationMASTERCARDSingleEnrollment

## Properties

### `countries`

`Array<string>`, required

List of countries supported for Mastercard single enrollment

`SubaccountConfigurationMASTERCARDSingleEnrollmentCountriesEnum` is deprecated: The API takes any value here now; this enum keeps the values the SDK released, until the next major version.

### `blockedCardTypes`

`Array<string>`, required

Card types blocked for Mastercard single enrollment. The account's defaults for this network and enrollment mode are always added, so the stored list can include values that were not sent.

One of: `CONSUMER`. A value the SDK does not know yet is passed through as a plain string. The `CardType` constants hold these values.

### `blockedFundingCardTypes`

`Array<string>`, required

Funding card types blocked for Mastercard single enrollment. The account's defaults for this network and enrollment mode are always added, so the stored list can include values that were not sent.

One of: `DEBIT`. A value the SDK does not know yet is passed through as a plain string. The `FundingType` constants hold these values.

[Back to top](#) · [Back to README](../README.md)


