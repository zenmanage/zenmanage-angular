import { Component } from '@angular/core';
import { DefaultsCollection } from '@zenmanage/sdk';
import { injectBooleanFlag, injectFlag, injectVariant, provideZenmanage } from '@zenmanage/angular';

// Answers for flags the API doesn't know, or when it can't be reached. Used by reads that
// name no default of their own.
export const defaultsProviders = [
  provideZenmanage({
    environmentToken: 'cli_your_client_key_here',
    defaults: DefaultsCollection.fromObject({
      'new-dashboard': true,
      'checkout-flow': 'one-page',
    }),
  }),
];

@Component({
  selector: 'example-defaults',
  template: `
    <p>Checkout: {{ checkout.variant() }}</p>
    <p>Dashboard: {{ dashboard.value() ? 'new' : 'classic' }}</p>
    <p>{{ promo.value() }} {{ promo.isLoading() ? '(loading)' : '' }}</p>
  `,
})
export class DefaultsExampleComponent {
  // No default here, so a missing flag gives the collection's 'one-page' (else 'control').
  readonly checkout = injectVariant('checkout-flow');
  // The same for a boolean: the collection's entry, else false.
  readonly dashboard = injectBooleanFlag('new-dashboard');
  // A default you name wins over the collection, and is what shows until the flag has loaded.
  readonly promo = injectFlag('summer-promo', false);
}
