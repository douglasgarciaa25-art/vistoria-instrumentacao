(function(){
'use strict';
function admDateTime(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 return {date:p.year+'-'+p.month+'-'+p.day,minutes:Number(p.hour)*60+Number(p.minute)};
}
function admWorkday(date){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
 const day=new Date(date+'T12:00:00Z').getUTCDay();
 return day>=1&&day<=5&&!admRestDay(date);
}
// Calendário de descanso preventivo: Ouvidor/GO. Não equivale ao ponto oficial.
function admRestDay(date){
 const fixed=['01-01','04-21','05-01','06-13','07-26','09-07','10-12','10-19','11-02','11-15','11-20','12-25'];
 if(fixed.includes(date.slice(5)))return true;
 // Transferência do expediente estadual em 2026; incluída por precaução.
 if(date==='2026-07-20')return true;
 const y=Number(date.slice(0,4)),a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),v=h+l-7*m+114;
 const easter=Date.UTC(y,Math.floor(v/31)-1,v%31+1);
 // Sexta-feira da Paixão e Corpus Christi: proteger descanso; confirmar calendário da empresa.
 return [-2,60].some(offset=>new Date(easter+offset*86400000).toISOString().slice(0,10)===date);
}
function admInHours(now=new Date()){
 const t=admDateTime(now);return admWorkday(t.date)&&t.minutes>=390&&t.minutes<1050;
}
function admActivityOutside(date,start,end){
 return !admWorkday(date)||start<390||end>1050;
}

const notice='Você está fora do horário administrativo previsto (segunda a sexta, 06h30–17h30, horário de Brasília; calendário de descanso de Ouvidor–GO). Não há obrigação de acessar o aplicativo, executar atividades ou responder notificações no período de descanso. Registre todo trabalho efetivamente realizado, inclusive extraordinário, sem alterar seus horários reais.';
function permission(message){
 if(!window.confirm(message+'\n\nDeseja continuar com o registro? Você pode voltar à consulta sem perder os campos preenchidos.'))return null;
 const note=window.prompt('Opcional: informe se é registro posterior de atividade realizada no expediente, atividade extraordinária ou outra situação. Se souber, informe a data/hora real e o motivo. Não inclua dados pessoais desnecessários.','');
 return String(note||'').trim().slice(0,1000);
}
function point(record,previous,date){
 const stamp=new Date();
 const out=!admInHours(stamp)||(!admWorkday(date)&&!!date);
 let note='';
 if(out){note=permission(notice);if(note===null)return false;}
 const past=Array.isArray(previous?.workScheduleAudit)?previous.workScheduleAudit:[];
 record.workScheduleAudit=[...past,{recordedAt:stamp.toISOString(),activityDate:date||'',outsidePlannedHours:out,note}].slice(-100);
 return true;
}
function weekly(date,start,end,reset){
 const s=Number(start.slice(0,2))*60+Number(start.slice(3,5)),e=Number(end.slice(0,2))*60+Number(end.slice(3,5));
 const outside=!admInHours()||(!reset&&admActivityOutside(date,s,e<s?e+1440:e));
 if(!outside)return {note:''};
 const note=permission(notice+'\nO horário da atividade e o horário do lançamento são registros distintos. Não altere as horas efetivamente trabalhadas.');
 return note===null?null:{note};
}
window.VistoriaWorkHours={inHours:admInHours,point,weekly};
function render(){
 let host=document.getElementById('adm-work-hours-warning');
 if(!host){
  const main=document.querySelector('main');if(!main)return;
  host=document.createElement('aside');host.id='adm-work-hours-warning';host.setAttribute('aria-labelledby','adm-rest-title');
  host.innerHTML='<style>#adm-work-hours-warning{box-sizing:border-box;margin:8px 0 12px;padding:14px 15px;background:#fff;color:#352050;border:1px solid #e4dfea;border-radius:16px;box-shadow:0 2px 8px #2b154b08;font-size:13px;line-height:1.45}#adm-work-hours-warning[hidden]{display:none!important}#adm-work-hours-warning .adm-head{display:flex;align-items:center;gap:11px}#adm-work-hours-warning .adm-icon{display:grid;place-items:center;flex:0 0 40px;height:40px;border-radius:12px;background:#f8f0dd;color:#9b752d}#adm-work-hours-warning .adm-title{font-size:15px;font-weight:750;line-height:1.3;margin:0;color:#352050}#adm-work-hours-warning .adm-sub{font-size:12px;color:#706979}#adm-work-hours-warning .adm-copy{margin:10px 0;color:#514b58;font-size:13px;line-height:1.5}#adm-work-hours-warning details{margin:0;padding:9px 0 0;border-top:1px solid #eeeaf2;background:none;border-radius:0;box-shadow:none}#adm-work-hours-warning summary{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;cursor:pointer;list-style:none;font-size:11px;color:#77658e;padding:0;background:none;border:0;font-weight:500}#adm-work-hours-warning summary::-webkit-details-marker{display:none}#adm-work-hours-warning summary:focus-visible{outline:2px solid #77658e;outline-offset:4px;border-radius:4px}#adm-work-hours-warning .adm-schedule,#adm-work-hours-warning .adm-more{display:inline-flex;align-items:center;gap:5px}#adm-work-hours-warning .adm-more{font-weight:700;color:#503078}#adm-work-hours-warning details[open] .adm-chevron{transform:rotate(180deg)}#adm-work-hours-warning .adm-extra{margin:9px 0 0;font-size:12px;line-height:1.5;color:#514b58}</style><div class="adm-head"><span class="adm-icon" aria-hidden="true"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20.9 13.35A9 9 0 0 1 10.65 3.1 9 9 0 1 0 20.9 13.35Z"/><path d="M18 2v6m-3-3h6"/></svg></span><div><h2 class="adm-title" id="adm-rest-title">Período de descanso</h2><div class="adm-sub">Fora do horário administrativo</div></div></div><p class="adm-copy">Durante seu descanso, não há obrigação de acessar o aplicativo, realizar atividades ou responder notificações.</p><details><summary><span class="adm-schedule"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>Seg. a sex. · 06h30 às 17h30</span><span class="adm-more">Detalhes <svg class="adm-chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span></summary><p class="adm-extra">Registre todo trabalho efetivamente realizado, inclusive extraordinário, mantendo os horários reais. O horário de referência é o de Brasília, considerando o calendário de descanso de Ouvidor–GO.</p></details>';
  main.prepend(host);
 }
 host.hidden=admInHours();
}
render();setInterval(render,60000);document.addEventListener('visibilitychange',render);
})();
