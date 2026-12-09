// Names alone never authorize writes: require a complete exact pair from the configured workbook.
export const legacyArea=unit=>unit==='BV'||unit==='DW';
export const validAreaUnit=unit=>typeof unit==='string'&&/^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 _-]{1,39}$/.test(unit)&&unit===unit.trim()&&!/\s{2,}/.test(unit)&&!['ALL','TODAS','OUTROS','__PROTO__','CONSTRUCTOR','PROTOTYPE'].includes(unit);
const fixed={BV:{true:0,false:2093958954},DW:{true:1184093932,false:839412743}};
export function areaTabName(unit,planned){if(!validAreaUnit(unit))throw Error('Área inválida');return (planned?'Programadas':'Corretivas')+' '+(legacyArea(unit)?'Instrumentação':'Área')+' '+unit;}
export function registeredAreaSpecs(sheets){
 const result=Object.create(null);
 const props=(sheets||[]).map(s=>s.properties).filter(p=>p&&Number.isInteger(p.sheetId)&&p.gridProperties);
 const units=new Set(['BV','DW']);
 for(const p of props){const m=/^Programadas Área (.+)$/.exec(p.title);if(m&&validAreaUnit(m[1])&&!legacyArea(m[1]))units.add(m[1]);}
 for(const unit of units){
  const pair=Object.create(null);
  for(const planned of [true,false]){
   const name=areaTabName(unit,planned),matches=props.filter(p=>p.title===name&&!p.hidden&&(!legacyArea(unit)||p.sheetId===fixed[unit][String(planned)]));
   if(matches.length===1)pair[String(planned)]=[matches[0].sheetId,name];
  }
  if(legacyArea(unit)?Object.keys(pair).length>0:pair.true&&pair.false&&pair.true[0]!==pair.false[0])result[unit]=pair;
 }
 return result;
}
export function registeredWriteIds(sheets){return new Set(Object.values(registeredAreaSpecs(sheets)).flatMap(pair=>Object.values(pair).map(entry=>entry[0])));}
export function registeredGroup(groups,unit){
 if(!validAreaUnit(unit)||!Array.isArray(groups))return false;
 const pair=groups.filter(g=>g?.unit===unit&&!g.read_only);
 // Legacy clients may return a single tab; the existing write path still checks its fixed ID.
 if(legacyArea(unit))return pair.length>0;
 return pair.length===2&&pair.some(g=>g.planned===true)&&pair.some(g=>g.planned===false)&&(legacyArea(unit)||pair.every(g=>g.name===areaTabName(unit,g.planned)));
}
