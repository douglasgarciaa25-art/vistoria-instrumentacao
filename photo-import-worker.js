let codec;
self.onmessage=async({data:{id,blob}})=>{
 let image;
 try{
  codec ||= import('/photo-codec/1.6.7/worker-codec.mjs').then(m=>m.heicTo).catch(e=>{codec=null;throw e});
  const convert=await codec;
  image=await convert({blob,type:'bitmap'});
  const scale=Math.min(1,1400/Math.max(image.width,image.height));
  const canvas=new OffscreenCanvas(Math.max(1,Math.round(image.width*scale)),Math.max(1,Math.round(image.height*scale)));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas indisponível');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  const jpeg=await canvas.convertToBlob({type:'image/jpeg',quality:.8});
  self.postMessage({id,jpeg});
 }catch(e){self.postMessage({id,error:e?.message||'Conversão indisponível'})}finally{image?.close?.()}
};