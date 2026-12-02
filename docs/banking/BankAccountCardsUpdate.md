
# BankAccountCardsUpdate

## Properties

### `cardIds`

`Array<string>`, required

The identifiers of cards to link to this bank account for transaction matching. Send an empty array to unlink all cards. Every card must be enrolled in the bank account's subaccount; a card being added from another subaccount answers `422` and nothing is saved. Cards already linked are not checked again. At most 100 ids.

### `backfill`

[BankAccountCardsUpdateBackfill](BankAccountCardsUpdateBackfill.md), optional

[Back to top](#) · [Back to README](../../README.md)


