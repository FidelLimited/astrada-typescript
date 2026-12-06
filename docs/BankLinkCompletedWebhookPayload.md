
# BankLinkCompletedWebhookPayload

Body of `banklink.completed`, sent once per completed bank link with every bank account found under it.

## Properties

### `bankLinkId`

`string`, required

The id of the completed bank link, as given when it was created (not always a UUID).

### `bankAccounts`

[Array<BankLinkCompletedWebhookPayloadBankAccount>](BankLinkCompletedWebhookPayloadBankAccount.md), required

[Back to top](#) · [Back to README](../README.md)


