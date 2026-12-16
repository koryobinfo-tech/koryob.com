'use strict';
// Shared server-side guard for admin-driven order transitions.
// "Дар роҳ" is courier pickup only, "Расонида шуд" requires courier delivery proof.
const ORDER_STATUS = Object.freeze({
  NEW:'Нав',
  ACCEPTED:'Қабул шуд',
  PREPARING:'Дар тайёркунӣ',
  READY:'Омода барои гирифтан',
  IN_TRANSIT:'Дар роҳ',
  DELIVERED:'Расонида шуд',
  CANCELLED:'Бекор шуд'
});
const steps = new Map([
  [ORDER_STATUS.NEW,[ORDER_STATUS.ACCEPTED,ORDER_STATUS.CANCELLED]],
  [ORDER_STATUS.ACCEPTED,[ORDER_STATUS.PREPARING,ORDER_STATUS.CANCELLED]],
  [ORDER_STATUS.PREPARING,[ORDER_STATUS.READY,ORDER_STATUS.CANCELLED]],
  [ORDER_STATUS.READY,[ORDER_STATUS.CANCELLED]],
  [ORDER_STATUS.IN_TRANSIT,[]],
  [ORDER_STATUS.DELIVERED,[]],
  [ORDER_STATUS.CANCELLED,[]]
]);
const adminNextStatuses = current => steps.get(current) || [];
function checkAdminTransition(order,target) {
  if (!order || typeof order !== 'object') return {ok:false,reason:'Фармоиш ёфт нашуд.'};
  const current=order.status || ORDER_STATUS.NEW;
  if (typeof target !== 'string' || !Object.values(ORDER_STATUS).includes(target))
    return {ok:false,reason:'Ҳолати интихобшуда нодуруст аст.'};
  if (order.received) return {ok:false,reason:'Фармоиши тасдиқшуда дигар тағйир дода намешавад.'};
  if (current===target) return {ok:true,unchanged:true};
  // Cancelling a captured payment without a verified refund would leave money
  // unaccounted for. Only a provider-confirmed refund may precede cancellation.
  if (target===ORDER_STATUS.CANCELLED &&
      ['PAID','SUCCEEDED','COMPLETED'].includes(String(order.paymentStatus||'').trim().toUpperCase()))
    return {ok:false,reason:'Пардохт тасдиқ шудааст. Пеш аз бекоркунӣ баргардонидани маблағро тавассути провайдер санҷед.'};
  if (target===ORDER_STATUS.IN_TRANSIT)
    return {ok:false,reason:'Ба ҳолати «Дар роҳ» танҳо доставчик баъди гирифтани хӯрок мегузарад.'};
  if (target===ORDER_STATUS.DELIVERED)
    return {ok:false,reason:'Расонидани фармоиш танҳо тавассути QR ё рамзи тасдиқи муштарӣ иҷозат дорад.'};
  if (!adminNextStatuses(current).includes(target))
    return {ok:false,reason:'Гузариш аз «'+current+'» ба «'+target+'» иҷозат дода намешавад.'};
  return {ok:true,unchanged:false};
}
module.exports={ORDER_STATUS,adminNextStatuses,checkAdminTransition};
