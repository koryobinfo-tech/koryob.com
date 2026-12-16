const assert = require("node:assert/strict");
const { quoteOrder } = require("../guest-orders");
const products = [
  { id: "a", name: "A", price: 12.35 },
  { id: "b", name: "B", price: 0.1 },
];
const settings = {
  sale: { active: true, percent: 15 },
  delivery: { fee: 7.5, freeDeliveryThreshold: 30 },
};
const quote = quoteOrder(
  [
    { id: "a", quantity: 2 },
    { id: "b", quantity: 3 },
  ],
  products,
  settings,
);
assert.equal(quote.subtotal, 25);
assert.equal(quote.discountAmount, 3.75);
assert.equal(quote.deliveryFee, 7.5);
assert.equal(quote.totalPrice, 28.75);
assert.equal(
  quoteOrder([{ id: "a", quantity: 3 }], products, settings).deliveryFee,
  0,
);
assert.equal(
  quoteOrder(
    [
      { id: "a", quantity: 1 },
      { id: "a", quantity: 1 },
    ],
    products,
    settings,
  ).items[0].quantity,
  2,
);
assert.equal(
  quoteOrder(
    [
      { id: "b", quantity: 3 },
      { id: "a", quantity: 2 },
    ],
    products,
    settings,
  ).quoteId,
  quote.quoteId,
);
assert.throws(() => quoteOrder([], products, settings), /от 1 до 50/);
assert.throws(
  () => quoteOrder([{ id: "a", quantity: 0 }], products, settings),
  /количество/,
);
assert.throws(
  () =>
    quoteOrder(
      [{ id: "a", quantity: 1 }],
      [{ id: "a", name: "A", price: NaN }],
      settings,
    ),
  /цена/,
);
assert.throws(
  () =>
    quoteOrder([{ id: "a", quantity: 1 }], products, {
      ...settings,
      sale: { active: true, percent: 101 },
    }),
  /скидки/,
);
assert.notEqual(
  quoteOrder(
    [
      { id: "a", quantity: 2 },
      { id: "b", quantity: 3 },
    ],
    products,
    { ...settings, delivery: { fee: 9 } },
  ).quoteId,
  quote.quoteId,
);
console.log(
  "Guest pricing passed: minor units, fractional prices, discount rounding, free delivery, duplicate lines, validation and quote fingerprints.",
);
