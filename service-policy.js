// Phase 3 service policy: local restaurant hours and temporary stock availability.
// Safe defaults preserve ordering until the owner enables working-hours enforcement.
const ZONE = 'Asia/Dushanbe';
const weekdayIndex = { Sun:0, Mon:1, Tue:2, Wed:3, Thu:4, Fri:5, Sat:6 };
const DEFAULT_HOURS = Object.freeze({ enabled:false, open:'09:00', close:'22:00', days:[0,1,2,3,4,5,6] });
function minute(value) {
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return Number(value.slice(0,2)) * 60 + Number(value.slice(3));
}
function normalizeHours(value) {
  if (value == null) return { ...DEFAULT_HOURS, days:[...DEFAULT_HOURS.days] };
  if (typeof value !== 'object' || Array.isArray(value) ||
      typeof value.enabled !== 'boolean' ||
      minute(value.open) === null || minute(value.close) === null ||
      !Array.isArray(value.days) || !value.days.length ||
      value.days.length > 7 || value.days.some(day => !Number.isInteger(day) || day < 0 || day > 6) ||
      new Set(value.days).size !== value.days.length) {
    throw new TypeError('Соатҳои корӣ, рӯзҳо ё вақт нодуруст аст.');
  }
  return {enabled:value.enabled, open:value.open, close:value.close,
    days:[...value.days].sort((a,b)=>a-b)};
}
function localDateParts(when = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone:ZONE, weekday:'short', hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }).formatToParts(when);
  const extract = type => parts.find(part => part.type === type)?.value;
  return {day:weekdayIndex[extract('weekday')], minute:Number(extract('hour')) * 60 +
    Number(extract('minute'))};
}
function serviceStatus(hours, when = new Date()) {
  const setting = normalizeHours(hours);
  if (!setting.enabled) return {isOpen:true, reason:null, hours:setting, timeZone:ZONE};
  const {day, minute:now} = localDateParts(when);
  const start = minute(setting.open), end = minute(setting.close);
  const today = setting.days.includes(day), yesterday = setting.days.includes((day+6)%7);
  let isOpen;
  if (start === end) isOpen = today;
  else if (start < end) isOpen = today && now >= start && now < end;
  else isOpen = (today && now >= start) || (yesterday && now < end);
  return {isOpen, reason:isOpen?null:'Тарабхона ҳоло баста аст. Лутфан дар вақти корӣ фармоиш диҳед.',
    hours:setting,timeZone:ZONE};
}
function productAvailable(settings, id) {
  return !Array.isArray(settings?.unavailableProductIds) ||
    !settings.unavailableProductIds.includes(String(id));
}
module.exports = {normalizeHours,serviceStatus,productAvailable,localDateParts};
