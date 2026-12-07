// ===== Shellter PDP ⇄ 3D Builder: postMessage contract v1 =====
// The builder runs inside an <iframe> on the Shopify product page.
//
// MESSAGE FLOW
//   Builder → Page : shellter:ready        "I have loaded, send me the context."
//   Page → Builder : shellter:init         Which truck / bed length / package the customer picked.
//   Builder → Page : shellter:add-to-cart  Customer clicked "Add to cart" in the builder.
//   Page → Builder : shellter:added        Cart updated. The page then closes the builder and opens /cart.
//   Page → Builder : shellter:error        Cart rejected the request. Show the message to the customer.
//   Builder → Page : shellter:close        Customer closed the builder (optional).
//
// WHAT YOU NEED TO IMPLEMENT
//   The three functions in section 2b (onShellterInit, setBusy, showError) belong to the
//   builder UI. This file calls them but only gives placeholder bodies. Replace the bodies
//   with your own code. Everything else in this file can be used as-is.

// 1. Origin(s) of the Shopify storefront. Only accept messages from these.
//    Fill in the real store domain (and the custom domain, if any).
const ALLOWED_PARENTS = [
  'https://fn1vxs-ur.myshopify.com',
  // 'https://www.<your-custom-domain>.com',
];

// 2. State received from the parent via 'shellter:init'
let shellter = null; // { configuratorId, package, variantId, sku, currency }

// 2b. BUILDER-SIDE HELPERS: implement these in your UI (placeholder bodies below).

/**
 * Called once each time the page sends 'shellter:init' (it may arrive more than once,
 * so make this safe to call repeatedly).
 * Use it to load the truck the customer already chose on the product page.
 *
 * @param {Object} ctx
 * @param {string} ctx.configuratorId  Truck + bed length key. One of: 'ford-f150-5-5', 'ford-f150-6-5',
 *                                     'chevy-silverado-5-8', 'chevy-silverado-6-5', 'ram-1500-5-7',
 *                                     'ram-1500-6-4', 'toyota-tacoma-5', 'toyota-tacoma-6'.
 *                                     Same value as your bedLengthKey.
 * @param {'pro'|'plus'} ctx.package   Package the customer selected on the page.
 * @param {number} ctx.variantId       Variant of the page's product. NOT used for add-to-cart:
 *                                     the cart variant is chosen by total price (section 6).
 * @param {string} ctx.sku             Variant SKU of the page's product (informational).
 * @param {string} ctx.currency        Store currency code, e.g. 'USD' (informational).
 */
function onShellterInit(ctx) {
  // e.g. selectVehicle(ctx.configuratorId); selectPackage(ctx.package);
}

/**
 * Turn the builder's "waiting" state on or off while an add-to-cart request is in flight.
 * Call with true right after sending add-to-cart; the page answers with 'shellter:added'
 * or 'shellter:error', and both handlers call setBusy(false).
 * Typical use: disable the "Add to cart" button and show a spinner so the customer
 * cannot click twice.
 *
 * @param {boolean} busy  true = waiting for the page, false = ready again.
 */
function setBusy(busy) {
  // e.g. addToCartButton.disabled = busy; spinner.hidden = !busy;
}

/**
 * Show an error message to the customer inside the builder (toast, banner, etc.).
 * Called with the page's message (e.g. 'Invalid items', or Shopify's own error text),
 * or with our own message when init has not arrived yet.
 *
 * @param {string} message  Human-readable text, safe to display as plain text.
 */
function showError(message) {
  // e.g. errorBanner.textContent = message; errorBanner.hidden = false;
}

// 3. Send to the parent. Always pass an explicit targetOrigin, never '*'.
let parentOrigin = null; // set on the first valid init
function toParent(msg) {
  if (!parentOrigin) return;
  window.parent.postMessage(msg, parentOrigin);
}

// 4. Receive messages from the parent
window.addEventListener('message', (e) => {
  if (e.source !== window.parent) return;
  if (!ALLOWED_PARENTS.includes(e.origin)) return;
  const m = e.data;
  if (!m || typeof m !== 'object') return;

  switch (m.type) {
    case 'shellter:init':
      parentOrigin = e.origin;
      shellter = m;
      // Use m.configuratorId to preselect truck + bed length,
      // e.g. 'ford-f150-5-5' (matches the builder's bedLengthKey).
      onShellterInit(m);
      break;

    case 'shellter:added':
      // Cart add succeeded. The parent closes the dialog and redirects
      // to /cart by itself, so the builder only needs to clear its loading state.
      setBusy(false);
      break;

    case 'shellter:error':
      setBusy(false);
      showError(m.message); // e.g. "Invalid items"
      break;
  }
});

// 5. Tell the parent the builder is ready. The parent replies with 'shellter:init'.
//    Send it once the builder has mounted. The parent also sends init on iframe load.
ALLOWED_PARENTS.forEach((o) => window.parent.postMessage({ type: 'shellter:ready' }, o));

// 6. ADD TO CART: one cap = ONE cart line, priced by variant (see add-to-cart-approach.html).
//    You send the TOTAL price and the choices. You never send a variant id: the Shopify theme
//    picks the "Custom build" variant of this truck model whose price equals totalCents
//    (price map built from Shopify by the theme, so a price change needs no builder release).
//    If no variant has exactly that price, the page answers 'shellter:error' and nothing is added.
//    The page also records '_total_cents' and '_config_id' on the line itself.

const usd = (cents) => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });

// PROPERTIES ARE ADDED BY THE APP, not typed by the customer: one readable line per choice
// (shown on the cart line, the order and order emails), rebuilt from the selection on each call.
// Parent limits: values are strings <=255 chars, <=20 keys, key <=100 chars.
// Keys starting with "_" are hidden in cart/checkout.
function buildProperties(selection) {
  const props = {};
  (selection.lines || []).forEach((l) => {
    // l = { label: 'Glass', value: 'Front + rear glass', priceCents: 45000 }  (priceCents 0 = no surcharge)
    if (Object.keys(props).length >= 17) return; // leave room for '_config' and the 2 keys the page adds
    props[String(l.label).slice(0, 100)] =
      (l.value + (l.priceCents ? ` (+ ${usd(l.priceCents)})` : '')).slice(0, 255);
  });
  // Machine-readable copy of the raw configuration (hidden). The page adds '_total_cents' and '_config_id'.
  props['_config'] = JSON.stringify(selection.config || {}).slice(0, 255);
  return props;
}

//    @param {Object} selection
//    @param {number} selection.totalCents  Total price from the builder, in cents (e.g. 626500).
//    @param {Array}  selection.lines       Readable choices, see buildProperties.
//    @param {Object} [selection.config]    Raw configuration (JSON-serializable) for '_config'.
//    Call from the builder's final button.
function addToCart(selection) {
  if (!shellter) return showError('shellter:init not received yet');
  if (!Number.isInteger(selection.totalCents) || selection.totalCents <= 0) return showError('Invalid total');

  setBusy(true);
  toParent({
    type: 'shellter:add-to-cart',
    configuratorId: shellter.configuratorId, // e.g. 'ford-f150-5-5' (picks the model's price map)
    totalCents: selection.totalCents,        // integer cents, exactly the total the customer sees
    properties: buildProperties(selection),
  });
}

// 7. Close the dialog (e.g. from a close button inside the builder)
function closeBuilder() {
  toParent({ type: 'shellter:close' });
}