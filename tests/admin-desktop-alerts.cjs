// Browser-level phase 3 regression without external DOM packages.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {Tracker} = require('../admin-order-alerts-core');

class Element {
  constructor(tag) {
    this.tag=tag;this.dataset={};this.hidden=false;
    this.handlers={};this.nodes=[];this.attributes={};this.textContent='';
  }
  set innerHTML(html) {
    this.html=html;
    this.children=new Map();
    for(const name of ['burger-alert-toggle','burger-alert-count','burger-alert-panel',
      'burger-alert-list','burger-alert-sound','burger-alert-desktop','burger-alert-clear']){
      this.children.set('.'+name,new Element('button'));
    }
    this.children.set('[data-alert-unread]',new Element('small'));
    this.children.get('.burger-alert-panel').hidden=true;
  }
  querySelector(selector){return this.children?.get(selector)||null;}
  setAttribute(k,v){this.attributes[k]=v;}
  addEventListener(name,callback){this.handlers[name]=callback;}
  insertBefore(el){this.nodes.push(el);}
  replaceChildren(...elements){this.nodes=elements;}
  append(...elements){this.nodes.push(...elements);}
  click(){return this.handlers.click?.();}
  close(){this.closed=true;this.onclose?.();}
}

async function run() {
  const area=new Element('area');
  const nav=new Element('nav');
  let notifications=[],permissionRequests=0,navClicks=0;
  nav.click=()=>{navClicks++;};
  class BrowserNotification {
    static permission='default';
    static async requestPermission(){permissionRequests++;BrowserNotification.permission='granted';return 'granted';}
    constructor(title,options){this.title=title;this.options=options;this.closed=false;notifications.push(this);}
    close(){this.closed=true;this.onclose?.();}
  }
  const document={
    hidden:false,
    querySelector: selector => selector==='#admin-shell .admin-actions' ? area :
      selector==='#admin-navigation [data-panel="orders-section"]' ? nav : null,
    createElement: tag=>new Element(tag),
    addEventListener: ()=>{}
  };
  const window={
    BurgerOrderAlertsCore:{Tracker}, Notification:BrowserNotification,
    isSecureContext:true,focus:()=>{}
  };
  const source=fs.readFileSync(path.join(__dirname,'..','admin-order-alerts.js'),'utf8');
  vm.runInNewContext(source,{window,document,Date,Number,String,Set});
  const alerts=window.BurgerAdminOrderAlerts;
  const row=(id,number)=>({id,orderNumber:number,status:'Нав'});
  alerts.start();
  const root=area.nodes[0];
  const desktop=root.querySelector('.burger-alert-desktop');
  assert.ok(desktop,'Desktop notification opt-in control must exist');
  alerts.consume([row('already','1001')]);
  alerts.consume([row('already','1001'),row('first','1002')]);
  assert.equal(notifications.length,0,'No desktop alerts before explicit permission');
  assert.equal(permissionRequests,0,'Do not request notifications on page load');
  await desktop.click();
  assert.equal(permissionRequests,1,'Only click requests browser permission');
  assert.match(desktop.textContent,/фаъол/);
  alerts.consume([row('already','1001'),row('first','1002'),row('second','1003')]);
  assert.equal(notifications.length,1,'Only new orders generate desktop alerts');
  assert.equal(notifications[0].options.body.includes('1003'),true);
  assert.equal(notifications[0].options.body.includes('address'),false);
  alerts.consume([row('already','1001'),row('first','1002'),row('second','1003')]);
  assert.equal(notifications.length,1,'Polling same data must not repeat notification');
  notifications[0].onclick();
  assert.equal(navClicks,1,'Notification clicks open orders section');
  assert.equal(notifications[0].closed,true);
  alerts.consume([row('already','1001'),row('first','1002'),row('second','1003'),row('third','1004')]);
  assert.equal(notifications.length,2);
  alerts.stop();
  assert.equal(notifications[1].closed,true,'Logout closes desktop notifications');
  alerts.consume([row('fourth','1005')]);
  assert.equal(notifications.length,2,'No notifications after logout');
  alerts.start();
  alerts.consume([row('fourth','1005')]);
  assert.equal(notifications.length,2,'New admin login starts with clean baseline');
  assert.match(desktop.textContent,/хомӯш/,'Desktop alerts are opt-in each session');
  alerts.stop();

  const html=fs.readFileSync(path.join(__dirname,'..','admin.html'),'utf8');
  assert.match(html,/ordersController\?\.abort\(\)/);
  assert.match(html,/adminSessionGeneration/);
  assert.match(html,/if \(controller\.signal\.aborted/);
  assert.match(html,/response\.status === 401 \|\| response\.status === 403/,
    'Session expiry must stop the admin dashboard');
  for (const name of ['loadCustomers','loadReviews','loadProducts','loadReport','loadAdminPayments','loadSiteSettings']) {
    const start=html.indexOf('async function '+name+'()');
    assert.ok(start>=0,'Missing loader '+name);
    const body=html.slice(start,start+1700);
    assert.match(body,/generation !== adminSessionGeneration/,
      'Stale response from '+name+' must not reappear after logout');
  }
  console.log('Phase 3 desktop notifications: opt-in, once-only, expired session and logout cleanup passed.');
}
run().catch(error=>{console.error(error);process.exitCode=1;});
