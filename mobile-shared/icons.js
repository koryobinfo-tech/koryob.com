// Общие контурные иконки для React и интерфейса курьера.
const paths = {
  menu: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM9 21v-7h6v7"/>',
  cart: '<path d="M3 3h2l3 12h11l2-9H6"/><circle cx="10" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>',
  orders: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6m-6 4h6m-6 4h3"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  chat: '<path d="M21 11.5a7.5 7.5 0 0 1-7.5 7.5H4l2-3.5A7.5 7.5 0 1 1 21 11.5ZM9 11h6m-6 3h4"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  arrow: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  back: '<path d="M19 12H5m5-5-5 5 5 5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  read: '<path d="m2 12 4 4 9-9m-5 7 2 2 9-9"/>',
  qr: '<path d="M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zm12 0h3v3h3v3h-6zm6-3h-3m-6 0v3"/>',
  truck: '<path d="M3 5h11v12H3zm11 5h4l3 4v3h-7"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  bike: '<circle cx="5" cy="17" r="3"/><circle cx="19" cy="17" r="3"/><path d="m5 17 4-6h7l3 6m-9-9H6m7-3h3l2 7m-6 5h2"/>',
  route: '<path d="m21 3-6 18-4-8-8-4 18-6zM11 13l4-4"/>',
  refresh: '<path d="M20 7v5h-5M4 12a8 8 0 0 1 14-5l2 5M4 17v-5h5m11 0a8 8 0 0 1-14 5l-2-5"/>',
  phone: '<path d="M7 3H4a1 1 0 0 0-1 1c0 9.4 7.6 17 17 17a1 1 0 0 0 1-1v-3l-5-2-2 2a14 14 0 0 1-7-7l2-2z"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="18" r="2"/>',
  place: '<path d="M4 10h16M4 14h16M5 18h14M5 6c0-4 14-4 14 0Z"/>',
  center: '<circle cx="12" cy="12" r="6"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/><circle cx="12" cy="12" r="1"/>',
  attach: '<path d="m8 13 6-6a3 3 0 0 1 4 4l-8 8a5 5 0 0 1-7-7l9-9m-6 12 7-7"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  pause: '<path d="M9 5v14m6-14v14"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>',
  support: '<path d="M4 14v-2a8 8 0 0 1 16 0v2m-16 0v3h3v-5H4m16 0h-3v5h3v-3m-2 3c0 3-3 4-6 4"/>',
};

export const iconPaths = name => paths[name] || paths.orders;
export const icon = name =>
  '<svg class="tfs-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  iconPaths(name) + '</svg>';
