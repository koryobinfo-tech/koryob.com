/* BURGER migration: read-only browser backup. Run ONLY from the logged-in
 * https://burger-app-919c.onrender.com/admin.html Console, before a redeploy.
 * Does not send data to any third-party URL. File remains on your computer.
 * Treat it like confidential customer records.
 */
(async () => {
  if (location.origin !== 'https://burger-app-919c.onrender.com') {
    throw new Error('Open the original BURGER admin page on Render before running this.');
  }
  const get = async path => {
    const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    const raw = await response.text();
    let data;
    try { data = JSON.parse(raw); } catch { throw new Error(path + ' returned HTML or non-JSON. Login again in admin and retry.'); }
    if (!response.ok) throw new Error(path + ': ' + (data.message || response.status));
    return data;
  };
  const admin = await get('/api/admin/me');
  if (!admin.success) throw new Error('Not logged in as admin.');
  const [orders, customers, products, settings, paymentData, adData] = await Promise.all([
    get('/api/orders'), get('/api/customers'), get('/api/products'),
    get('/api/settings'), get('/api/admin/payments'),
    get('/api/admin/advertisements')
  ]);
  if (![orders,customers,products].every(Array.isArray)) throw new Error('Unexpected server data.');
  const advertisements = Array.isArray(adData.advertisements) ? adData.advertisements : [];
  const adMedia = [];
  for (const ad of advertisements) {
    if (!/^\/media\/ads\/[0-9a-f-]{36}\.(jpg|png|webp|gif|mp4|webm)$/i.test(ad.mediaUrl))
      throw new Error('Unsafe or invalid advertisement media path: ' + ad.id);
    const response = await fetch(ad.mediaUrl, { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error('Advertisement media missing: ' + ad.mediaUrl + '. Restore it before migration.');
    const blob = await response.blob();
    if (blob.size > 21 * 1024 * 1024) throw new Error('Advertisement exceeds size limit: ' + ad.id);
    const dataUrl = await new Promise((resolve,reject) => {
      const reader = new FileReader(); reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(reader.error); reader.readAsDataURL(blob);
    });
    adMedia.push({ filename: ad.mediaUrl.split('/').pop(), mediaType: ad.mediaType, base64: String(dataUrl).split(',')[1] });
  }
  const counts = {
    customers: customers.length, products: products.length, orders: orders.length,
    advertisements: advertisements.length,
    paymentsVisible: (paymentData.payments || []).length,
    paymentsTotal: Number(paymentData.summary?.total || 0)
  };
  const warnings = [];
  if (counts.paymentsTotal > 0) warnings.push('Payment data is only a summary (up to 100 rows), not full ledger. Import must be blocked until an exact SQLite DB backup is available.');
  warnings.push('Admin password hash and guest idempotency attempts are not exposed by existing APIs. Admin account must be recreated after migration.');
  const backup = {
    format: 'burger-admin-api-backup-v1', createdAt: new Date().toISOString(),
    origin: location.origin, adminUsername: admin.admin?.username || '',
    counts, warnings, products, customers, orders, settings,
    advertisements, adMedia, paymentData
  };
  const json = JSON.stringify(backup);
  const url = URL.createObjectURL(new Blob([json], {type:'application/json'}));
  const a=document.createElement('a');
  a.href=url; a.download='BURGER-BACKUP-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  console.log('BURGER backup downloaded locally. Counts (no personal data shown):', counts);
  if(warnings.length) console.warn('Migration warnings:', warnings);
  alert('Нусхаи BURGER гирифта шуд. Файлро дар ҷои бехатар нигоҳ доред. '+
    'Мизоҷон: '+counts.customers+', фармоишҳо: '+counts.orders+', маҳсулот: '+counts.products+
    '. Файлро ба чат нафиристед.');
})().catch(error => {
  console.error('BURGER backup FAILED:', error.message);
  alert('Нусхабардорӣ ноком шуд: ' + error.message +
    '\nRender-ро ҳоло нав накунед.');
});
