/* Pure order-change tracking for BURGER admin. Browser + Node.js. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BurgerOrderAlertsCore = api;
})(typeof window !== 'undefined' ? window : undefined, function() {
  class Tracker {
    constructor() { this.reset(); }
    reset() { this.previous = null; }
    ingest(orders) {
      if (!Array.isArray(orders)) throw new TypeError('Expected authenticated order list');
      const current = new Map();
      let pending = 0;
      for (const order of orders) {
        if (!order || typeof order.id !== 'string' || !order.id) continue;
        const status = String(order.status || 'Нав');
        current.set(order.id, {status, number: String(order.orderNumber || order.id.slice(0, 8))});
        if (status === 'Нав') pending++;
      }
      const events = [];
      if (this.previous !== null) {
        for (const [id, item] of current) {
          const previous = this.previous.get(id);
          if (!previous && item.status === 'Нав') {
            events.push({type:'new', id, orderNumber:item.number});
          } else if (previous && previous.status !== 'Бекор шуд' && item.status === 'Бекор шуд') {
            events.push({type:'cancelled', id, orderNumber:item.number});
          }
        }
      }
      this.previous = current;
      return {pending, events:events.slice(0, 20)};
    }
  }
  return {Tracker};
});
