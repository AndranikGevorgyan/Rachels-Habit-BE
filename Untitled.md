# Saved Cards API (Stripe)

Sep 24, 2026 · @Hayk Kyutneryan

The GetReal app needs four endpoints so a customer can add, list, set a default and delete saved cards. The app sends card numbers to Stripe from the phone, so your API receives Stripe ids (`pm_…`) and no card data.

## Endpoints

Mount all four under `/api/v1/users/me/payment-methods`, behind the customer's bearer token. The app calls the first three today, and we add Delete in the next app build.

| Method | Path under /api/v1 | Purpose | Stripe call |
| --- | --- | --- | --- |
| POST | `/users/me/payment-methods/setup-intent` | Start adding a card | `setupIntents.create` |
| GET | `/users/me/payment-methods` | List saved cards | `customers.listPaymentMethods` |
| PATCH | `/users/me/payment-methods/:id/default` | Set the default card | `customers.update` |
| DELETE | `/users/me/payment-methods/:id` | Remove a card | `paymentMethods.detach` |

## Rules for all four

- **Auth:** accept the customer's bearer JWT, as `GET /users/me` does, and answer a missing or expired token with 401.
- **Stripe customer:** read `user.stripeCustomerId`. If it is null, create one with `stripe.customers.create({ email, name, metadata: { userId } })` and save the id before you continue.
- **Ownership:** for any `:id`, retrieve the payment method and compare `pm.customer` with `user.stripeCustomerId`. Return 404 `Card not found` on a mismatch, so one customer cannot probe another customer's card ids.
- **Envelope:** reply `{ "status": "success", "data": … }` or `{ "status": "error", "message": "…" }`. The app shows `message` in a toast, so write it for the customer.
- **Stripe errors:** log Stripe's error and return 502 with `Could not reach the payment provider. Please try again.` if a Stripe call throws.
- **Route order:** register these routes before the `/users` admin-permission middleware. Today your server answers an unknown `/users/me/...` path with 403 `You lack the required permission: manage:users`.

## Add a card

`POST /users/me/payment-methods/setup-intent` takes no body and returns a SetupIntent client secret. The app confirms that intent on the phone with the card, and Stripe attaches the card to the customer.

```js
const intent = await stripe.setupIntents.create({
  customer: user.stripeCustomerId,
  usage: 'off_session',
  payment_method_types: ['card'],
});
```

Return `{ status: 'success', data: { clientSecret: intent.client_secret } }`. With `usage: 'off_session'` you can charge the card at the weekly deadline while the customer is out of the app.

```mermaid
sequenceDiagram
    participant App
    participant API
    participant Stripe
    App->>API: POST /setup-intent
    API->>Stripe: setupIntents.create
    API-->>App: clientSecret
    App->>Stripe: confirmSetupIntent(card)
    Stripe-->>App: card attached to customer
    App->>API: GET /payment-methods
    App->>API: PATCH /:id/default, first card
```

Stripe runs 3-D Secure on the phone when the bank asks for it. The app re-reads the list after Stripe confirms, so this flow needs no webhook. The app makes the new card the default if the customer has no default card.

## List cards

`GET /users/me/payment-methods` returns the customer's cards, newest first, and flags the default.

```js
const [{ data: cards }, customer] = await Promise.all([
  stripe.customers.listPaymentMethods(user.stripeCustomerId, { type: 'card', limit: 100 }),
  stripe.customers.retrieve(user.stripeCustomerId),
]);
const defaultId = customer.invoice_settings.default_payment_method;
```

```json
{
  "status": "success",
  "data": {
    "paymentMethods": [
      {
        "id": "pm_1QabcDEF",
        "brand": "visa",
        "last4": "4242",
        "expMonth": 12,
        "expYear": 2029,
        "cardholderName": "James Morrison",
        "isDefault": true
      }
    ]
  }
}
```

| Field | Source on the Stripe payment method |
| --- | --- |
| `id` | `pm.id` |
| `brand` | `pm.card.brand`: `visa`, `mastercard`, `amex`, `discover`, … |
| `last4` | `pm.card.last4` |
| `expMonth` | `pm.card.exp_month` |
| `expYear` | `pm.card.exp_year`, four digits |
| `cardholderName` | `pm.billing_details.name`, or `null` |
| `isDefault` | `pm.id === defaultId` |

Return an empty `paymentMethods` array for a user without `stripeCustomerId`, and create the customer later, in the setup-intent call.

## Set the default card

`PATCH /users/me/payment-methods/:id/default` takes no body and makes that card the one you charge. Run the ownership check first.

```js
await stripe.customers.update(user.stripeCustomerId, {
  invoice_settings: { default_payment_method: id },
});
```

Return `{ status: 'success', message: 'Default card updated' }`. The app re-reads the list after this call, so you can leave `data` out. To charge an order, pass `invoice_settings.default_payment_method` as the payment method, with `off_session: true` and `confirm: true`.

## Delete a card

`DELETE /users/me/payment-methods/:id` detaches the card from the customer. Stripe treats detaching as permanent, so the customer adds the card again to use it ([detach docs](https://docs.stripe.com/api/payment_methods/detach)).

```js
await stripe.paymentMethods.detach(id);
```

If that card was the default, set the newest remaining card as the default with `customers.update`, so you still have a card to charge at the next deadline. Return `{ status: 'success', message: 'Card removed' }`.

## Testing

Use Stripe test mode, and send me the publishable key (`pk_test_…`) from the same Stripe account. The app needs that key to reach Stripe. Enter any future expiry date and any three-digit CVC.

| Card number | Use it to test |
| --- | --- |
| 4242 4242 4242 4242 | A card that saves with no challenge |
| 4000 0025 0000 3155 | 3-D Secure during setup; later off-session charges pass |
| 4000 0027 6000 3184 | 3-D Secure on every charge, so an off-session charge fails |
| 4000 0000 0000 0002 | A decline (`card_declined`) |

Card numbers from [Stripe's testing docs](https://docs.stripe.com/testing).

## Open questions

- [ ] Should Delete refuse the last card while the customer has an order scheduled? The app shows your `message`, for example `Add another card before removing this one.`
- [ ] Should the API make the first saved card the default itself, from a `setup_intent.succeeded` webhook? The app handles it today, so this one is optional.

## Prompt for your coding assistant

Paste this into Claude Code, Cursor or a similar tool, opened in the backend repo. The prompt carries the whole contract, so the assistant needs no access to this doc.

```text
You are working in the GetReal backend, the API behind https://getreal.onrender.com/api/v1. Add four customer endpoints so the mobile app can save, list, set a default for, and delete Stripe cards. We built the mobile app against this contract, so keep every path, field name and response shape as written.

First, read how this project handles:
- bearer-JWT auth on GET /users/me
- the response envelope { status, message, data } and its error handler
- the Stripe client it uses to create customers (users have stripeCustomerId)
- the /users router and where it applies the admin-permission middleware

Mount all four routes before that middleware. Today it answers unknown /users/me/* paths with 403 "You lack the required permission: manage:users".

1. POST /api/v1/users/me/payment-methods/setup-intent (no body)
   - If user.stripeCustomerId is null, create a Stripe customer with { email, name, metadata: { userId } } and save its id.
   - Call stripe.setupIntents.create({ customer, usage: 'off_session', payment_method_types: ['card'] }).
   - Respond 200 { status: 'success', data: { clientSecret: intent.client_secret } }.

2. GET /api/v1/users/me/payment-methods
   - If the user has no stripeCustomerId, respond 200 with data.paymentMethods = [].
   - If they have one, call stripe.customers.listPaymentMethods(customer, { type: 'card', limit: 100 }) and stripe.customers.retrieve(customer).
   - Respond 200 { status: 'success', data: { paymentMethods: [...] } }, newest first. Each item:
     { id: pm.id, brand: pm.card.brand, last4: pm.card.last4, expMonth: pm.card.exp_month, expYear: pm.card.exp_year, cardholderName: pm.billing_details.name ?? null, isDefault: pm.id === customer.invoice_settings.default_payment_method }

3. PATCH /api/v1/users/me/payment-methods/:id/default (no body)
   - Check ownership, then call stripe.customers.update(customer, { invoice_settings: { default_payment_method: id } }).
   - Respond 200 { status: 'success', message: 'Default card updated' }.

4. DELETE /api/v1/users/me/payment-methods/:id
   - Check ownership, then call stripe.paymentMethods.detach(id).
   - If the card was the default, make the newest remaining card the default.
   - Respond 200 { status: 'success', message: 'Card removed' }.

Rules for all four:
- Ownership: retrieve the payment method. If pm.customer differs from user.stripeCustomerId, respond 404 "Card not found".
- Respond 401 to a missing or expired token, as GET /users/me does.
- If a Stripe call throws, log the Stripe error and respond 502 "Could not reach the payment provider. Please try again."
- The app shows message to the customer in a toast. Write messages for customers.
- The phone sends card numbers to Stripe. Do not accept or log card data.

Other tasks:
- Document the four routes where this project documents its API today: the Swagger spec at /api-docs and the Postman collection, folder "Mobile App (Customer)".
- If the project has tests, add them with a mocked Stripe client: success, 401, 404 for another customer's card, and deleting the default card.
- Check by hand in Stripe test mode with card 4242 4242 4242 4242, any future expiry, any CVC.

When you finish, list the files you changed and any part of this contract you could not follow.
```
