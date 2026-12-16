// Public-facing promo validation runs on the server. A promo replaces (does not stack with)
// the site's normal sale percentage. Never trust discount amounts sent by a customer.
const CODE = /^[A-Z0-9_-]{4,24}$/;
function normalizeCode(value) {
  if (typeof value !== 'string') throw new TypeError('Промокод нодуруст аст.');
  const code=value.trim().toUpperCase();
  if (!CODE.test(code)) throw new TypeError('Промокод бояд аз 4 то 24 аломат бошад.');
  return code;
}
function validatePromo(body) {
  const code=normalizeCode(body?.code);
  if(typeof body?.active !== 'boolean' || !Number.isInteger(body.percent) ||
     body.percent < 1 || body.percent > 50 ||
     typeof body.minSubtotal !== 'number' || !Number.isFinite(body.minSubtotal) ||
     body.minSubtotal < 0 || body.minSubtotal > 100000 ||
     Math.round(body.minSubtotal*100)/100 !== body.minSubtotal ||
     (body.expiresOn !== null && body.expiresOn !== '' && body.expiresOn !== undefined &&
       (typeof body.expiresOn !== 'string' ||
       !/^\d{4}-\d{2}-\d{2}$/.test(body.expiresOn) ||
       Number.isNaN(Date.parse(body.expiresOn+'T00:00:00Z')) ||
       new Date(body.expiresOn+'T00:00:00Z').toISOString().slice(0,10) !== body.expiresOn)))
    throw new TypeError('Фоиз (1–50), маблағи минималӣ ё санаи анҷом нодуруст аст.');
  return {code,percent:body.percent,active:body.active,
    minSubtotal:body.minSubtotal,expiresOn:body.expiresOn || null};
}
function resolvePromo(codes, entered, subtotalMinor, now=new Date()) {
  if (entered === undefined || entered === null || entered === '') return null;
  const code=normalizeCode(entered);
  const item=(Array.isArray(codes)?codes:[]).find(entry=>entry.code===code);
  if(!item || !item.active) throw new TypeError('Промокод ёфт нашуд ё фаъол нест.');
  const percent=Number(item.percent);
  if(!Number.isInteger(percent) || percent < 1 || percent > 50)
    throw new TypeError('Промокод дуруст танзим нашудааст.');
  // Expiration follows the restaurant's local calendar day, not UTC midnight.
  const dateParts=new Intl.DateTimeFormat('en-US',{
    timeZone:'Asia/Dushanbe',year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(now);
  const get=type=>dateParts.find(part=>part.type===type).value;
  const localDate=get('year')+'-'+get('month')+'-'+get('day');
  if(item.expiresOn && localDate > item.expiresOn)
    throw new TypeError('Муҳлати промокод гузаштааст.');
  if(subtotalMinor < Math.round(Number(item.minSubtotal||0)*100))
    throw new TypeError('Маблағи фармоиш барои ин промокод кам аст.');
  return {code,percent};
}
module.exports={validatePromo,resolvePromo,normalizeCode};
