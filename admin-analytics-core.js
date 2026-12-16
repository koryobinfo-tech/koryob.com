/* BURGER admin dashboard calculations: pure/testable, no network and no personal data storage. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  if(root) root.BurgerAnalyticsCore=api;
})(typeof window!=='undefined'?window:null,function(){
  'use strict';
  const TZ='Asia/Dushanbe';
  const integer=(x)=>Number.isFinite(Number(x))?Math.max(0,Number(x)):0;
  const dateLabel=(instant)=>{
    const date=instant instanceof Date?instant:new Date(instant);
    if(!Number.isFinite(date.getTime()))return '';
    const parts=Intl.DateTimeFormat('en-GB',{
      timeZone:TZ,day:'2-digit',month:'2-digit',year:'numeric'
    }).formatToParts(date);
    const get=name=>parts.find(p=>p.type===name)?.value||'';
    return [get('year'),get('month'),get('day')].join('-');
  };
  const dateDaysAgo=(day,offset)=>{
    const [y,m,d]=day.split('-').map(Number);
    return new Date(Date.UTC(y,m-1,d)-offset*86400000).toISOString().slice(0,10);
  };
  const dateOfOrder=order=>{
    if(typeof order?.createdAt==='string')return dateLabel(order.createdAt);
    if(typeof order?.created_at==='string')return dateLabel(order.created_at);
    return '';
  };
  const sums=(items,f)=>items.reduce((acc,item)=>acc+f(item),0);
  const isDelivered=order=>order.status==='Расонида шуд';
  const notCancelled=order=>order.status!=='Бекор шуд';
  function computeDashboard({orders=[],customers=[],products=[],reviews=[],now=new Date(),days=7}={}){
    const length=days===30?30:7;
    const today=dateLabel(now);
    const dates=Array.from({length},(_,i)=>dateDaysAgo(today,length-i-1));
    const dateSet=new Set(dates);
    const allOrders=Array.isArray(orders)?orders:[];
    const allCustomers=Array.isArray(customers)?customers:[];
    const allProducts=Array.isArray(products)?products:[];
    const allReviews=Array.isArray(reviews)?reviews:[];
    const filtered=allOrders.filter(order=>dateSet.has(dateOfOrder(order)));
    const todayOrders=allOrders.filter(order=>dateOfOrder(order)===today);
    const paid=filtered.filter(order=>String(order.paymentStatus||'').toUpperCase()==='PAID');
    const delivered=filtered.filter(isDelivered);
    const active=allOrders.filter(order=>['Нав','Қабул шуд','Дар тайёркунӣ','Омода барои гирифтан','Дар роҳ'].includes(order.status));
    const validRatings=allReviews.map(r=>Number(r.rating)).filter(r=>Number.isInteger(r)&&r>=1&&r<=5);
    const rating=validRatings.length?sums(validRatings,v=>v)/validRatings.length:0;
    const statusLabels=['Нав','Қабул шуд','Дар тайёркунӣ','Омода барои гирифтан','Дар роҳ','Расонида шуд','Бекор шуд'];
    const statuses=statusLabels.map(name=>({name,count:filtered.filter(order=>order.status===name).length}));
    const others=filtered.length-sums(statuses,s=>s.count);
    if(others>0)statuses.push({name:'Дигар',count:others});
    const daily=dates.map(day=>{
      const records=filtered.filter(order=>dateOfOrder(order)===day);
      return {date:day,orders:records.length,
        value:sums(records.filter(isDelivered),order=>integer(order.totalPrice??order.total))}
    });
    const orderedProducts=new Map();
    for(const order of filtered.filter(notCancelled)){
      for(const line of Array.isArray(order.items)?order.items:[]){
        const key=String(line.id||line.productId||line.name||'unknown');
        const count=integer(line.quantity||1);
        if(!count)continue;
        const prev=orderedProducts.get(key)||{name:String(line.name||line.title||'Маҳсулот'),quantity:0};
        prev.quantity+=count;
        orderedProducts.set(key,prev);
      }
    }
    const topProducts=[...orderedProducts.values()].sort((a,b)=>b.quantity-a.quantity).slice(0,5);
    const recent=[...allOrders].sort((a,b)=>Date.parse(b.createdAt||b.created_at||0)-Date.parse(a.createdAt||a.created_at||0)).slice(0,6)
      .map(o=>({id:o.id,number:o.orderNumber||String(o.id||'').slice(0,8),name:o.customer?.name||'Муштарӣ',
        status:o.status||'Нав',total:integer(o.totalPrice??o.total),date:dateOfOrder(o)}));
    return {
      days:length,today,periodFrom:dates[0],periodTo:today,
      metrics:{
        allOrders:allOrders.length,todayOrders:todayOrders.length,
        totalCustomers:allCustomers.length,totalProducts:allProducts.length,
        activeOrders:active.length,
        periodOrders:filtered.length,
        deliveredValue:sums(delivered,order=>integer(order.totalPrice??order.total)),
        paidValue:sums(paid,order=>integer(order.totalPrice??order.total)),
        averageOrder:filtered.length?sums(filtered,order=>integer(order.totalPrice??order.total))/filtered.length:0,
        avgRating:rating,ratingCount:validRatings.length
      },
      daily,topProducts,statuses,recent,
      reviews:allReviews.slice(0,3).map(r=>({name:r.customer?.name||'Муштарӣ',
        rating:integer(r.rating),text:String(r.comment||''),recommended:r.recommended}))
    };
  }
  return {computeDashboard,dateLabel,dateDaysAgo};
});
