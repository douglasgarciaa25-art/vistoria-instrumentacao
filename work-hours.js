(function(){
'use strict';
function admDateTime(now=new Date()){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
 return {date:p.year+'-'+p.month+'-'+p.day,minutes:Number(p.hour)*60+Number(p.minute)};
}
function admWorkday(date){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
 const day=new Date(date+'T12:00:00Z').getUTCDay();
 return day>=1&&day<=5&&!['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25'].includes(date.slice(5));
}
function admInHours(now=new Date()){
 const t=admDateTime(now);return admWorkday(t.date)&&t.minutes>=390&&t.minutes<1050;
}
function admActivityOutside(date,start,end){
 return !admWorkday(date)||start<390||end>1050;
}

const notice='Você está fora do horário administrativo previsto (segunda a sexta, 06h30–17h30, horário de Brasília). Não há obrigação de acessar o aplicativo, executar atividades ou responder notificações no período de descanso. Registre todo trabalho efetivamente realizado, inclusive extraordinário, sem alterar seus horários reais.';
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
 if(!host){host=document.createElement('aside');host.id='adm-work-hours-warning';host.setAttribute('role','note');host.style.cssText='border:1px solid #b99235;border-radius:10px;padding:12px;margin:8px 0 12px;background:#fff8e3;color:#513b08;font-size:13px;line-height:1.45';host.textContent=notice;document.querySelector('main')?.prepend(host);}
 host.hidden=admInHours();
}
render();setInterval(render,60000);document.addEventListener('visibilitychange',render);
})();
