import {teamDb} from './team-auth.mjs';
import {checkCentralDrive,weeklyGoogleCanEdit,weeklyGoogleRequest} from './team-drive.mjs';
import {readiness} from './portable-api.mjs';

// No writes, no credentials, no row contents in diagnostics.
let state={configured:false,database:null,drive:null,weekly:null,complete:false};
export function connectionStatus(){return {...state};}
export async function checkConnections(){
 const configured=readiness().configured;
 state={configured,database:null,drive:null,weekly:null,complete:false};
 if(!configured){state.complete=true;return;}
 try{const data=await teamDb('vistoria_members?select=status&limit=1');state.database=Array.isArray(data);}catch{state.database=false;}
 if(state.database){
  try{state.drive=Boolean(await checkCentralDrive());}catch{state.drive=false;}
  if(state.drive){try{const canEdit=await weeklyGoogleCanEdit();const sheet=await weeklyGoogleRequest('?fields=spreadsheetId');state.weekly=canEdit&&sheet?.spreadsheetId==='1fjnv6O0PC0zJXHYA3FimZLUfq5fw-_wx-u0tqPilLOk';}catch{state.weekly=false;}}
 }
 state.complete=true;
 console.info('VISTORIA_PREFLIGHT '+JSON.stringify(state));
}
